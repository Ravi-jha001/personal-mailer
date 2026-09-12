import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { COOKIE_NAME } from "@shared/const";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import {
  campaignRecipients,
  campaigns,
  getCampaign,
  getDb,
  getSuppressedEmails,
  listCampaigns,
  listSuppressionEntries,
  suppressionEntries,
} from "./db";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 100;
const MIN_SEND_INTERVAL_MS = 10_000;
const DELIVERY_DELAY_MS = 180;
let lastCampaignStartedAt = 0;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function requireProvider() {
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Email provider is not configured. Add BREVO_API_KEY and EMAIL_FROM on the server.",
    });
  }
  return { apiKey, from, fromName: process.env.EMAIL_FROM_NAME || "" };
}

function sanitizeProviderError(status: number, body: string) {
  const key = process.env.BREVO_API_KEY;
  const escapedKey = key?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const safeBody = body
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]")
    .replace(escapedKey ? new RegExp(escapedKey, "g") : /$^/g, "[redacted]")
    .slice(0, 180);
  return `Provider rejected the message (${status})${safeBody ? `: ${safeBody}` : ""}`;
}

async function sendThroughBrevo(to: string, subject: string, message: string) {
  const { apiKey, from, fromName } = requireProvider();
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: fromName ? { email: from, name: fromName } : { email: from },
      to: [{ email: to }],
      subject,
      textContent: message,
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(sanitizeProviderError(response.status, body));
  }
}

function assertDb(db: Awaited<ReturnType<typeof getDb>>) {
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}

const recipientInput = z.array(z.string().trim().toLowerCase()).max(MAX_RECIPIENTS);

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  campaigns: router({
    config: publicProcedure.query(() => ({
      from: process.env.EMAIL_FROM || "Not configured",
      fromName: process.env.EMAIL_FROM_NAME || "",
    })),
    list: publicProcedure.query(() => listCampaigns()),
    get: publicProcedure.input(z.object({ id: z.number().int().positive() })).query(({ input }) => getCampaign(input.id)),
    sendTest: publicProcedure
      .input(z.object({ to: z.string().trim().toLowerCase(), subject: z.string().trim().min(1).max(255), message: z.string().trim().min(1) }))
      .mutation(async ({ input }) => {
        if (!EMAIL_PATTERN.test(input.to)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid test recipient email." });
        }
        await sendThroughBrevo(input.to, input.subject, input.message);
        return { success: true };
      }),
    send: publicProcedure
      .input(z.object({ recipients: recipientInput, subject: z.string().trim().min(1).max(255), message: z.string().trim().min(1) }))
      .mutation(async ({ input }) => {
        requireProvider();
        const now = Date.now();
        if (now - lastCampaignStartedAt < MIN_SEND_INTERVAL_MS) {
          const seconds = Math.ceil((MIN_SEND_INTERVAL_MS - (now - lastCampaignStartedAt)) / 1000);
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Please wait ${seconds}s before starting another campaign.` });
        }
        const normalized = Array.from(new Set(input.recipients.map(normalizeEmail)));
        const valid = normalized.filter(email => EMAIL_PATTERN.test(email));
        if (valid.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Add at least one valid recipient." });
        if (valid.length > MAX_RECIPIENTS) throw new TRPCError({ code: "BAD_REQUEST", message: `A campaign is limited to ${MAX_RECIPIENTS} recipients.` });

        const db = assertDb(await getDb());
        lastCampaignStartedAt = now;
        const suppressed = await getSuppressedEmails(valid);
        const [campaign] = await db.insert(campaigns).values({ subject: input.subject.trim(), message: input.message, total: valid.length, sent: 0, failed: 0 }).$returningId();
        const eligible = valid.filter(email => !suppressed.has(email));
        await db.insert(campaignRecipients).values(valid.map(email => ({
          campaignId: campaign.id,
          email,
          status: suppressed.has(email) ? "suppressed" as const : "pending" as const,
          error: null,
        })));

        const rows = await db.select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, campaign.id)).orderBy(campaignRecipients.id);
        for (const row of rows) {
          if (row.status === "suppressed") continue;
          try {
            await sendThroughBrevo(row.email, input.subject.trim(), input.message);
            await db.update(campaignRecipients).set({ status: "sent", error: null }).where(eq(campaignRecipients.id, row.id));
          } catch (error) {
            const message = error instanceof Error ? error.message : "Unknown provider error";
            await db.update(campaignRecipients).set({ status: "failed", error: message.slice(0, 500) }).where(eq(campaignRecipients.id, row.id));
          }
          await new Promise(resolve => setTimeout(resolve, DELIVERY_DELAY_MS));
        }

        const results = await db.select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, campaign.id));
        const sent = results.filter(item => item.status === "sent").length;
        const failed = results.filter(item => item.status === "failed").length;
        const suppressedCount = results.filter(item => item.status === "suppressed").length;
        await db.update(campaigns).set({ sent, failed, suppressed: suppressedCount }).where(eq(campaigns.id, campaign.id));
        return { campaignId: campaign.id, sent, failed, suppressed: suppressedCount, total: valid.length, eligible: eligible.length };
      }),
  }),

  suppressions: router({
    list: publicProcedure.query(() => listSuppressionEntries()),
    add: publicProcedure.input(z.object({ email: z.string().trim().toLowerCase(), note: z.string().trim().max(255).optional() })).mutation(async ({ input }) => {
      if (!EMAIL_PATTERN.test(input.email)) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid suppression email." });
      const db = assertDb(await getDb());
      await db.insert(suppressionEntries).values({ email: input.email, note: input.note || null }).onDuplicateKeyUpdate({ set: { note: input.note || null } });
      return { success: true };
    }),
    remove: publicProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const db = assertDb(await getDb());
      await db.delete(suppressionEntries).where(eq(suppressionEntries.id, input.id));
      return { success: true };
    }),
  }),
});

export type AppRouter = typeof appRouter;

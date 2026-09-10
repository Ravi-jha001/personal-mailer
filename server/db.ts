import { and, desc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  campaignRecipients,
  campaigns,
  InsertUser,
  suppressionEntries,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function listCampaigns() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(campaigns).orderBy(desc(campaigns.createdAt)).limit(30);
}

export async function getCampaign(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const campaign = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
  if (!campaign[0]) return undefined;
  const recipients = await db
    .select()
    .from(campaignRecipients)
    .where(eq(campaignRecipients.campaignId, id))
    .orderBy(campaignRecipients.id);
  return { ...campaign[0], recipients };
}

export async function listSuppressionEntries() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(suppressionEntries).orderBy(desc(suppressionEntries.createdAt));
}

export async function getSuppressedEmails(emails: string[]) {
  const db = await getDb();
  if (!db || emails.length === 0) return new Set<string>();
  const rows = await db
    .select({ email: suppressionEntries.email })
    .from(suppressionEntries)
    .where(inArray(suppressionEntries.email, emails));
  return new Set(rows.map(row => row.email));
}

export { campaignRecipients, campaigns, suppressionEntries };

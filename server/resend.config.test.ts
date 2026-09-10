import { describe, expect, it } from "vitest";

describe.skipIf(process.env.RUN_RESEND_INTEGRATION !== "1")("Resend server configuration", () => {
  it("accepts the configured API key without sending a message", async () => {
    const apiKey = process.env.EMAIL_PROVIDER_API_KEY;
    const from = process.env.EMAIL_FROM;

    expect(apiKey, "EMAIL_PROVIDER_API_KEY must be configured in server-side secrets").toBeTruthy();
    expect(from, "EMAIL_FROM must be configured in server-side secrets").toBeTruthy();

    const response = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    expect(response.status).toBe(200);
  }, 15_000);
});

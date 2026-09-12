import { describe, expect, it } from "vitest";

describe.skipIf(process.env.RUN_BREVO_INTEGRATION !== "1")("Brevo server configuration", () => {
  it("accepts the configured API key without sending a message", async () => {
    const apiKey = process.env.BREVO_API_KEY;
    const from = process.env.EMAIL_FROM;

    expect(apiKey, "BREVO_API_KEY must be configured in server-side secrets").toBeTruthy();
    expect(from, "EMAIL_FROM must be configured in server-side secrets").toBeTruthy();

    const response = await fetch("https://api.brevo.com/v3/account", {
      headers: { accept: "application/json", "api-key": apiKey! },
    });

    expect(response.status).toBe(200);
  }, 15_000);
});

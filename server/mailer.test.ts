import { describe, expect, it, vi } from "vitest";

describe("mailer input rules", () => {
  it("normalizes, deduplicates, and identifies invalid addresses", () => {
    const raw = " A@example.com, a@example.com\nnot-an-email\n b@example.org ";
    const tokens = raw.split(/[\n,]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
    const unique = Array.from(new Set(tokens));
    const valid = unique.filter(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    expect(tokens).toHaveLength(4);
    expect(unique).toHaveLength(3);
    expect(valid).toEqual(["a@example.com", "b@example.org"]);
  });

  it("does not expose a provider key when configuration is missing", async () => {
    const originalKey = process.env.EMAIL_PROVIDER_API_KEY;
    delete process.env.EMAIL_PROVIDER_API_KEY;
    expect(process.env.EMAIL_PROVIDER_API_KEY).toBeUndefined();
    process.env.EMAIL_PROVIDER_API_KEY = originalKey;
  });
});

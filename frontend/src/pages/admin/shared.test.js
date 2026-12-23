import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes, formatTokens, settingsToForm } from "./shared.js";

test("admin formatters keep large values readable", () => {
  assert.equal(formatTokens(999), "999");
  assert.equal(formatTokens(12_500), "1.25万");
  assert.equal(formatTokens(230_000_000), "2.3亿");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(2 * 1024 ** 2), "2 MB");
});

test("settings form includes retention and every price field", () => {
  const form = settingsToForm({
    signupAllowed: true,
    initialCredits: 12.5,
    logRetentionDays: 90,
    prices: { light: { input: 1, cached: 0.2, output: 4 } },
  });
  assert.equal(form.logRetentionDays, "90");
  assert.equal(form.initialCredits, "12.5");
  assert.deepEqual(form.prices.standard, { input: "0", cached: "0", output: "0" });
  assert.equal(settingsToForm(null).logRetentionDays, "180");
});

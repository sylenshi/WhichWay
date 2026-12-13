import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  MICROS_PER_CREDIT,
  chargeModelCall,
  createBilling,
  mastraUsage,
  normalizePrices,
} from "./index.js";
import { runWithAccount } from "./context.js";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user', banned INTEGER NOT NULL DEFAULT 0,
      credits INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  return db;
}

function insertUser(db, id, { role = "user", credits = 2000 * MICROS_PER_CREDIT } = {}) {
  db.prepare(
    "INSERT INTO accounts (id, username, salt, password_hash, role, credits) VALUES (?, ?, '', '', ?, ?)",
  ).run(id, id, role, credits);
}

const eventsOf = (db, accountId) =>
  db.prepare("SELECT * FROM credit_events WHERE account_id = ? ORDER BY id").all(accountId);

const creditsOf = (db, id) => db.prepare("SELECT credits FROM accounts WHERE id = ?").get(id).credits;

test("billing seeds settings from env defaults and exposes public settings in credits", () => {
  const db = freshDb();
  const billing = createBilling(db);
  assert.deepEqual(billing.publicSettings(), {
    signupAllowed: true,
    initialCredits: 2000,
    prices: {
      light: { input: 1, cached: 0.2, output: 4 },
      standard: { input: 4, cached: 0.8, output: 16 },
      strong: { input: 20, cached: 4, output: 80 },
    },
  });
  assert.equal(billing.signupAllowed(), true);

  const custom = createBilling(freshDb(), {
    signupAllowed: false,
    initialCredits: 12.5,
    prices: { light: { input: 2, cached: 0, output: 8 } },
  });
  assert.deepEqual(custom.publicSettings().initialCredits, 12.5);
  assert.equal(custom.signupAllowed(), false);
});

test("charging computes cost per call with cached token split and writes a ledger row", async () => {
  const db = freshDb();
  insertUser(db, "alice");
  const billing = createBilling(db, {
    prices: { light: { input: 1, cached: 0.2, output: 4 }, standard: { input: 4, cached: 0.8, output: 16 }, strong: { input: 20, cached: 4, output: 80 } },
  });
  await runWithAccount({ id: "alice", role: "user", credits: 0 }, () =>
    billing.chargeCall("light", { input: 1000, cached: 200, output: 500 }),
  );
  // (1000-200)×1 + 200×0.2 + 500×4 = 800 + 40 + 2000 = 2840 微积分。
  assert.equal(creditsOf(db, "alice"), 2000 * MICROS_PER_CREDIT - 2840);
  const [event] = eventsOf(db, "alice");
  assert.equal(event.kind, "usage");
  assert.equal(event.tier, "light");
  assert.equal(event.input_tokens, 1000);
  assert.equal(event.cached_tokens, 200);
  assert.equal(event.output_tokens, 500);
  assert.equal(event.delta_micro, -2840);
  assert.equal(event.balance_after_micro, 2000 * MICROS_PER_CREDIT - 2840);

  // 缓存数超过输入时按输入封顶，全部按缓存价计费。
  await runWithAccount({ id: "alice", role: "user" }, () =>
    billing.chargeCall("light", { input: 100, cached: 500, output: 0 }),
  );
  // 100×0.2 = 20 微积分。
  assert.equal(creditsOf(db, "alice"), 2000 * MICROS_PER_CREDIT - 2840 - 20);

  // 读不到用量时记一条零额流水，余额不变。
  await runWithAccount({ id: "alice", role: "user" }, () => billing.chargeCall("standard", {}));
  const last = eventsOf(db, "alice").at(-1);
  assert.equal(last.delta_micro, 0);
  assert.equal(last.tier, "standard");
  assert.equal(creditsOf(db, "alice"), 2000 * MICROS_PER_CREDIT - 2840 - 20);
});

test("admins and missing request context are never charged", async () => {
  const db = freshDb();
  insertUser(db, "root", { role: "admin", credits: 0 });
  insertUser(db, "alice");
  const billing = createBilling(db);
  await runWithAccount({ id: "root", role: "admin" }, () =>
    billing.chargeCall("strong", { input: 1000, output: 1000 }),
  );
  assert.equal(eventsOf(db, "root").length, 0);
  assert.equal(creditsOf(db, "root"), 0);

  // 模型调用层的统一入口：没有请求上下文时静默跳过。
  chargeModelCall("strong", { input: 1000, output: 1000 });
  assert.equal(eventsOf(db, "alice").length, 0);

  await runWithAccount(null, () => chargeModelCall("strong", { input: 1000, output: 1000 }));
  assert.equal(eventsOf(db, "alice").length, 0);
});

test("price changes apply immediately without rebuilding the billing service", async () => {
  const db = freshDb();
  insertUser(db, "alice");
  const billing = createBilling(db, { prices: { light: { input: 1, cached: 0.2, output: 4 } } });
  billing.setSetting("prices", {
    light: { input: 10, cached: 2, output: 40 },
    standard: { input: 4, cached: 0.8, output: 16 },
    strong: { input: 20, cached: 4, output: 80 },
  });
  await runWithAccount({ id: "alice", role: "user" }, () =>
    billing.chargeCall("light", { input: 100, output: 10 }),
  );
  // 100×10 + 10×40 = 1400 微积分。
  assert.equal(creditsOf(db, "alice"), 2000 * MICROS_PER_CREDIT - 1400);
});

test("canUseAI gates banned accounts and empty balances but exempts admins", () => {
  const billing = createBilling(freshDb());
  assert.deepEqual(billing.canUseAI(null), { status: 401, reason: "unauthenticated", error: "请先登录问径。" });
  assert.equal(billing.canUseAI({ id: "a", role: "user", banned: true, credits: 100 })?.reason, "banned");
  const blocked = billing.canUseAI({ id: "a", role: "user", banned: false, credits: 0 });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.reason, "insufficient-credits");
  assert.equal(billing.canUseAI({ id: "a", role: "user", banned: false, credits: 1 }), null);
  assert.equal(billing.canUseAI({ id: "a", role: "admin", banned: false, credits: 0 }), null);
});

test("adjustCredits and grantInitial record their own ledger kinds", () => {
  const db = freshDb();
  insertUser(db, "alice", { credits: 0 });
  const billing = createBilling(db, { initialCredits: 5 });
  billing.grantInitial("alice");
  assert.equal(creditsOf(db, "alice"), 5 * MICROS_PER_CREDIT);
  assert.deepEqual(eventsOf(db, "alice").map(({ kind, delta_micro, note }) => ({ kind, delta_micro, note })), [
    { kind: "register", delta_micro: 5 * MICROS_PER_CREDIT, note: "注册赠送初始积分" },
  ]);

  assert.equal(
    billing.adjustCredits("alice", -1.5 * MICROS_PER_CREDIT, "管理员扣减"),
    3.5 * MICROS_PER_CREDIT,
  );
  assert.equal(creditsOf(db, "alice"), 3.5 * MICROS_PER_CREDIT);
  const adjustment = eventsOf(db, "alice").at(-1);
  assert.equal(adjustment.kind, "admin-adjust");
  assert.equal(adjustment.note, "管理员扣减");

  const since = billing.usageSince(Date.now() + 1);
  assert.equal(since, 0);
});

test("normalizePrices only accepts complete non-negative price tables", () => {
  assert.equal(normalizePrices(null), null);
  assert.equal(normalizePrices({ light: { input: 1, cached: 0.2, output: 4 } }), null);
  assert.equal(
    normalizePrices({
      light: { input: 1, cached: 0.2, output: 4 },
      standard: { input: 4, cached: 0.8, output: -16 },
      strong: { input: 20, cached: 4, output: 80 },
    }),
    null,
  );
  const prices = normalizePrices({
    light: { input: 1, cached: 0.2, output: 4 },
    standard: { input: 4, cached: 0.8, output: 16 },
    strong: { input: 20, cached: 4, output: 80 },
  });
  assert.equal(prices.strong.output, 80);
});

test("mastraUsage maps model results with a raw fallback", () => {
  assert.deepEqual(
    mastraUsage({ totalUsage: { inputTokens: 120, outputTokens: 30, cachedInputTokens: 20 } }),
    { input: 120, cached: 20, output: 30 },
  );
  assert.deepEqual(
    mastraUsage({ usage: { raw: { usage: { prompt_tokens: 90, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 5 } } } } }),
    { input: 90, cached: 5, output: 10 },
  );
  assert.deepEqual(mastraUsage({}), { input: undefined, cached: undefined, output: undefined });
});

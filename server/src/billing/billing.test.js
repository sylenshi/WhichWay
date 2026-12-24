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

test("billing initializes missing settings and preserves saved settings when reopened", async () => {
  const db = freshDb();
  const billing = await createBilling(db);
  assert.deepEqual((await billing.publicSettings()), {
    signupAllowed: true,
    initialCredits: 2000,
    logRetentionDays: 180,
    prices: {
      light: { input: 1, cached: 0.2, output: 4 },
      standard: { input: 4, cached: 0.8, output: 16 },
      strong: { input: 20, cached: 4, output: 80 },
    },
  });
  assert.equal(await billing.signupAllowed(), true);

  const prices = {
    light: { input: 2, cached: 0, output: 8 },
    standard: { input: 5, cached: 1, output: 20 },
    strong: { input: 25, cached: 5, output: 100 },
  };
  await billing.setSetting("signupAllowed", false);
  await billing.setSetting("initialCredits", 12.5 * MICROS_PER_CREDIT);
  await billing.setSetting("logRetentionDays", 0);
  await billing.setSetting("prices", prices);

  const reopened = await createBilling(db);
  assert.deepEqual(await reopened.publicSettings(), {
    signupAllowed: false,
    initialCredits: 12.5,
    logRetentionDays: 0,
    prices,
  });
  assert.equal(await reopened.signupAllowed(), false);
});

test("charging computes cost per call with cached token split and writes a ledger row", async () => {
  const db = freshDb();
  insertUser(db, "alice");
  const billing = await createBilling(db);
  await runWithAccount({ id: "alice", role: "user", credits: 0 }, () =>
    billing.chargeCall("light", { input: 1000, cached: 200, output: 500 }),
  );
  // (1000-200)×1 + 200×0.2 + 500×4 = 800 + 40 + 2000 = 2840 微积分。
  assert.equal(creditsOf(db, "alice"), 2000 * MICROS_PER_CREDIT - 2840);
  const [event] = eventsOf(db, "alice");
  assert.equal(event.kind, "usage");
  assert.equal(event.tier, "light");
  // 流水只记档位标签，不记 .env 里可随时更换的具体模型名。
  assert.equal(event.model, "light模型");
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

test("admins are charged like users; missing request context is skipped", async () => {
  const db = freshDb();
  insertUser(db, "root", { role: "admin", credits: 0 });
  insertUser(db, "alice");
  const billing = await createBilling(db);
  await runWithAccount({ id: "root", role: "admin" }, () =>
    billing.chargeCall("strong", { input: 1000, output: 1000 }),
  );
  // 管理员同样计费：1000×20 + 1000×80 = 100000 微积分，允许余额扣成负数。
  assert.equal(eventsOf(db, "root").length, 1);
  assert.equal(creditsOf(db, "root"), -100000);

  // 模型调用层的统一入口：没有请求上下文时静默跳过。
  await chargeModelCall("strong", { input: 1000, output: 1000 });
  assert.equal(eventsOf(db, "alice").length, 0);

  await runWithAccount(null, () => chargeModelCall("strong", { input: 1000, output: 1000 }));
  assert.equal(eventsOf(db, "alice").length, 0);
});

test("price changes apply immediately without rebuilding the billing service", async () => {
  const db = freshDb();
  insertUser(db, "alice");
  const billing = await createBilling(db);
  await billing.setSetting("prices", {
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

test("canUseAI gates banned and empty-balance accounts of every role", async () => {
  const billing = await createBilling(freshDb());
  assert.deepEqual(billing.canUseAI(null), { status: 401, reason: "unauthenticated", error: "请先登录问径。" });
  assert.equal(billing.canUseAI({ id: "a", role: "user", banned: true, credits: 100 })?.reason, "banned");
  const blocked = billing.canUseAI({ id: "a", role: "user", banned: false, credits: 0 });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.reason, "insufficient-credits");
  assert.equal(billing.canUseAI({ id: "a", role: "user", banned: false, credits: 1 }), null);
  // 管理员同样受余额门槛拦截。
  assert.equal(billing.canUseAI({ id: "a", role: "admin", banned: false, credits: 0 })?.reason, "insufficient-credits");
  assert.equal(billing.canUseAI({ id: "a", role: "admin", banned: false, credits: 1 }), null);
});

test("adjustCredits and grantInitial record their own ledger kinds", async () => {
  const db = freshDb();
  insertUser(db, "alice", { credits: 0 });
  const billing = await createBilling(db);
  await billing.setSetting("initialCredits", 5 * MICROS_PER_CREDIT);
  await billing.grantInitial("alice");
  assert.equal(creditsOf(db, "alice"), 5 * MICROS_PER_CREDIT);
  assert.deepEqual(eventsOf(db, "alice").map(({ kind, delta_micro, note }) => ({ kind, delta_micro, note })), [
    { kind: "register", delta_micro: 5 * MICROS_PER_CREDIT, note: "注册赠送初始积分" },
  ]);

  assert.equal(
    await billing.adjustCredits("alice", -1.5 * MICROS_PER_CREDIT, "管理员扣减"),
    3.5 * MICROS_PER_CREDIT,
  );
  assert.equal(creditsOf(db, "alice"), 3.5 * MICROS_PER_CREDIT);
  const adjustment = eventsOf(db, "alice").at(-1);
  assert.equal(adjustment.kind, "admin-adjust");
  assert.equal(adjustment.note, "管理员扣减");

  const since = await billing.usageSince(Date.now() + 1);
  assert.equal(since, 0);
});

test("grantBootstrap issues the one-time 4000 admin grant with a ledger row", async () => {
  const db = freshDb();
  insertUser(db, "root", { role: "admin", credits: 0 });
  const billing = await createBilling(db);
  assert.equal(await billing.grantBootstrap("root"), 4000 * MICROS_PER_CREDIT);
  assert.equal(creditsOf(db, "root"), 4000 * MICROS_PER_CREDIT);
  const [event] = eventsOf(db, "root");
  assert.deepEqual(
    { kind: event.kind, delta_micro: event.delta_micro, note: event.note },
    { kind: "register", delta_micro: 4000 * MICROS_PER_CREDIT, note: "管理员初始积分" },
  );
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

test("old credit_events tables gain a model column through migration", async () => {
  const db = freshDb();
  db.exec(`
    CREATE TABLE credit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      tier TEXT,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      cached_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      delta_micro INTEGER NOT NULL,
      balance_after_micro INTEGER NOT NULL,
      note TEXT,
      created_at INTEGER NOT NULL
    ) STRICT;
  `);
  const billing = await createBilling(db);
  insertUser(db, "alice");
  await runWithAccount({ id: "alice", role: "user" }, () =>
    billing.chargeCall("standard", { input: 10, output: 1 }),
  );
  const [event] = eventsOf(db, "alice");
  assert.equal(event.model, "standard模型");
});

test("legacy concrete model names in ledger rows are rewritten into tier labels", async () => {
  const db = freshDb();
  await createBilling(db);
  insertUser(db, "alice");
  db.prepare(
    `INSERT INTO credit_events
    (account_id, kind, tier, model, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, created_at)
    VALUES ('alice', 'usage', 'light', 'step-5', 10, 0, 1, -14, 0, ?)`,
  ).run(Date.now());
  // 重新创建计费服务触发旧库迁移：具体模型名改写为档位标签。
  await createBilling(db);
  const row = db.prepare("SELECT model FROM credit_events WHERE account_id = 'alice'").get();
  assert.equal(row.model, "light模型");
});

test("usageByDay and usageByModel aggregate by local day and model", async () => {
  const db = freshDb();
  insertUser(db, "alice");
  const billing = await createBilling(db);
  await billing.setSetting("prices", {
    ...(await billing.publicSettings()).prices,
    light: { input: 1, cached: 0, output: 1 },
  });
  const charge = (tier, input, output) =>
    runWithAccount({ id: "alice", role: "user" }, () => billing.chargeCall(tier, { input, output }));
  await charge("light", 100, 10);
  await charge("light", 50, 5);
  await charge("strong", 200, 20);

  const tz = 8 * 3600_000;
  const byDay = await billing.usageByDay(7, tz);
  assert.equal(byDay.tzOffsetMs, tz);
  // 按天聚合同时按档位拆行：两档各一行，合计才是当天总量。
  assert.equal(byDay.days.length, 2);
  assert.ok(byDay.days.every(({ day_index }) => day_index === Math.floor((Date.now() + tz) / 86_400_000)));
  const dayTotals = byDay.days.reduce(
    (sum, row) => ({
      calls: sum.calls + row.calls,
      input: sum.input + row.input,
      output: sum.output + row.output,
      cost: sum.cost + row.cost,
    }),
    { calls: 0, input: 0, output: 0, cost: 0 },
  );
  assert.equal(dayTotals.calls, 3);
  assert.equal(dayTotals.input, 350);
  assert.equal(dayTotals.output, 35);
  // light：110 + 55 = 165；strong：200×20 + 20×80 = 5600。
  assert.equal(dayTotals.cost, 5765);

  const models = await billing.usageByModel(7, tz);
  assert.deepEqual(
    models.map(({ model, calls, input }) => ({ model, calls, input })),
    [
      { model: "strong模型", calls: 1, input: 200 },
      { model: "light模型", calls: 2, input: 150 },
    ],
  );
  assert.equal(await billing.todayCalls(), 3);
});

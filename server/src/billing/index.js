import { currentAccount, runWithAccount } from "./context.js";
import { logEvent } from "../model/log.js";

// 积分换算：1 元 = 10 积分；内部按「微积分」整数存储，1 积分 = 1_000_000 微积分。
// 价格单位是「积分 / 百万 tokens」，恰好等于「微积分 / token」，成本计算只需相乘。
export const MICROS_PER_CREDIT = 1_000_000;
export const tiers = ["light", "standard", "strong"];

export const defaultPrices = {
  light: { input: 1, cached: 0.2, output: 4 },
  standard: { input: 4, cached: 0.8, output: 16 },
  strong: { input: 20, cached: 4, output: 80 },
};

// 价格只保留有限非负数，缺失字段回落默认值；三档齐全才返回对象，否则返回 null。
export function normalizePrices(value) {
  if (!value || typeof value !== "object") return null;
  const prices = {};
  for (const tier of tiers) {
    const source = value[tier];
    if (!source || typeof source !== "object") return null;
    const { input, cached, output } = source;
    if (![input, cached, output].every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0)) {
      return null;
    }
    prices[tier] = { input, cached, output };
  }
  return prices;
}

function withDefaults(value, fallback) {
  return normalizePrices(value) ?? fallback;
}

let active = null;

export function createBilling(db, seed = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_settings (
      name TEXT PRIMARY KEY, value TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS credit_events (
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

  const defaults = {
    signupAllowed: seed.signupAllowed ?? true,
    initialCredits: Math.round(
      Math.max(0, Number(seed.initialCredits ?? 2000) || 0) * MICROS_PER_CREDIT,
    ),
    prices: withDefaults(seed.prices, defaultPrices),
  };
  const seedSetting = db.prepare("INSERT OR IGNORE INTO billing_settings VALUES (?, ?)");
  for (const [name, value] of Object.entries(defaults)) seedSetting.run(name, JSON.stringify(value));

  const readSetting = db.prepare("SELECT value FROM billing_settings WHERE name = ?");
  const writeSetting = db.prepare(
    "INSERT INTO billing_settings VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value",
  );

  function getSetting(name) {
    const row = readSetting.get(name);
    if (row) {
      try {
        const parsed = JSON.parse(row.value);
        if (parsed !== null && parsed !== undefined) return name === "prices" ? withDefaults(parsed, defaults.prices) : parsed;
      } catch {
        /* 数据损坏时回落默认值。 */
      }
    }
    return defaults[name];
  }

  function setSetting(name, value) {
    writeSetting.run(name, JSON.stringify(value));
  }

  function publicSettings() {
    return {
      signupAllowed: Boolean(getSetting("signupAllowed")),
      initialCredits: getSetting("initialCredits") / MICROS_PER_CREDIT,
      prices: getSetting("prices"),
    };
  }

  function insertEvent(accountId, kind, { tier = null, tokens = null, deltaMicro, note = null }) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE accounts SET credits = credits + ? WHERE id = ?").run(deltaMicro, accountId);
      const row = db.prepare("SELECT credits FROM accounts WHERE id = ?").get(accountId);
      if (row) {
        db.prepare(
          `INSERT INTO credit_events
          (account_id, kind, tier, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          accountId,
          kind,
          tier,
          tokens?.input ?? 0,
          tokens?.cached ?? 0,
          tokens?.output ?? 0,
          deltaMicro,
          row.credits,
          note,
          Date.now(),
        );
      }
      db.exec("COMMIT");
      return row?.credits ?? null;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function chargeCall(tier, usage = {}) {
    const account = currentAccount();
    if (!account || account.role === "admin") return;
    const prices = getSetting("prices");
    const table = prices[tier] || prices.standard;
    const input = Math.max(0, Math.trunc(usage.input) || 0);
    const cached = Math.min(input, Math.max(0, Math.trunc(usage.cached) || 0));
    const output = Math.max(0, Math.trunc(usage.output) || 0);
    if (!input && !output) logEvent({ event: "billing-usage-missing", tier, account: account.id });
    const costMicro = Math.round(
      (input - cached) * table.input + cached * table.cached + output * table.output,
    );
    insertEvent(account.id, "usage", { tier, tokens: { input, cached, output }, deltaMicro: -costMicro });
  }

  function canUseAI(account) {
    if (!account) return { status: 401, reason: "unauthenticated", error: "请先登录问径。" };
    if (account.banned) return { status: 403, reason: "banned", error: "账号已被封禁，如有疑问请联系管理员。" };
    if (account.role !== "admin" && (account.credits || 0) <= 0) {
      return { status: 402, reason: "insufficient-credits", error: "积分不足，暂时无法使用 AI，请联系管理员充值。" };
    }
    return null;
  }

  const billing = {
    runWithAccount,
    chargeCall,
    canUseAI,
    signupAllowed: () => Boolean(getSetting("signupAllowed")),
    grantInitial: (accountId) =>
      insertEvent(accountId, "register", {
        deltaMicro: getSetting("initialCredits"),
        note: "注册赠送初始积分",
      }),
    adjustCredits: (accountId, deltaMicro, note) =>
      insertEvent(accountId, "admin-adjust", { deltaMicro, note: note || null }),
    publicSettings,
    getSetting,
    setSetting,
    usageSince: (sinceMs) =>
      db
        .prepare("SELECT COALESCE(SUM(-delta_micro), 0) AS micro FROM credit_events WHERE kind = 'usage' AND created_at >= ?")
        .get(sinceMs).micro,
  };
  active = billing;
  return billing;
}

// 模型调用层统一入口：没有计费上下文（脚本、测试）时静默跳过，计费失败不影响主流程。
export function chargeModelCall(tier, usage) {
  if (!active) return;
  try {
    active.chargeCall(tier, usage);
  } catch (error) {
    logEvent({ event: "billing-failed", tier, detail: String(error?.message || error).slice(0, 300) });
  }
}

// Mastra generate 结果里的用量字段转成统一形状，raw 兜底不同 provider 的映射差异。
export function mastraUsage(result) {
  const usage = result?.totalUsage || result?.usage || {};
  const raw = usage.raw || {};
  const rawUsage = raw.usage || raw;
  return {
    input: usage.inputTokens ?? rawUsage.prompt_tokens,
    cached:
      usage.cachedInputTokens ?? rawUsage.prompt_tokens_details?.cached_tokens ?? rawUsage.cached_tokens,
    output: usage.outputTokens ?? rawUsage.completion_tokens,
  };
}

import { currentAccount, runWithAccount } from "./context.js";
import { ensureDb } from "../db/index.js";
import { logEvent } from "../model/log.js";

// 积分换算：1 元 = 10 积分；内部按「微积分」整数存储，1 积分 = 1_000_000 微积分。
// 价格单位是「积分 / 百万 tokens」，恰好等于「微积分 / token」，成本计算只需相乘。
export const MICROS_PER_CREDIT = 1_000_000;
// 管理员引导创建时的一次性初始积分，与注册赠送共用流水种类。
export const ADMIN_BOOTSTRAP_CREDITS = 4000 * MICROS_PER_CREDIT;
export const tiers = ["light", "standard", "strong"];

// 流水的模型字段只记档位标签：.env 三档背后的具体模型可随时更换，型号不进入积分记录。
export function tierModelLabel(tier) {
  return tiers.includes(tier) ? `${tier}模型` : tier || null;
}

const defaultPrices = {
  light: { input: 1, cached: 0.2, output: 4 },
  standard: { input: 4, cached: 0.8, output: 16 },
  strong: { input: 20, cached: 4, output: 80 },
};
const defaultLogRetentionDays = 180;

// 日志保留天数：0 表示永久，上限 3650；缺失或非法回落 180。
export function normalizeRetentionDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days) || days < 0) return defaultLogRetentionDays;
  return Math.min(3650, Math.round(days));
}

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

let active = null;

export async function createBilling(rawDb) {
  const db = ensureDb(rawDb);
  const isMysql = db.dialect === "mysql";

  if (isMysql) {
    await db.exec([
      `CREATE TABLE IF NOT EXISTS billing_settings (
        name VARCHAR(64) PRIMARY KEY,
        value TEXT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS credit_events (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        account_id VARCHAR(64) NOT NULL,
        kind VARCHAR(32) NOT NULL,
        tier VARCHAR(32) NULL,
        model VARCHAR(128) NULL,
        input_tokens BIGINT NOT NULL DEFAULT 0,
        cached_tokens BIGINT NOT NULL DEFAULT 0,
        output_tokens BIGINT NOT NULL DEFAULT 0,
        delta_micro BIGINT NOT NULL,
        balance_after_micro BIGINT NOT NULL,
        note VARCHAR(512) NULL,
        created_at BIGINT NOT NULL,
        INDEX credit_events_time (created_at),
        INDEX credit_events_account (account_id, created_at),
        CONSTRAINT fk_credit_events_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ]);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS billing_settings (
        name TEXT PRIMARY KEY, value TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS credit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        tier TEXT,
        model TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cached_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        delta_micro INTEGER NOT NULL,
        balance_after_micro INTEGER NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS credit_events_time ON credit_events(created_at);
      CREATE INDEX IF NOT EXISTS credit_events_account ON credit_events(account_id, created_at);
    `);
  }

  // 旧库迁移：credit_events 补模型列，供按模型聚合；建表已含此列的新库直接跳过。
  const eventColumns = await db.getColumns("credit_events");
  if (!eventColumns.has("model")) {
    await db.exec(
      isMysql
        ? "ALTER TABLE credit_events ADD COLUMN model VARCHAR(128) NULL"
        : "ALTER TABLE credit_events ADD COLUMN model TEXT",
    );
  }

  // 旧库迁移：历史上记过的具体模型名改写为档位标签；幂等，改写一遍后不再命中。
  const concatModel = isMysql ? "CONCAT(tier, '模型')" : "tier || '模型'";
  await db.run(
    `UPDATE credit_events SET model = ${concatModel} WHERE kind = 'usage' AND tier IS NOT NULL AND model IS NOT NULL AND model != ${concatModel}`,
  );

  const defaults = {
    signupAllowed: true,
    initialCredits: 2000 * MICROS_PER_CREDIT,
    prices: defaultPrices,
    logRetentionDays: defaultLogRetentionDays,
  };
  const insertIgnore = isMysql ? "INSERT IGNORE" : "INSERT OR IGNORE";
  for (const [name, value] of Object.entries(defaults)) {
    await db.run(`${insertIgnore} INTO billing_settings (name, value) VALUES (?, ?)`, [name, JSON.stringify(value)]);
  }

  async function getSetting(name) {
    const row = await db.get("SELECT value FROM billing_settings WHERE name = ?", [name]);
    if (row) {
      try {
        const parsed = JSON.parse(row.value);
        if (parsed !== null && parsed !== undefined) {
          return name === "prices" ? normalizePrices(parsed) ?? defaults.prices : parsed;
        }
      } catch {
        /* 数据损坏时回落默认值。 */
      }
    }
    return defaults[name];
  }

  async function setSetting(name, value) {
    const serialized = JSON.stringify(value);
    if (isMysql) {
      await db.run(
        "INSERT INTO billing_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
        [name, serialized],
      );
    } else {
      await db.run(
        "INSERT INTO billing_settings (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value",
        [name, serialized],
      );
    }
  }

  async function publicSettings() {
    const [signupAllowed, initialCredits, prices, logRetentionDays] = await Promise.all([
      getSetting("signupAllowed"),
      getSetting("initialCredits"),
      getSetting("prices"),
      getSetting("logRetentionDays"),
    ]);
    return {
      signupAllowed: Boolean(signupAllowed),
      initialCredits: initialCredits / MICROS_PER_CREDIT,
      prices,
      logRetentionDays,
    };
  }

  async function insertEvent(accountId, kind, { tier = null, model = null, tokens = null, deltaMicro, note = null }) {
    return db.transaction(async (tx) => {
      await tx.run("UPDATE accounts SET credits = credits + ? WHERE id = ?", [deltaMicro, accountId]);
      const row = await tx.get("SELECT credits FROM accounts WHERE id = ?", [accountId]);
      if (row) {
        await tx.run(
          `INSERT INTO credit_events
          (account_id, kind, tier, model, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            accountId,
            kind,
            tier,
            model,
            tokens?.input ?? 0,
            tokens?.cached ?? 0,
            tokens?.output ?? 0,
            deltaMicro,
            row.credits,
            note,
            Date.now(),
          ],
        );
      }
      return row?.credits ?? null;
    });
  }

  async function chargeCall(tier, usage = {}) {
    const account = currentAccount();
    if (!account) return;
    const prices = await getSetting("prices");
    const table = prices[tier] || prices.standard;
    const input = Math.max(0, Math.trunc(usage.input) || 0);
    const cached = Math.min(input, Math.max(0, Math.trunc(usage.cached) || 0));
    const output = Math.max(0, Math.trunc(usage.output) || 0);
    if (!input && !output) logEvent({ event: "billing-usage-missing", tier, account: account.id });
    const costMicro = Math.round(
      (input - cached) * table.input + cached * table.cached + output * table.output,
    );
    await insertEvent(account.id, "usage", {
      tier,
      model: tierModelLabel(tier),
      tokens: { input, cached, output },
      deltaMicro: -costMicro,
    });
  }

  function canUseAI(account) {
    if (!account) return { status: 401, reason: "unauthenticated", error: "请先登录问径。" };
    if (account.banned) return { status: 403, reason: "banned", error: "账号已被封禁，如有疑问请联系管理员。" };
    if ((account.credits || 0) <= 0) {
      return { status: 402, reason: "insufficient-credits", error: "积分不足，暂时无法使用 AI，请联系管理员充值。" };
    }
    return null;
  }

  // 聚合按「本地日」对齐：day_index = floor((created_at + 时区偏移) / 86400000)，
  // 前端用 day_index * 86400000 - tzOffsetMs 还原本地日期。
  function dayWindow(days, tzOffsetMs) {
    const count = Math.max(1, Math.min(365, Math.trunc(Number(days)) || 7));
    const tz = Number.isFinite(Number(tzOffsetMs)) ? Math.trunc(Number(tzOffsetMs)) : 0;
    return { tz, firstIndex: Math.floor((Date.now() + tz) / 86_400_000) - count + 1 };
  }

  async function usageByDay(days, tzOffsetMs = 0) {
    const { tz, firstIndex } = dayWindow(days, tzOffsetMs);
    const dayExpr = isMysql
      ? "FLOOR((created_at + ?) / 86400000)"
      : "CAST((created_at + ?) / 86400000 AS INTEGER)";
    const rows = await db.all(
      `SELECT ${dayExpr} AS day_index, tier, COUNT(*) AS calls,
      SUM(input_tokens) AS input, SUM(cached_tokens) AS cached, SUM(output_tokens) AS output,
      SUM(-delta_micro) AS cost
      FROM credit_events WHERE kind = 'usage' AND created_at + ? >= ?
      GROUP BY day_index, tier ORDER BY day_index, tier`,
      [tz, tz, firstIndex * 86_400_000],
    );
    return {
      tzOffsetMs: tz,
      firstIndex,
      days: rows.map((row) => ({
        ...row,
        day_index: Number(row.day_index),
        calls: Number(row.calls),
        input: Number(row.input),
        cached: Number(row.cached),
        output: Number(row.output),
        cost: Number(row.cost),
      })),
    };
  }

  async function usageByModel(days, tzOffsetMs = 0) {
    const { tz, firstIndex } = dayWindow(days, tzOffsetMs);
    const rows = await db.all(
      `SELECT model, tier, COUNT(*) AS calls, SUM(input_tokens) AS input,
      SUM(cached_tokens) AS cached, SUM(output_tokens) AS output, SUM(-delta_micro) AS cost
      FROM credit_events WHERE kind = 'usage' AND created_at + ? >= ?
      GROUP BY model, tier ORDER BY cost DESC`,
      [tz, firstIndex * 86_400_000],
    );
    return rows.map((row) => ({
      ...row,
      calls: Number(row.calls),
      input: Number(row.input),
      cached: Number(row.cached),
      output: Number(row.output),
      cost: Number(row.cost),
    }));
  }

  async function todayCalls() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const row = await db.get("SELECT COUNT(*) AS calls FROM credit_events WHERE kind = 'usage' AND created_at >= ?", [
      start.getTime(),
    ]);
    return Number(row?.calls ?? 0);
  }

  const billing = {
    runWithAccount,
    chargeCall,
    canUseAI,
    usageByDay,
    usageByModel,
    todayCalls,
    signupAllowed: async () => Boolean(await getSetting("signupAllowed")),
    grantInitial: async (accountId) =>
      insertEvent(accountId, "register", {
        deltaMicro: await getSetting("initialCredits"),
        note: "注册赠送初始积分",
      }),
    // 管理员引导创建时发放 4000 积分初始额度，与普通用户一样参与积分体系。
    grantBootstrap: (accountId) =>
      insertEvent(accountId, "register", {
        deltaMicro: ADMIN_BOOTSTRAP_CREDITS,
        note: "管理员初始积分",
      }),
    adjustCredits: (accountId, deltaMicro, note) =>
      insertEvent(accountId, "admin-adjust", { deltaMicro, note: note || null }),
    publicSettings,
    getSetting,
    setSetting,
    usageSince: async (sinceMs) => {
      const row = await db.get(
        "SELECT COALESCE(SUM(-delta_micro), 0) AS micro FROM credit_events WHERE kind = 'usage' AND created_at >= ?",
        [sinceMs],
      );
      return Number(row?.micro ?? 0);
    },
  };
  active = billing;
  return billing;
}

// 模型调用层统一入口：没有计费上下文（脚本、测试）时静默跳过，计费失败不影响主流程。
// model 只用于失败日志定位问题，具体型号不写入积分流水。
export async function chargeModelCall(tier, usage, { model } = {}) {
  if (!active) return;
  try {
    await active.chargeCall(tier, usage);
  } catch (error) {
    logEvent({ event: "billing-failed", tier, model, detail: String(error?.message || error).slice(0, 300) });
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

import { currentAccount } from "../billing/context.js";
import { ensureDb } from "../db/index.js";
import { clientIp } from "../http/ip.js";

let active = null;

// 操作日志：记录登录、编排触发、文档简历导入和管理操作；IP 来自代理头或直连地址。
export async function createAudit(rawDb) {
  const db = ensureDb(rawDb);
  if (db.dialect === "mysql") {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        account_id VARCHAR(64) NULL,
        kind VARCHAR(32) NOT NULL,
        action VARCHAR(64) NOT NULL,
        ip VARCHAR(128) NULL,
        user_agent VARCHAR(512) NULL,
        detail TEXT NULL,
        created_at BIGINT NOT NULL,
        INDEX audit_logs_time (created_at),
        INDEX audit_logs_account (account_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT,
        kind TEXT NOT NULL,
        action TEXT NOT NULL,
        ip TEXT,
        user_agent TEXT,
        detail TEXT,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS audit_logs_time ON audit_logs(created_at);
      CREATE INDEX IF NOT EXISTS audit_logs_account ON audit_logs(account_id, created_at);
    `);
  }

  async function record({ accountId = null, kind, action, ip = null, userAgent = null, detail = null }) {
    await db.run(
      `INSERT INTO audit_logs (account_id, kind, action, ip, user_agent, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        accountId,
        kind,
        action,
        ip,
        userAgent ? String(userAgent).slice(0, 256) : null,
        detail === null || detail === undefined ? null : JSON.stringify(detail).slice(0, 500),
        Date.now(),
      ],
    );
  }

  // kind 过滤：auth（账号）、use（AI 与资料导入）、admin（管理操作）；query 按用户名搜索。
  async function list({ kind = "", query = "", limit = 50, offset = 0 } = {}) {
    const conditions = [];
    const args = [];
    if (kind === "auth" || kind === "use" || kind === "admin") {
      conditions.push("l.kind = ?");
      args.push(kind);
    }
    const search = String(query || "").trim().toLowerCase();
    if (search) {
      conditions.push("INSTR(COALESCE(a.username, ''), ?) > 0");
      args.push(search);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const logs = await db.all(
      `SELECT l.id, l.account_id, a.username, l.kind, l.action, l.ip, l.user_agent, l.detail, l.created_at
      FROM audit_logs l LEFT JOIN accounts a ON a.id = l.account_id
      ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    );
    const { total } = await db.get(
      `SELECT COUNT(*) AS total FROM audit_logs l LEFT JOIN accounts a ON a.id = l.account_id ${where}`,
      args,
    );
    const totalNum = Number(total) || 0;
    // remaining 服务「加载更多」口径；total 供前端按每页条数计算总页数。
    return { logs, total: totalNum, remaining: Math.max(0, totalNum - offset - logs.length) };
  }

  async function prune(retentionDays) {
    const days = Number(retentionDays);
    if (!Number.isFinite(days) || days <= 0) return 0;
    const { changes } = await db.run("DELETE FROM audit_logs WHERE created_at <= ?", [
      Date.now() - days * 86_400_000,
    ]);
    return changes;
  }

  const audit = { record, list, prune };
  active = audit;
  return audit;
}

// 与 chargeModelCall 相同的模块级入口：routes 层直接调用；没有审计实例（脚本、单测）时静默跳过。
// accountId 缺省取当前请求上下文；登录失败等场景显式传 null 记为无账号。
export function recordAudit({ req, kind, action, detail, ...rest }) {
  if (!active) return Promise.resolve();
  try {
    return Promise.resolve(
      active.record({
        kind,
        action,
        accountId: Object.hasOwn(rest, "accountId") ? rest.accountId : currentAccount()?.id ?? null,
        ip: req ? clientIp(req) : null,
        userAgent: req?.headers?.["user-agent"],
        detail,
      }),
    ).catch(() => {
      /* 审计写入失败不影响主流程 */
    });
  } catch {
    return Promise.resolve();
  }
}

// 旧编排记录只证明请求发出，不推断结果。原始详情保留在审计库。
export function auditSummary(row) {
  const { id, username, kind, action, ip, created_at } = row;
  let data;
  try {
    data = JSON.parse(row.detail);
  } catch {
    data = null;
  }
  const summary = { id, username, kind, action, ip, created_at };
  if (Number.isFinite(data?.durationMs)) summary.durationMs = data.durationMs;
  if (action === "blocked" || action === "login-failed" || data?.status === "failed") {
    summary.status = "failed";
    if (data?.reason === "banned") summary.reason = "账号已封禁";
    else if (action === "login-failed") summary.reason = "账号或密码不正确";
    else if (action === "blocked") summary.reason = data?.reason === "insufficient-credits" ? "积分不足" : "请求被拦截";
    else summary.reason = data.reason || "请求失败";
    if (data?.requestId) summary.requestId = data.requestId;
  } else if (kind !== "use" || action.endsWith("-import") || data?.status === "ok") {
    summary.status = "ok";
  }
  return summary;
}

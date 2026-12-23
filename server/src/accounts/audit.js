import { currentAccount } from "../billing/context.js";
import { clientIp } from "../http/ip.js";

let active = null;

// 操作日志：记录登录、编排触发、文档简历导入和管理操作；IP 来自代理头或直连地址。
export function createAudit(db) {
  db.exec(`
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

  const insertLog = db.prepare(
    `INSERT INTO audit_logs (account_id, kind, action, ip, user_agent, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  function record({ accountId = null, kind, action, ip = null, userAgent = null, detail = null }) {
    insertLog.run(
      accountId,
      kind,
      action,
      ip,
      userAgent ? String(userAgent).slice(0, 256) : null,
      detail === null || detail === undefined ? null : JSON.stringify(detail).slice(0, 500),
      Date.now(),
    );
  }

  // kind 过滤：auth（账号）、use（AI 与资料导入）、admin（管理操作）；query 按用户名搜索。
  function list({ kind = "", query = "", limit = 50, offset = 0 } = {}) {
    const conditions = [];
    const args = [];
    if (kind === "auth" || kind === "use" || kind === "admin") {
      conditions.push("l.kind = ?");
      args.push(kind);
    }
    const search = String(query || "").trim().toLowerCase();
    if (search) {
      conditions.push("instr(COALESCE(a.username, ''), ?) > 0");
      args.push(search);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const logs = db
      .prepare(
        `SELECT l.id, l.account_id, a.username, l.kind, l.action, l.ip, l.user_agent, l.detail, l.created_at
        FROM audit_logs l LEFT JOIN accounts a ON a.id = l.account_id
        ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...args, limit, offset);
    const { total } = db
      .prepare(
        `SELECT COUNT(*) AS total FROM audit_logs l LEFT JOIN accounts a ON a.id = l.account_id ${where}`,
      )
      .get(...args);
    // remaining 服务「加载更多」口径；total 供前端按每页条数计算总页数。
    return { logs, total, remaining: Math.max(0, total - offset - logs.length) };
  }

  function prune(retentionDays) {
    const days = Number(retentionDays);
    if (!Number.isFinite(days) || days <= 0) return 0;
    return db.prepare("DELETE FROM audit_logs WHERE created_at <= ?").run(Date.now() - days * 86_400_000)
      .changes;
  }

  const audit = { record, list, prune };
  active = audit;
  return audit;
}

// 与 chargeModelCall 相同的模块级入口：routes 层直接调用；没有审计实例（脚本、单测）时静默跳过。
// accountId 缺省取当前请求上下文；登录失败等场景显式传 null 记为无账号。
export function recordAudit({ req, kind, action, detail, ...rest }) {
  if (!active) return;
  try {
    active.record({
      kind,
      action,
      accountId: Object.hasOwn(rest, "accountId") ? rest.accountId : currentAccount()?.id ?? null,
      ip: req ? clientIp(req) : null,
      userAgent: req?.headers?.["user-agent"],
      detail,
    });
  } catch {
    /* 审计写入失败不影响主流程 */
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

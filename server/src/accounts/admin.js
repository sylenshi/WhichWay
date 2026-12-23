import { statSync } from "node:fs";
import { MICROS_PER_CREDIT, normalizePrices, normalizeRetentionDays } from "../billing/index.js";
import { auditSummary, recordAudit } from "./audit.js";
import { zipFiles } from "../http/zip.js";
import { decisionList, decisionDetail } from "./decisions.js";

export const adminBasePath = "/orchestrate/admin";

const jsonReply = (res, status, data) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
};
const err = (res, status, error) => jsonReply(res, status, { error });

const quoteName = (name) => `"${name.replace(/"/g, '""')}"`;

export function createAdminApi({ db, billing, audit, readBody, adminUsername }) {
  // 查询单个账号；adminUsername 标记内置管理员，防止把唯一的入口账号封掉。
  function userRow(id) {
    if (typeof id !== "string" || !/^[0-9a-f][0-9a-f-]{7,63}$/i.test(id)) return null;
    const row = db
      .prepare("SELECT id, username, role, banned, credits, created_at FROM accounts WHERE id = ?")
      .get(id);
    return row ? { ...row, banned: Boolean(row.banned), protected: row.username === adminUsername } : null;
  }

  async function readJson(req, res) {
    try {
      return JSON.parse((await readBody(req, 4096)).toString());
    } catch (error) {
      if (typeof error?.close === "function") {
        res.once("finish", () => error.close());
        res.once("close", () => error.close());
      }
      return null;
    }
  }

  function overview(res) {
    const totals = db.prepare("SELECT COUNT(*) AS users, COALESCE(SUM(credits), 0) AS credits FROM accounts").get();
    jsonReply(res, 200, {
      users: totals.users,
      credits: totals.credits,
      todayCost: billing.usageSince(new Date().setHours(0, 0, 0, 0)),
      todayCalls: billing.todayCalls(),
      settings: billing.publicSettings(),
    });
  }

  // token 用量：days 为统计天数，tz 为浏览器时区偏移（毫秒），两者一起决定本地日界。
  function usage(res, params) {
    const days = Math.trunc(Number(params.get("days")) || 7);
    const tz = Number(params.get("tz")) || 0;
    const byDay = billing.usageByDay(days, tz);
    jsonReply(res, 200, {
      tzOffsetMs: byDay.tzOffsetMs,
      firstIndex: byDay.firstIndex,
      days: byDay.days,
      models: billing.usageByModel(days, tz),
    });
  }

  function logs(res, params) {
    const limit = Math.min(200, Math.max(1, Math.trunc(Number(params.get("limit")) || 50)));
    const offset = Math.max(0, Math.trunc(Number(params.get("offset")) || 0));
    const { logs: rows, remaining, total } = audit.list({
      kind: params.get("kind") || "",
      query: params.get("query") || "",
      limit,
      offset,
    });
    jsonReply(res, 200, { logs: rows.map(auditSummary), remaining, total });
  }

  function listUsers(res, params) {
    const query = (params.get("query") || "").trim().toLowerCase();
    const statement = query
      ? "SELECT id, username, role, banned, credits, created_at FROM accounts WHERE instr(username, ?) > 0 ORDER BY created_at DESC LIMIT 500"
      : "SELECT id, username, role, banned, credits, created_at FROM accounts ORDER BY created_at DESC LIMIT 500";
    const users = db
      .prepare(statement)
      .all(...(query ? [query] : []))
      .map((row) => ({ ...row, banned: Boolean(row.banned), protected: row.username === adminUsername }));
    jsonReply(res, 200, { users });
  }

  function listFeedback(res, params) {
    const query = (params.get("query") || "").trim().toLowerCase();
    const from = `FROM user_feedback f JOIN accounts a ON a.id = f.account_id
      WHERE instr(a.username, ?) > 0 OR instr(lower(f.message), ?) > 0`;
    const { total } = db.prepare("SELECT COUNT(*) AS total " + from).get(query, query);
    const pages = Math.max(1, Math.ceil(total / 20));
    const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get("page"))) || 1));
    const feedback = db.prepare(`SELECT f.id, a.username, f.message, f.created_at AS createdAt
      ${from} ORDER BY f.id DESC LIMIT 20 OFFSET ?`).all(query, query, (page - 1) * 20);
    jsonReply(res, 200, { feedback, total, page, pages });
  }

  function userEvents(res, id) {
    const user = userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    const events = db
      .prepare(
        `SELECT id, kind, tier, model, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, note, created_at
        FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT 100`,
      )
      .all(id);
    jsonReply(res, 200, { user, events });
  }

  // dbstat 不可用时按文本字节数 + 行数粗估表体积，并标记 approximate。
  function estimateTableBytes(name) {
    const columns = db.prepare(`PRAGMA table_info(${quoteName(name)})`).all();
    const textColumns = columns
      .filter((column) => (column.type || "").toUpperCase().includes("TEXT"))
      .map((column) => column.name);
    const others = columns.length - textColumns.length;
    const textSum = textColumns.length
      ? textColumns.map((column) => `COALESCE(SUM(LENGTH(CAST(${quoteName(column)} AS BLOB))), 0)`).join(" + ")
      : "0";
    const { count, bytes } = db
      .prepare(`SELECT COUNT(*) AS count, ${textSum} AS bytes FROM ${quoteName(name)}`)
      .get();
    return bytes + count * (others * 8 + 12);
  }

  // 库占用统计：dbstat 按页聚合每张表（含其索引）的体积；主文件与 WAL 另计总大小。
  function storageStats() {
    let approximate = false;
    let totalBytes = 0;
    let walBytes = 0;
    let pageBytes = null;
    try {
      const main = db.prepare("PRAGMA database_list").all().find((row) => row.name === "main" && row.file);
      if (main) {
        totalBytes = statSync(main.file).size;
        try {
          walBytes = statSync(`${main.file}-wal`).size;
        } catch {
          walBytes = 0;
        }
      }
      pageBytes = new Map(
        db
          .prepare("SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name")
          .all()
          .map((row) => [row.name, row.bytes]),
      );
    } catch {
      approximate = true;
    }
    const objects = db
      .prepare(
        "SELECT name, tbl_name, type FROM sqlite_schema WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%'",
      )
      .all();
    const tables = objects
      .filter((row) => row.type === "table")
      .map((table) => {
        const count = db.prepare(`SELECT COUNT(*) AS count FROM ${quoteName(table.name)}`).get().count;
        const bytes = pageBytes
          ? (pageBytes.get(table.name) || 0) +
            objects
              .filter((row) => row.type === "index" && row.tbl_name === table.name)
              .reduce((sum, row) => sum + (pageBytes.get(row.name) || 0), 0)
          : estimateTableBytes(table.name);
        return { name: table.name, rows: count, bytes };
      })
      .sort((a, b) => b.bytes - a.bytes);
    return { approximate, totalBytes, walBytes, tables };
  }

  function eventsCsv(events) {
    const columns = [
      "id",
      "account_id",
      "kind",
      "tier",
      "model",
      "input_tokens",
      "cached_tokens",
      "output_tokens",
      "delta_micro",
      "balance_after_micro",
      "note",
      "created_at",
      "created_at_iso",
    ];
    const cell = (value) => {
      const text = value === null || value === undefined ? "" : String(value);
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [columns.join(",")];
    for (const event of events) {
      lines.push(
        columns
          .map((column) =>
            cell(column === "created_at_iso" ? new Date(event.created_at).toISOString() : event[column]),
          )
          .join(","),
      );
    }
    // UTF-8 BOM 让 Excel 正确识别中文表头。
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(lines.join("\r\n"), "utf8")]);
  }

  // 导出并清空：留底 zip 永远包含全部积分流水，然后只删除快照范围内的模型消耗流水，
  // 注册赠送、管理员调整等账目行不受影响。整个过程在单个事务内完成。
  async function usageReset(req, res) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    let zip;
    let cleared;
    db.exec("BEGIN IMMEDIATE");
    try {
      const { maxId } = db
        .prepare("SELECT COALESCE(MAX(id), 0) AS maxId FROM credit_events WHERE kind = 'usage'")
        .get();
      const events = db.prepare("SELECT * FROM credit_events ORDER BY id").all();
      zip = zipFiles([
        { name: "积分流水.csv", data: eventsCsv(events) },
        { name: "积分流水.json", data: JSON.stringify({ exportedAt: Date.now(), events }, null, 2) },
      ]);
      cleared = db.prepare("DELETE FROM credit_events WHERE kind = 'usage' AND id <= ?").run(maxId).changes;
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    recordAudit({ req, kind: "admin", action: "usage-reset", detail: { cleared } });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="whichway-credit-events-${stamp}.zip"`,
      "X-WhichWay-Cleared": String(cleared),
    });
    res.end(zip);
  }

  async function setBanned(req, res, id, banned) {
    const user = userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    if (user.protected) return err(res, 403, "不能封禁内置管理员账号。");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE accounts SET banned = ? WHERE id = ?").run(banned ? 1 : 0, id);
      if (banned) db.prepare("DELETE FROM sessions WHERE account_id = ?").run(id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    recordAudit({ req, kind: "admin", action: banned ? "ban" : "unban", detail: { target: user.username } });
    jsonReply(res, 200, { ok: true });
  }

  async function setUserRole(req, res, id) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    const user = userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    if (user.protected) return err(res, 403, "不能修改内置管理员账号的角色。");
    if (body?.role !== "user" && body?.role !== "admin") return err(res, 400, "角色只能是 user 或 admin。");
    db.prepare("UPDATE accounts SET role = ? WHERE id = ?").run(body.role, id);
    recordAudit({ req, kind: "admin", action: "role", detail: { target: user.username, role: body.role } });
    jsonReply(res, 200, { ok: true });
  }

  async function adjustUserCredits(req, res, id) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    const user = userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    const deltaCredits = Number(body?.deltaCredits);
    if (!Number.isFinite(deltaCredits) || Math.abs(deltaCredits) > 1e9) {
      return err(res, 400, "积分调整数值无效。");
    }
    const note = typeof body?.note === "string" ? body.note.slice(0, 200) : "";
    const balance = billing.adjustCredits(id, Math.round(deltaCredits * MICROS_PER_CREDIT), note);
    recordAudit({ req, kind: "admin", action: "credits", detail: { target: user.username, deltaCredits } });
    jsonReply(res, 200, { balance });
  }

  async function updateSettings(req, res) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    // 先完整校验再统一写入，避免后面的字段校验失败时前面的设置已经生效。
    const next = {};
    if (body.prices !== undefined) {
      const prices = normalizePrices(body.prices);
      if (!prices) {
        return err(res, 400, "价格需要 light、standard、strong 三档各自的输入、缓存、输出非负数值。");
      }
      next.prices = prices;
    }
    if (body.initialCredits !== undefined) {
      const credits = Number(body.initialCredits);
      if (!Number.isFinite(credits) || credits < 0 || credits > 1e9) return err(res, 400, "初始额度数值无效。");
      next.initialCredits = Math.round(credits * MICROS_PER_CREDIT);
    }
    if (body.signupAllowed !== undefined) next.signupAllowed = Boolean(body.signupAllowed);
    if (body.logRetentionDays !== undefined) {
      const days = Number(body.logRetentionDays);
      if (!Number.isFinite(days) || days < 0) return err(res, 400, "日志保留天数需为 0–3650 的整数，0 表示永久。");
      next.logRetentionDays = normalizeRetentionDays(days);
    }
    const changed = Object.keys(next);
    for (const [name, value] of Object.entries(next)) billing.setSetting(name, value);
    if (changed.length) {
      recordAudit({ req, kind: "admin", action: "settings", detail: { changed } });
    }
    jsonReply(res, 200, { settings: billing.publicSettings() });
  }

  async function handle(req, res, path, account) {
    if (!account) return err(res, 401, "请先登录问径。");
    if (account.role !== "admin") return err(res, 403, "需要管理员权限。");
    const url = new URL(req.url, "http://127.0.0.1");
    const segments = path.slice(adminBasePath.length).split("/").filter(Boolean);
    const isGet = req.method === "GET";
    if (isGet && segments.length === 1 && segments[0] === "overview") return overview(res);
    if (isGet && segments[0] === "decisions" && segments.length === 1) {
      const params = url.searchParams;
      if (!params.has("id")) return jsonReply(res, 200, decisionList(db, params));
      const accountId = params.get("accountId");
      const retainedId = params.get("retainedId");
      const workspace = decisionDetail(db, accountId, params.get("id"), retainedId);
      if (!workspace) return err(res, 404, "该决策不存在。");
      recordAudit({ req, accountId: account.id, kind: "admin", action: "decision-view",
        detail: { accountId, workspaceId: workspace.id, retainedId } });
      return jsonReply(res, 200, { workspace });
    }
    if (isGet && segments.length === 1 && segments[0] === "usage") return usage(res, url.searchParams);
    if (isGet && segments.length === 1 && segments[0] === "logs") return logs(res, url.searchParams);
    if (isGet && segments.length === 1 && segments[0] === "storage") return jsonReply(res, 200, storageStats());
    if (req.method === "POST" && segments.length === 2 && segments[0] === "usage" && segments[1] === "reset") {
      return usageReset(req, res);
    }
    if (segments[0] === "settings" && segments.length === 1) {
      if (isGet) return jsonReply(res, 200, { settings: billing.publicSettings() });
      if (req.method === "POST") return updateSettings(req, res);
    }
    if (isGet && segments[0] === "users" && segments.length === 1) return listUsers(res, url.searchParams);
    if (isGet && segments[0] === "feedback" && segments.length === 1) return listFeedback(res, url.searchParams);
    if (isGet && segments[0] === "users" && segments[2] === "events") return userEvents(res, segments[1]);
    if (req.method === "POST" && segments[0] === "users" && segments.length === 3) {
      const [, id, action] = segments;
      if (action === "ban" || action === "unban") return setBanned(req, res, id, action === "ban");
      if (action === "role") return setUserRole(req, res, id);
      if (action === "credits") return adjustUserCredits(req, res, id);
    }
    return err(res, 404, "接口不存在。");
  }

  return { handle };
}

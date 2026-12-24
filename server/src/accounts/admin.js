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

export function createAdminApi({ db, billing, audit, readBody, adminUsername }) {
  // 查询单个账号；adminUsername 标记内置管理员，防止把唯一的入口账号封掉。
  async function userRow(id) {
    if (typeof id !== "string" || !/^[0-9a-f][0-9a-f-]{7,63}$/i.test(id)) return null;
    const row = await db.get("SELECT id, username, role, banned, credits, created_at FROM accounts WHERE id = ?", [id]);
    return row
      ? { ...row, credits: Number(row.credits), banned: Boolean(row.banned), protected: row.username === adminUsername }
      : null;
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

  async function overview(res) {
    const [totals, todayCost, todayCalls, settings] = await Promise.all([
      db.get("SELECT COUNT(*) AS users, COALESCE(SUM(credits), 0) AS credits FROM accounts"),
      billing.usageSince(new Date().setHours(0, 0, 0, 0)),
      billing.todayCalls(),
      billing.publicSettings(),
    ]);
    jsonReply(res, 200, {
      users: Number(totals?.users ?? 0),
      credits: Number(totals?.credits ?? 0),
      todayCost,
      todayCalls,
      settings,
    });
  }

  // token 用量：days 为统计天数，tz 为浏览器时区偏移（毫秒），两者一起决定本地日界。
  async function usage(res, params) {
    const days = Math.trunc(Number(params.get("days")) || 7);
    const tz = Number(params.get("tz")) || 0;
    const [byDay, models] = await Promise.all([billing.usageByDay(days, tz), billing.usageByModel(days, tz)]);
    jsonReply(res, 200, {
      tzOffsetMs: byDay.tzOffsetMs,
      firstIndex: byDay.firstIndex,
      days: byDay.days,
      models,
    });
  }

  async function logs(res, params) {
    const limit = Math.min(200, Math.max(1, Math.trunc(Number(params.get("limit")) || 50)));
    const offset = Math.max(0, Math.trunc(Number(params.get("offset")) || 0));
    const { logs: rows, remaining, total } = await audit.list({
      kind: params.get("kind") || "",
      query: params.get("query") || "",
      limit,
      offset,
    });
    jsonReply(res, 200, { logs: rows.map(auditSummary), remaining, total });
  }

  async function listUsers(res, params) {
    const query = (params.get("query") || "").trim().toLowerCase();
    const statement = query
      ? "SELECT id, username, role, banned, credits, created_at FROM accounts WHERE INSTR(username, ?) > 0 ORDER BY created_at DESC LIMIT 500"
      : "SELECT id, username, role, banned, credits, created_at FROM accounts ORDER BY created_at DESC LIMIT 500";
    const rows = await db.all(statement, query ? [query] : []);
    const users = rows.map((row) => ({
      ...row,
      credits: Number(row.credits),
      banned: Boolean(row.banned),
      protected: row.username === adminUsername,
    }));
    jsonReply(res, 200, { users });
  }

  async function listFeedback(res, params) {
    const query = (params.get("query") || "").trim().toLowerCase();
    const from = `FROM user_feedback f JOIN accounts a ON a.id = f.account_id
      WHERE INSTR(a.username, ?) > 0 OR INSTR(LOWER(f.message), ?) > 0`;
    const totalRow = await db.get("SELECT COUNT(*) AS total " + from, [query, query]);
    const total = Number(totalRow?.total ?? 0);
    const pages = Math.max(1, Math.ceil(total / 20));
    const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get("page"))) || 1));
    const feedback = await db.all(
      `SELECT f.id, a.username, f.message, f.created_at AS createdAt
      ${from} ORDER BY f.id DESC LIMIT 20 OFFSET ?`,
      [query, query, (page - 1) * 20],
    );
    jsonReply(res, 200, { feedback, total, page, pages });
  }

  async function userEvents(res, id) {
    const user = await userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    const events = await db.all(
      `SELECT id, kind, tier, model, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, note, created_at
      FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT 100`,
      [id],
    );
    jsonReply(res, 200, { user, events });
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
    const { zip, cleared } = await db.transaction(async (tx) => {
      const { maxId } = await tx.get(
        "SELECT COALESCE(MAX(id), 0) AS maxId FROM credit_events WHERE kind = 'usage'",
      );
      const events = await tx.all("SELECT * FROM credit_events ORDER BY id");
      const archive = zipFiles([
        { name: "积分流水.csv", data: eventsCsv(events) },
        { name: "积分流水.json", data: JSON.stringify({ exportedAt: Date.now(), events }, null, 2) },
      ]);
      const { changes } = await tx.run("DELETE FROM credit_events WHERE kind = 'usage' AND id <= ?", [
        Number(maxId) || 0,
      ]);
      return { zip: archive, cleared: changes };
    });
    await recordAudit({ req, kind: "admin", action: "usage-reset", detail: { cleared } });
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
    const user = await userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    if (user.protected) return err(res, 403, "不能封禁内置管理员账号。");
    await db.transaction(async (tx) => {
      await tx.run("UPDATE accounts SET banned = ? WHERE id = ?", [banned ? 1 : 0, id]);
      if (banned) await tx.run("DELETE FROM sessions WHERE account_id = ?", [id]);
    });
    await recordAudit({ req, kind: "admin", action: banned ? "ban" : "unban", detail: { target: user.username } });
    jsonReply(res, 200, { ok: true });
  }

  async function setUserRole(req, res, id) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    const user = await userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    if (user.protected) return err(res, 403, "不能修改内置管理员账号的角色。");
    if (body?.role !== "user" && body?.role !== "admin") return err(res, 400, "角色只能是 user 或 admin。");
    await db.run("UPDATE accounts SET role = ? WHERE id = ?", [body.role, id]);
    await recordAudit({ req, kind: "admin", action: "role", detail: { target: user.username, role: body.role } });
    jsonReply(res, 200, { ok: true });
  }

  async function adjustUserCredits(req, res, id) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    const user = await userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    const deltaCredits = Number(body?.deltaCredits);
    if (!Number.isFinite(deltaCredits) || Math.abs(deltaCredits) > 1e9) {
      return err(res, 400, "积分调整数值无效。");
    }
    const note = typeof body?.note === "string" ? body.note.slice(0, 200) : "";
    const balance = await billing.adjustCredits(id, Math.round(deltaCredits * MICROS_PER_CREDIT), note);
    await recordAudit({ req, kind: "admin", action: "credits", detail: { target: user.username, deltaCredits } });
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
    for (const [name, value] of Object.entries(next)) await billing.setSetting(name, value);
    if (changed.length) {
      await recordAudit({ req, kind: "admin", action: "settings", detail: { changed } });
    }
    jsonReply(res, 200, { settings: await billing.publicSettings() });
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
      if (!params.has("id")) return jsonReply(res, 200, await decisionList(db, params));
      const accountId = params.get("accountId");
      const retainedId = params.get("retainedId");
      const workspace = await decisionDetail(db, accountId, params.get("id"), retainedId);
      if (!workspace) return err(res, 404, "该决策不存在。");
      await recordAudit({
        req,
        accountId: account.id,
        kind: "admin",
        action: "decision-view",
        detail: { accountId, workspaceId: workspace.id, retainedId },
      });
      return jsonReply(res, 200, { workspace });
    }
    if (isGet && segments.length === 1 && segments[0] === "usage") return usage(res, url.searchParams);
    if (isGet && segments.length === 1 && segments[0] === "logs") return logs(res, url.searchParams);
    if (isGet && segments.length === 1 && segments[0] === "storage") {
      return jsonReply(res, 200, await db.storageStats());
    }
    if (req.method === "POST" && segments.length === 2 && segments[0] === "usage" && segments[1] === "reset") {
      return usageReset(req, res);
    }
    if (segments[0] === "settings" && segments.length === 1) {
      if (isGet) return jsonReply(res, 200, { settings: await billing.publicSettings() });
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

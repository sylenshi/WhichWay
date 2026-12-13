import { MICROS_PER_CREDIT, normalizePrices } from "../billing/index.js";

export const adminBasePath = "/orchestrate/admin";

const jsonReply = (res, status, data) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
};
const err = (res, status, error) => jsonReply(res, status, { error });

export function createAdminApi({ db, billing, readBody, adminUsername }) {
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
      settings: billing.publicSettings(),
    });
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

  function userEvents(res, id) {
    const user = userRow(id);
    if (!user) return err(res, 404, "用户不存在。");
    const events = db
      .prepare(
        `SELECT id, kind, tier, input_tokens, cached_tokens, output_tokens, delta_micro, balance_after_micro, note, created_at
        FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT 100`,
      )
      .all(id);
    jsonReply(res, 200, { user, events });
  }

  async function setBanned(res, id, banned) {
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
    jsonReply(res, 200, { balance });
  }

  async function updateSettings(req, res) {
    const body = await readJson(req, res);
    if (body === null) return err(res, 400, "请求格式无效。");
    if (body.prices !== undefined) {
      const prices = normalizePrices(body.prices);
      if (!prices) {
        return err(res, 400, "价格需要 light、standard、strong 三档各自的输入、缓存、输出非负数值。");
      }
      billing.setSetting("prices", prices);
    }
    if (body.initialCredits !== undefined) {
      const credits = Number(body.initialCredits);
      if (!Number.isFinite(credits) || credits < 0 || credits > 1e9) return err(res, 400, "初始额度数值无效。");
      billing.setSetting("initialCredits", Math.round(credits * MICROS_PER_CREDIT));
    }
    if (body.signupAllowed !== undefined) {
      billing.setSetting("signupAllowed", Boolean(body.signupAllowed));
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
    if (segments[0] === "settings" && segments.length === 1) {
      if (isGet) return jsonReply(res, 200, { settings: billing.publicSettings() });
      if (req.method === "POST") return updateSettings(req, res);
    }
    if (isGet && segments[0] === "users" && segments.length === 1) return listUsers(res, url.searchParams);
    if (isGet && segments[0] === "users" && segments[2] === "events") return userEvents(res, segments[1]);
    if (req.method === "POST" && segments[0] === "users" && segments.length === 3) {
      const [, id, action] = segments;
      if (action === "ban" || action === "unban") return setBanned(res, id, action === "ban");
      if (action === "role") return setUserRole(req, res, id);
      if (action === "credits") return adjustUserCredits(req, res, id);
    }
    return err(res, 404, "接口不存在。");
  }

  return { handle };
}

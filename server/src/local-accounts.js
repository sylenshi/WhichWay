import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseSavedExpertNames } from "../../shared/experts.mjs";

import { demoSnapshot } from "./demo-account.js";
import { authorizationUrl, fetchZhihuIdentity } from "./zhihu-login.js";

const oauthSeconds = 600;
const sessionSeconds = 7 * 24 * 60 * 60;
const digest = (token) => createHash("sha256").update(token).digest("hex");

export function createLocalAccounts({
  filename, origin, readBody, zhihu, request = fetch, allowedOrigins = new Set([origin]),
  basePath = "/orchestrate/local", callbackPath = basePath + "/zhihu/callback",
  loginPath = "/", homePath = "/", cloud = false,
}) {
  const sessionCookie = cloud ? "__Host-whichway_session" : "whichway_dev_session";
  const oauthCookie = cloud ? "__Secure-whichway_state" : "whichway_zhihu_state";
  const loginError = (code) => loginPath + "?login=" + code;
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS zhihu_identities (
      subject TEXT PRIMARY KEY, account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), display_name TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS zhihu_avatars (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), url TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS oauth_attempts (
      challenge_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS account_data (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL, snapshot TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_accounts (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
    ) STRICT;
  `);

  function isSameOrigin(req) {
    const requestOrigin = req.headers.origin;
    if (!allowedOrigins.has(requestOrigin)) return false;
    return !cloud || new URL(requestOrigin).host === req.headers.host;
  }

  function cookieValue(req, name) {
    const cookie = (req.headers.cookie || "").split(";").map((part) => part.trim())
      .find((part) => part.startsWith(name + "="));
    const value = cookie?.slice(name.length + 1);
    return value && /^[0-9a-f]{64}$/.test(value) ? value : undefined;
  }

  function cookieToken(req) {
    return cookieValue(req, sessionCookie);
  }

  function session(req) {
    const token = cookieToken(req);
    if (!token) return null;
    return db.prepare(`SELECT a.id, COALESCE(z.display_name, '体验账号') AS username, v.url AS avatarUrl FROM sessions s JOIN accounts a ON a.id = s.account_id
      LEFT JOIN zhihu_identities z ON z.account_id = a.id LEFT JOIN zhihu_avatars v ON v.account_id = a.id
      LEFT JOIN demo_accounts d ON d.account_id = a.id
      WHERE s.token_hash = ? AND s.expires_at > ? AND (z.account_id IS NOT NULL OR d.expires_at > ?)`).get(digest(token), Date.now(), Date.now()) || null;
  }

  const secure = origin.startsWith("https:") ? "; Secure" : "";
  const sessionPath = cloud ? "/" : "/orchestrate";
  const sessionHeader = (token) => `${sessionCookie}=${token}; HttpOnly; SameSite=Lax; Path=${sessionPath}; Max-Age=${token ? sessionSeconds : 0}${secure}`;
  const challengeHeader = (state) => `${oauthCookie}=${state}; HttpOnly; SameSite=Lax; Path=${callbackPath}; Max-Age=${state ? oauthSeconds : 0}${secure}`;

  function redirect(res, location, cookies = []) {
    res.writeHead(303, { Location: location, "Set-Cookie": cookies, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    res.end();
  }

  function issueSession(req, accountId) {
    const previous = cookieToken(req);
    if (previous) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(digest(previous));
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
    const token = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(digest(token), accountId, Date.now() + sessionSeconds * 1000);
    return token;
  }

  function startDemo(req, res) {
    if (session(req)) return reply(res, 200, { ok: true });
    db.exec("BEGIN IMMEDIATE");
    let token;
    try {
      const now = Date.now();
      db.prepare("DELETE FROM sessions WHERE account_id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)").run(now);
      db.prepare("DELETE FROM account_data WHERE account_id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)").run(now);
      db.prepare("DELETE FROM accounts WHERE id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)").run(now);

      const accountId = randomUUID();
      db.prepare("INSERT INTO accounts VALUES (?, ?, '', '')").run(accountId, "demo:" + accountId);
      db.prepare("INSERT INTO demo_accounts VALUES (?, ?)").run(accountId, now + sessionSeconds * 1000);
      db.prepare("INSERT INTO account_data VALUES (?, 1, ?)").run(accountId, JSON.stringify(demoSnapshot));
      token = issueSession(req, accountId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return reply(res, 201, { ok: true }, token);
  }

  function linkZhihu({ subject, displayName, avatarUrl }) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = db.prepare("SELECT account_id FROM zhihu_identities WHERE subject = ?").get(subject);
      let accountId = existing?.account_id;
      if (accountId) {
        db.prepare("UPDATE zhihu_identities SET display_name = ? WHERE subject = ?").run(displayName, subject);
      } else {
        accountId = randomUUID();
        db.prepare("INSERT INTO accounts VALUES (?, ?, '', '')").run(accountId, "zhihu:" + accountId);
        db.prepare("INSERT INTO zhihu_identities VALUES (?, ?, ?)").run(subject, accountId, displayName);
      }
      if (avatarUrl) {
        db.prepare("INSERT INTO zhihu_avatars VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET url = excluded.url")
          .run(accountId, avatarUrl);
      } else {
        db.prepare("DELETE FROM zhihu_avatars WHERE account_id = ?").run(accountId);
      }
      db.exec("COMMIT");
      return accountId;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  async function handleZhihu(req, res, action) {
    // OAuth remains on its registered callback origin, with its own state cookie.
    if (cloud && action === "zhihu/start" && req.headers.host !== new URL(origin).host) {
      return redirect(res, origin + basePath + "/zhihu/start");
    }
    if (!zhihu) return redirect(res, loginError("unavailable"));
    if (action === "zhihu/start") {
      const challenge = randomBytes(32).toString("hex");
      db.prepare("DELETE FROM oauth_attempts WHERE expires_at <= ?").run(Date.now());
      db.prepare("INSERT INTO oauth_attempts VALUES (?, ?)").run(digest(challenge), Date.now() + oauthSeconds * 1000);
      return redirect(res, authorizationUrl(zhihu, challenge), [challengeHeader(challenge)]);
    }
    const url = new URL(req.url, origin);
    const state = url.searchParams.get("state");
    const storedState = cookieValue(req, oauthCookie);
    const clear = challengeHeader("");
    if (!state || state !== storedState) return redirect(res, loginError("state"), [clear]);
    const attempt = db.prepare("DELETE FROM oauth_attempts WHERE challenge_hash = ? RETURNING expires_at").get(digest(state));
    if (!attempt || attempt.expires_at <= Date.now()) return redirect(res, loginError("state"), [clear]);
    const code = url.searchParams.get("authorization_code") || url.searchParams.get("code");
    if (!code || code.length > 4096) return redirect(res, loginError("cancelled"), [clear]);
    try {
      const identity = await fetchZhihuIdentity(zhihu, code, request);
      const token = issueSession(req, linkZhihu(identity));
      return redirect(res, homePath, [clear, sessionHeader(token)]);
    } catch {
      return redirect(res, loginError("failed"), [clear]);
    }
  }

  function reply(res, status, data, token) {
    const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
    if (token !== undefined) {
      headers["Set-Cookie"] = sessionHeader(token);
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(data));
  }

  const err = (res, status, error) => reply(res, status, { error });
  const authRequired = (res) => err(res, 401, "请先登录问径。");

  async function handle(req, res, path) {
    const action = path === callbackPath ? "zhihu/callback" : path.slice(basePath.length + 1);
    const method = req.method;
    if (method === "GET" && (path === basePath + "/zhihu/start" || path === callbackPath)) {
      return handleZhihu(req, res, action);
    }
    const demoLogin = cloud && action === "demo" && method === "POST";
    if (!["data", "logout"].includes(action) && !(cloud && action === "session" && method === "GET") && !demoLogin) {
      return err(res, 404, "接口不存在。");
    }
    if (method !== "GET" && (!isSameOrigin(req) ||
      req.headers["content-type"]?.split(";")[0] !== "application/json")) {
      return err(res, 403, "该请求只能从问径同源页面发起。");
    }
    if (demoLogin) return startDemo(req, res);
    const account = session(req);
    if (!account) return authRequired(res);
    if (action === "session") {
      res.writeHead(204, { "Cache-Control": "no-store", "X-WhichWay-Account": account.id });
      return res.end();
    }
    let body;
    if (method === "POST" || method === "PUT") {
      try {
        body = JSON.parse((await readBody(req, method === "PUT" ? 8 * 1024 * 1024 : 4096)).toString());
      } catch {
        return err(res, 400, "请求格式无效或内容过大。");
      }
    }
    if (method === "GET" && action === "data") {
      const row = db.prepare("SELECT version, snapshot FROM account_data WHERE account_id = ?").get(account.id);
      return reply(res, 200, { account, version: row?.version || 0, snapshot: row?.snapshot ? JSON.parse(row.snapshot) : null });
    }
    if (req.headers["x-whichway-account"] !== account.id) {
      return err(res, 409, "当前浏览器会话已切换，请重新加载。");
    }
    if (method === "POST" && action === "logout") {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(digest(cookieToken(req)));
      return reply(res, 200, { ok: true }, "");
    }
    if (method === "PUT" && action === "data") {
      const { version, snapshot } = body || {};
      if (!Number.isSafeInteger(version) || version < 0 || ![11, 12].includes(snapshot?.workspace?.version) ||
        !Array.isArray(snapshot?.workspace?.workspaces) || !Array.isArray(snapshot.expertTeam)) {
        return err(res, 400, "保存的数据格式无效。");
      }
      const stored = JSON.stringify({ workspace: snapshot.workspace, expertTeam: parseSavedExpertNames(JSON.stringify(snapshot.expertTeam)) });
      db.prepare("INSERT OR IGNORE INTO account_data VALUES (?, 0, NULL)").run(account.id);
      const result = db.prepare("UPDATE account_data SET version = version + 1, snapshot = ? WHERE account_id = ? AND version = ?")
        .run(stored, account.id, version);
      if (result.changes !== 1) return err(res, 409, "另一个窗口已保存更新。请重新加载后继续编辑。");
      return reply(res, 200, { version: version + 1 });
    }
    return err(res, 404, "接口不存在。");
  }

  return { handle, session, authRequired, isSameOrigin, close: () => db.close() };
}

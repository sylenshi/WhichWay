import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

import { demoSnapshot } from "./demo-account.js";

const scrypt = promisify(scryptCallback);
const sessionSeconds = 7 * 24 * 60 * 60;
const keyLength = 32;
const dummySalt = randomBytes(16);
const dummyHash = scryptSync("whichway-account-dummy", dummySalt, keyLength);
const digest = (token) => createHash("sha256").update(token).digest("hex");
const usernamePattern = /^[a-z0-9_]{3,32}$/;
const expertSnapshotKeys = new Set(["expertTeam", "expertConsultation", "expertId", "consultations"]);

function stripExpertSnapshot(value) {
  if (Array.isArray(value)) return value.map(stripExpertSnapshot);
  if (!value || typeof value !== "object") return value;
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    if (expertSnapshotKeys.has(key)) continue;
    next[key] = stripExpertSnapshot(child);
  }
  return next;
}

function storedSnapshot(snapshot) {
  const cleaned = stripExpertSnapshot(snapshot);
  return JSON.stringify({ workspace: cleaned.workspace });
}

function normalizeUsername(value) {
  if (typeof value !== "string") return null;
  const username = value.trim().toLowerCase();
  return usernamePattern.test(username) ? username : null;
}

function validPassword(value) {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

async function credentialsMatch(password, row) {
  const usable = validPassword(password) ? password : "";
  const salt = row?.salt ? Buffer.from(row.salt, "hex") : dummySalt;
  const expected = row?.password_hash ? Buffer.from(row.password_hash, "hex") : dummyHash;
  const actual = await scrypt(usable, salt, keyLength);
  const same = expected.length === actual.length && timingSafeEqual(actual, expected);
  return Boolean(row?.salt && row.password_hash && validPassword(password) && same);
}

function isUniqueViolation(error) {
  return error?.errcode === 2067 || /UNIQUE constraint failed/.test(error?.message || "");
}

const sessionCookieNames = ["__Host-whichway_session", "whichway_session"];

export function createLocalAccounts({ filename, readBody, basePath = "/orchestrate/account" }) {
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
    CREATE TABLE IF NOT EXISTS account_data (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL, snapshot TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_accounts (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
    ) STRICT;
  `);

  function tableExists(name) {
    return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name));
  }

  function retireZhihuAccounts() {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (tableExists("zhihu_avatars")) {
        db.exec(
          "DELETE FROM zhihu_avatars WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')",
        );
      }
      if (tableExists("zhihu_identities")) {
        db.exec(
          "DELETE FROM zhihu_identities WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')",
        );
      }
      db.exec(`
        DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%');
        DELETE FROM account_data WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%');
        DELETE FROM accounts WHERE username LIKE 'zhihu:%';
        DROP TABLE IF EXISTS zhihu_avatars;
        DROP TABLE IF EXISTS zhihu_identities;
        DROP TABLE IF EXISTS oauth_attempts;
      `);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  retireZhihuAccounts();

  function scrubStoredSnapshots() {
    const rows = db.prepare("SELECT account_id, snapshot FROM account_data WHERE snapshot IS NOT NULL").all();
    const update = db.prepare("UPDATE account_data SET snapshot = ? WHERE account_id = ?");
    for (const row of rows) {
      let parsed;
      try {
        parsed = JSON.parse(row.snapshot);
      } catch {
        continue;
      }
      const next = storedSnapshot(parsed);
      if (next !== row.snapshot) update.run(next, row.account_id);
    }
  }

  scrubStoredSnapshots();

  function requestIsSecure(req) {
    const forwarded = String(req.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim();
    if (forwarded) return forwarded === "https";
    return (req.headers.origin || "").startsWith("https://");
  }

  function cookieValue(req, name) {
    const cookie = (req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(name + "="));
    const value = cookie?.slice(name.length + 1);
    return value && /^[0-9a-f]{64}$/.test(value) ? value : undefined;
  }

  function presentedSessionTokens(req) {
    return sessionCookieNames.map((name) => cookieValue(req, name)).filter(Boolean);
  }

  function session(req) {
    const lookup = db.prepare(
      `SELECT a.id,
      CASE WHEN d.account_id IS NOT NULL THEN '体验账号' ELSE a.username END AS username
      FROM sessions s JOIN accounts a ON a.id = s.account_id
      LEFT JOIN demo_accounts d ON d.account_id = a.id
      WHERE s.token_hash = ? AND s.expires_at > ? AND (d.account_id IS NULL OR d.expires_at > ?)
        AND (d.account_id IS NOT NULL OR a.password_hash != '')`,
    );
    const now = Date.now();
    for (const token of presentedSessionTokens(req)) {
      const row = lookup.get(digest(token), now, now);
      if (row) return row;
    }
    return null;
  }

  const sessionHeader = (req, token) => {
    const https = requestIsSecure(req);
    const name = https ? "__Host-whichway_session" : "whichway_session";
    const secure = https ? "; Secure" : "";
    return `${name}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${token ? sessionSeconds : 0}${secure}`;
  };

  function clearSessionCookies() {
    return [
      "__Host-whichway_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
      "whichway_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    ];
  }

  function sessionCookies(req, token) {
    if (!token) return clearSessionCookies();
    const https = requestIsSecure(req);
    const active = https ? "__Host-whichway_session" : "whichway_session";
    return [sessionHeader(req, token), ...clearSessionCookies().filter((item) => !item.startsWith(`${active}=`))];
  }

  function revokePresentedSessions(req) {
    const revoke = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
    for (const token of presentedSessionTokens(req)) revoke.run(digest(token));
  }

  function issueSession(req, accountId) {
    revokePresentedSessions(req);
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
    const token = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(
      digest(token),
      accountId,
      Date.now() + sessionSeconds * 1000,
    );
    return token;
  }

  function startDemo(req, res) {
    if (session(req)) return reply(res, 200, { ok: true });
    db.exec("BEGIN IMMEDIATE");
    let token;
    try {
      const now = Date.now();
      db.prepare(
        "DELETE FROM sessions WHERE account_id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)",
      ).run(now);
      db.prepare(
        "DELETE FROM account_data WHERE account_id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)",
      ).run(now);
      db.prepare("DELETE FROM accounts WHERE id IN (SELECT account_id FROM demo_accounts WHERE expires_at <= ?)").run(
        now,
      );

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
    return reply(res, 201, { ok: true }, token, req);
  }

  function reply(res, status, data, token, req) {
    const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
    if (token !== undefined) {
      headers["Set-Cookie"] = sessionCookies(req, token);
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(data));
  }

  const err = (res, status, error) => reply(res, status, { error });
  const authRequired = (res) => err(res, 401, "请先登录问径。");
  const invalidCredentials = (res) => err(res, 401, "账号或密码不正确。");

  async function register(req, res, body) {
    const username = normalizeUsername(body?.username);
    const password = body?.password;
    if (!username || !validPassword(password)) {
      return err(res, 400, "账号需为 3–32 位字母、数字或下划线，密码需为 8–128 位。");
    }
    const salt = randomBytes(16);
    const passwordHash = (await scrypt(password, salt, keyLength)).toString("hex");
    const accountId = randomUUID();
    try {
      db.prepare("INSERT INTO accounts VALUES (?, ?, ?, ?)").run(
        accountId,
        username,
        salt.toString("hex"),
        passwordHash,
      );
    } catch (error) {
      if (isUniqueViolation(error)) return err(res, 409, "这个账号已经注册。");
      throw error;
    }
    return reply(res, 201, { ok: true }, issueSession(req, accountId), req);
  }

  async function login(req, res, body) {
    const username = normalizeUsername(body?.username);
    const row = username
      ? db.prepare("SELECT id, salt, password_hash FROM accounts WHERE username = ?").get(username)
      : null;
    const passwordAccount = row?.salt && row.password_hash ? row : null;
    if (!(await credentialsMatch(body?.password, passwordAccount))) return invalidCredentials(res);
    return reply(res, 200, { ok: true }, issueSession(req, row.id), req);
  }

  async function handle(req, res, path) {
    if (!path.startsWith(basePath + "/")) return err(res, 404, "接口不存在。");
    const action = path.slice(basePath.length + 1);
    const method = req.method;
    const demoLogin = action === "demo" && method === "POST";
    const credentials = method === "POST" && (action === "register" || action === "login");
    if (
      !["data", "logout"].includes(action) &&
      !(action === "session" && method === "GET") &&
      !demoLogin &&
      !credentials
    ) {
      return err(res, 404, "接口不存在。");
    }
    if (method !== "GET" && req.headers["content-type"]?.split(";")[0] !== "application/json") {
      return err(res, 400, "请求格式无效或内容过大。");
    }
    if (demoLogin) return startDemo(req, res);
    let body;
    if (method === "POST" || method === "PUT") {
      try {
        body = JSON.parse((await readBody(req, method === "PUT" ? 8 * 1024 * 1024 : 4096)).toString());
      } catch (error) {
        if (typeof error?.close === "function") {
          res.once("finish", () => error.close());
          res.once("close", () => error.close());
        }
        return err(res, 400, "请求格式无效或内容过大。");
      }
    }
    if (action === "register") return register(req, res, body);
    if (action === "login") return login(req, res, body);
    const account = session(req);
    if (!account) return authRequired(res);
    if (action === "session") {
      res.writeHead(204, { "Cache-Control": "no-store", "X-WhichWay-Account": account.id });
      return res.end();
    }
    if (method === "GET" && action === "data") {
      const row = db.prepare("SELECT version, snapshot FROM account_data WHERE account_id = ?").get(account.id);
      return reply(res, 200, {
        account,
        version: row?.version || 0,
        snapshot: row?.snapshot ? stripExpertSnapshot(JSON.parse(row.snapshot)) : null,
      });
    }
    if (req.headers["x-whichway-account"] !== account.id) {
      return err(res, 409, "当前浏览器会话已切换，请重新加载。");
    }
    if (method === "POST" && action === "logout") {
      revokePresentedSessions(req);
      return reply(res, 200, { ok: true }, "", req);
    }
    if (method === "PUT" && action === "data") {
      const { version, snapshot } = body || {};
      if (
        !Number.isSafeInteger(version) ||
        version < 0 ||
        ![11, 12].includes(snapshot?.workspace?.version) ||
        !Array.isArray(snapshot?.workspace?.workspaces)
      ) {
        return err(res, 400, "保存的数据格式无效。");
      }
      const stored = storedSnapshot(snapshot);
      db.prepare("INSERT OR IGNORE INTO account_data VALUES (?, 0, NULL)").run(account.id);
      const result = db
        .prepare("UPDATE account_data SET version = version + 1, snapshot = ? WHERE account_id = ? AND version = ?")
        .run(stored, account.id, version);
      if (result.changes !== 1) return err(res, 409, "另一个窗口已保存更新。请重新加载后继续编辑。");
      return reply(res, 200, { version: version + 1 });
    }
    return err(res, 404, "接口不存在。");
  }

  return { handle, session, authRequired, close: () => db.close() };
}

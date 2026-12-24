import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

import { createBilling } from "../billing/index.js";
import { ensureDb, openDatabase } from "../db/index.js";
import { createAudit, recordAudit } from "./audit.js";
import { adminBasePath, createAdminApi } from "./admin.js";
import { retainRemovedDecisions } from "./decisions.js";

const scrypt = promisify(scryptCallback);
const sessionSeconds = 7 * 24 * 60 * 60;
const keyLength = 32;
const dummySalt = randomBytes(16);
const dummyHash = scryptSync("whichway-account-dummy", dummySalt, keyLength);
const digest = (token) => createHash("sha256").update(token).digest("hex");
const usernamePattern = /^[a-z0-9_]{3,32}$/;
// 自选头像的样式 ID 形如「色系-径」（amber-steps）；具体有哪些取值由前端维护。
const avatarPattern = /^[a-z]{1,16}-[a-z]{1,16}$/;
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

const sessionCookieNames = ["__Host-whichway_session", "whichway_session"];

export async function createLocalAccounts({
  db: providedDb,
  driver,
  filename,
  mysql,
  logger,
  readBody,
  basePath = "/orchestrate/account",
  admin,
}) {
  const db = providedDb
    ? ensureDb(providedDb)
    : await openDatabase({
        driver: driver || (mysql ? "auto" : "sqlite"),
        filename,
        mysql,
        logger,
      });

  const isMysql = db.dialect === "mysql";

  if (isMysql) {
    await db.exec([
      `CREATE TABLE IF NOT EXISTS accounts (
        id VARCHAR(64) PRIMARY KEY,
        username VARCHAR(64) NOT NULL UNIQUE,
        salt VARCHAR(128) NOT NULL,
        password_hash VARCHAR(256) NOT NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'user',
        banned TINYINT NOT NULL DEFAULT 0,
        credits BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL DEFAULT 0,
        avatar VARCHAR(64) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash VARCHAR(128) PRIMARY KEY,
        account_id VARCHAR(64) NOT NULL,
        expires_at BIGINT NOT NULL,
        INDEX sessions_account (account_id),
        CONSTRAINT fk_sessions_account FOREIGN KEY (account_id) REFERENCES accounts(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS account_data (
        account_id VARCHAR(64) PRIMARY KEY,
        version INT NOT NULL,
        snapshot LONGTEXT NULL,
        CONSTRAINT fk_account_data_account FOREIGN KEY (account_id) REFERENCES accounts(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS deleted_decisions (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        account_id VARCHAR(64) NOT NULL,
        workspace_id VARCHAR(128) NOT NULL,
        title VARCHAR(512) NOT NULL,
        deleted_at BIGINT NOT NULL,
        workspace LONGTEXT NOT NULL,
        INDEX deleted_decisions_workspace (account_id, workspace_id),
        CONSTRAINT fk_deleted_decisions_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS user_feedback (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        account_id VARCHAR(64) NOT NULL,
        message MEDIUMTEXT NOT NULL,
        created_at BIGINT NOT NULL,
        INDEX user_feedback_account (account_id),
        CONSTRAINT fk_user_feedback_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ]);
  } else {
    await db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user', banned INTEGER NOT NULL DEFAULT 0,
        credits INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0,
        avatar TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS account_data (
        account_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL, snapshot TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS deleted_decisions (
        id INTEGER PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL, title TEXT NOT NULL, deleted_at INTEGER NOT NULL, workspace TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS deleted_decisions_workspace ON deleted_decisions(account_id, workspace_id);
      CREATE TABLE IF NOT EXISTS user_feedback (
        id INTEGER PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        message TEXT NOT NULL, created_at INTEGER NOT NULL
      ) STRICT;
    `);
  }

  async function retireZhihuAccounts() {
    const hasAvatars = await db.tableExists("zhihu_avatars");
    const hasIdentities = await db.tableExists("zhihu_identities");
    const hasOauth = await db.tableExists("oauth_attempts");
    await db.transaction(async (tx) => {
      if (hasAvatars) {
        await tx.run("DELETE FROM zhihu_avatars WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')");
      }
      if (hasIdentities) {
        await tx.run(
          "DELETE FROM zhihu_identities WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')",
        );
      }
      await tx.run("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')");
      await tx.run(
        "DELETE FROM account_data WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'zhihu:%')",
      );
      await tx.run("DELETE FROM accounts WHERE username LIKE 'zhihu:%'");
    });
    if (hasAvatars) await db.exec("DROP TABLE IF EXISTS zhihu_avatars");
    if (hasIdentities) await db.exec("DROP TABLE IF EXISTS zhihu_identities");
    if (hasOauth) await db.exec("DROP TABLE IF EXISTS oauth_attempts");
  }

  // 体验账号已下线：清掉历史体验账号及其数据，避免旧库残留可登录的过期空间。
  async function retireDemoAccounts() {
    const hasDemo = await db.tableExists("demo_accounts");
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'demo:%')");
      await tx.run(
        "DELETE FROM account_data WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'demo:%')",
      );
      await tx.run("DELETE FROM accounts WHERE username LIKE 'demo:%'");
    });
    if (hasDemo) await db.exec("DROP TABLE IF EXISTS demo_accounts");
  }

  await retireZhihuAccounts();
  await retireDemoAccounts();

  const billing = await createBilling(db);
  const audit = await createAudit(db);
  // 启动即按保留期清理一次过期操作日志（0 表示永久保留）。
  await audit.prune(await billing.getSetting("logRetentionDays"));

  // 旧库迁移：补上角色、封禁、积分、注册时间和自选头像列；首次补列时给存量账号回填初始积分。
  async function migrateAccounts() {
    const columns = await db.getColumns("accounts");
    const add = async (name, sqliteDef, mysqlDef) => {
      if (columns.has(name)) return;
      await db.exec(`ALTER TABLE accounts ADD COLUMN ${isMysql ? mysqlDef : sqliteDef}`);
    };
    await add("role", "role TEXT NOT NULL DEFAULT 'user'", "role VARCHAR(32) NOT NULL DEFAULT 'user'");
    await add("banned", "banned INTEGER NOT NULL DEFAULT 0", "banned TINYINT NOT NULL DEFAULT 0");
    const hadCredits = columns.has("credits");
    await add("credits", "credits INTEGER NOT NULL DEFAULT 0", "credits BIGINT NOT NULL DEFAULT 0");
    await add("created_at", "created_at INTEGER NOT NULL DEFAULT 0", "created_at BIGINT NOT NULL DEFAULT 0");
    // 头像为空表示尚未自选，前端显示统一的默认头像。
    await add("avatar", "avatar TEXT", "avatar VARCHAR(64) NULL");
    if (!hadCredits) {
      await db.run("UPDATE accounts SET credits = ?, created_at = ?", [
        await billing.getSetting("initialCredits"),
        Date.now(),
      ]);
    }
  }

  await migrateAccounts();
  const adminApi = createAdminApi({
    db,
    billing,
    audit,
    readBody,
    adminUsername: normalizeUsername(admin?.username) || "admin",
  });

  // 管理员账号跟随 .env：每次启动同步角色和密码，改密码只需改 .env 后重启。
  // 管理员与普通用户一样参与积分体系，只在引导创建时一次性发放初始积分。
  async function ensureAdminAccount(config) {
    const username = normalizeUsername(config?.username);
    const password = config?.password;
    if (!username) return;
    if (!validPassword(password)) {
      console.warn("WHICHWAY_ADMIN_PASSWORD 不为空且至少 8 位，否则不会创建管理员账号。");
      return;
    }
    const salt = randomBytes(16);
    const passwordHash = (await scrypt(password, salt, keyLength)).toString("hex");
    const row = await db.get("SELECT id FROM accounts WHERE username = ?", [username]);
    if (row) {
      await db.run("UPDATE accounts SET salt = ?, password_hash = ?, role = 'admin', banned = 0 WHERE id = ?", [
        salt.toString("hex"),
        passwordHash,
        row.id,
      ]);
    } else {
      const accountId = randomUUID();
      await db.run(
        "INSERT INTO accounts (id, username, salt, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)",
        [accountId, username, salt.toString("hex"), passwordHash, Date.now()],
      );
      await billing.grantBootstrap(accountId);
    }
  }

  await ensureAdminAccount(admin);

  async function scrubStoredSnapshots() {
    const rows = await db.all("SELECT account_id, snapshot FROM account_data WHERE snapshot IS NOT NULL");
    for (const row of rows) {
      let parsed;
      try {
        parsed = JSON.parse(row.snapshot);
      } catch {
        continue;
      }
      const next = storedSnapshot(parsed);
      if (next !== row.snapshot) {
        await db.run("UPDATE account_data SET snapshot = ? WHERE account_id = ?", [next, row.account_id]);
      }
    }
  }

  await scrubStoredSnapshots();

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

  async function session(req) {
    const now = Date.now();
    for (const token of presentedSessionTokens(req)) {
      const row = await db.get(
        `SELECT a.id, a.username, a.role, a.banned, a.credits, a.avatar
          FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND a.password_hash != ''`,
        [digest(token), now],
      );
      if (row) return { ...row, credits: Number(row.credits), banned: Boolean(row.banned) };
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

  async function revokePresentedSessions(req) {
    for (const token of presentedSessionTokens(req)) {
      await db.run("DELETE FROM sessions WHERE token_hash = ?", [digest(token)]);
    }
  }

  async function issueSession(req, accountId) {
    await revokePresentedSessions(req);
    await db.run("DELETE FROM sessions WHERE expires_at <= ?", [Date.now()]);
    const token = randomBytes(32).toString("hex");
    await db.run("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)", [
      digest(token),
      accountId,
      Date.now() + sessionSeconds * 1000,
    ]);
    return token;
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
    if (!(await billing.signupAllowed())) return err(res, 403, "暂时未开放注册。");
    const salt = randomBytes(16);
    const passwordHash = (await scrypt(password, salt, keyLength)).toString("hex");
    const accountId = randomUUID();
    try {
      await db.run("INSERT INTO accounts (id, username, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)", [
        accountId,
        username,
        salt.toString("hex"),
        passwordHash,
        Date.now(),
      ]);
    } catch (error) {
      if (db.isUniqueViolation(error)) return err(res, 409, "这个账号已经注册。");
      throw error;
    }
    await billing.grantInitial(accountId);
    await recordAudit({ req, kind: "auth", action: "register", accountId });
    return reply(res, 201, { ok: true }, await issueSession(req, accountId), req);
  }

  async function login(req, res, body) {
    const username = normalizeUsername(body?.username);
    const row = username
      ? await db.get("SELECT id, salt, password_hash, banned FROM accounts WHERE username = ?", [username])
      : null;
    const passwordAccount = row?.salt && row.password_hash ? row : null;
    const attemptedUsername = { username: String(body?.username ?? "").slice(0, 32) };
    if (!(await credentialsMatch(body?.password, passwordAccount))) {
      await recordAudit({ req, kind: "auth", action: "login-failed", accountId: null, detail: attemptedUsername });
      return invalidCredentials(res);
    }
    if (row.banned) {
      await recordAudit({
        req,
        kind: "auth",
        action: "login-failed",
        accountId: row.id,
        detail: { ...attemptedUsername, reason: "banned" },
      });
      return err(res, 403, "账号已被封禁，如有疑问请联系管理员。");
    }
    await recordAudit({ req, kind: "auth", action: "login", accountId: row.id });
    return reply(res, 200, { ok: true }, await issueSession(req, row.id), req);
  }

  async function saveSnapshot(accountId, version, snapshot) {
    const stored = storedSnapshot(snapshot);
    const insertIgnore = isMysql ? "INSERT IGNORE" : "INSERT OR IGNORE";
    return db.transaction(async (tx) => {
      await tx.run(`${insertIgnore} INTO account_data (account_id, version, snapshot) VALUES (?, 0, NULL)`, [
        accountId,
      ]);
      const previous = await tx.get("SELECT snapshot FROM account_data WHERE account_id = ? AND version = ?", [
        accountId,
        version,
      ]);
      if (!previous) return false;
      await retainRemovedDecisions(tx, accountId, previous.snapshot, snapshot.workspace.workspaces);
      await tx.run("UPDATE account_data SET version = version + 1, snapshot = ? WHERE account_id = ?", [
        stored,
        accountId,
      ]);
      return true;
    });
  }

  async function handle(req, res, path, resolvedAccount) {
    if (path.startsWith(adminBasePath + "/")) {
      return adminApi.handle(req, res, path, resolvedAccount || (await session(req)));
    }
    if (!path.startsWith(basePath + "/")) return err(res, 404, "接口不存在。");
    const action = path.slice(basePath.length + 1);
    const method = req.method;
    const credentials = method === "POST" && (action === "register" || action === "login");
    if (
      !["data", "logout", "summary", "avatar"].includes(action) &&
      !(action === "feedback" && method === "POST") &&
      !(action === "session" && method === "GET") &&
      !credentials
    ) {
      return err(res, 404, "接口不存在。");
    }
    if (method !== "GET" && req.headers["content-type"]?.split(";")[0] !== "application/json") {
      return err(res, 400, "请求格式无效或内容过大。");
    }
    let body;
    if (method === "POST" || method === "PUT") {
      try {
        const limit = method === "PUT" ? 8 * 1024 * 1024 : action === "feedback" ? 64 * 1024 : 4096;
        body = JSON.parse((await readBody(req, limit)).toString());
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
    const account = resolvedAccount || (await session(req));
    if (!account) return authRequired(res);
    if (action === "session") {
      res.writeHead(204, { "Cache-Control": "no-store", "X-WhichWay-Account": account.id });
      return res.end();
    }
    if (method === "GET" && action === "summary") {
      return reply(res, 200, { account });
    }
    if (method === "GET" && action === "data") {
      const row = await db.get("SELECT version, snapshot FROM account_data WHERE account_id = ?", [account.id]);
      return reply(res, 200, {
        account,
        version: row?.version || 0,
        snapshot: row?.snapshot ? stripExpertSnapshot(JSON.parse(row.snapshot)) : null,
      });
    }
    if (req.headers["x-whichway-account"] !== account.id) {
      return err(res, 409, "当前浏览器会话已切换，请重新加载。");
    }
    if (action === "feedback") {
      if (
        typeof body?.message !== "string" ||
        Object.keys(body).length !== 1 ||
        !body.message.trim() ||
        body.message.length > 10000
      ) {
        return err(res, 400, "请提交 1 至 10000 字的文字反馈。");
      }
      await db.run("INSERT INTO user_feedback (account_id, message, created_at) VALUES (?, ?, ?)", [
        account.id,
        body.message.trim(),
        Date.now(),
      ]);
      return reply(res, 201, { ok: true });
    }
    if (method === "POST" && action === "logout") {
      await recordAudit({ req, kind: "auth", action: "logout", accountId: account.id });
      await revokePresentedSessions(req);
      return reply(res, 200, { ok: true }, "", req);
    }
    if (method === "PUT" && action === "avatar") {
      const avatar = body?.avatar ?? null;
      if (avatar !== null && (typeof avatar !== "string" || !avatarPattern.test(avatar))) {
        return err(res, 400, "头像无效。");
      }
      await db.run("UPDATE accounts SET avatar = ? WHERE id = ?", [avatar, account.id]);
      return reply(res, 200, { account: { ...account, avatar } });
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
      if (!(await saveSnapshot(account.id, version, snapshot))) {
        return err(res, 409, "另一个窗口已保存更新。请重新加载后继续编辑。");
      }
      return reply(res, 200, { version: version + 1 });
    }
    return err(res, 404, "接口不存在。");
  }

  return { handle, session, authRequired, billing, audit, driver: db.dialect, close: () => db.close() };
}

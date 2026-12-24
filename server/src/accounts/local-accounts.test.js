import assert from "node:assert/strict";
import http from "node:http";
import { randomBytes, scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createLocalAccounts } from "./local-accounts.js";

const password = "password1";

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sessionCookie(response, name) {
  return response.headers
    .getSetCookie()
    .find((item) => item.startsWith(name + "="))
    ?.split(";")[0];
}

test("password registration isolates account data and logging in again reopens the same space", async () => {
  let origin;
  const service = await createLocalAccounts({ filename: ":memory:", readBody });
  const server = http.createServer((req, res) => {
    req.headers.host = "127.0.0.1:5180";
    service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const api = (path, init) => fetch(`${origin}/orchestrate/account/${path}`, { ...init, redirect: "manual" });
  const headers = { Origin: "http://127.0.0.1:5180", "Content-Type": "application/json" };
  const register = (username, secret = password) =>
    api("register", {
      method: "POST",
      headers,
      body: JSON.stringify({ username, password: secret }),
    });
  const login = (username, secret = password) =>
    api("login", {
      method: "POST",
      headers,
      body: JSON.stringify({ username, password: secret }),
    });

  try {
    assert.equal((await api("zhihu/start")).status, 404);
    assert.equal((await register("ab")).status, 400);
    assert.equal((await register("user-a", "short")).status, 400);

    const created = await register("User_A");
    assert.equal(created.status, 201);
    const firstCookie = sessionCookie(created, "whichway_session");
    assert.match(
      created.headers.getSetCookie().find((item) => item.startsWith("whichway_session=")),
      /HttpOnly/,
    );
    assert.equal((await register("user_a")).status, 409);

    const wrong = await login("user_a", "wrong-password");
    const missing = await login("nobody");
    assert.equal(wrong.status, 401);
    assert.equal(missing.status, 401);
    assert.equal((await wrong.clone().json()).error, (await missing.json()).error);

    const second = await register("user_b");
    const cookieB = sessionCookie(second, "whichway_session");
    const load = async (cookie) => (await api("data", { headers: { Cookie: cookie } })).json();
    const accountA = (await load(firstCookie)).account;
    const accountB = (await load(cookieB)).account;
    assert.equal(accountA.username, "user_a");
    assert.equal(accountA.avatarUrl, undefined);
    assert.equal(accountA.role, "user");
    assert.equal(accountA.banned, false);
    assert.equal(accountA.credits, 2000 * 1_000_000);
    assert.notEqual(accountA.id, accountB.id);
    const summary = await api("summary", { headers: { Cookie: firstCookie } });
    assert.equal(summary.status, 200);
    assert.deepEqual((await summary.json()).account, accountA);
    assert.equal((await api("summary")).status, 401);

    const input = {
      version: 0,
      snapshot: { workspace: { version: 12, workspaces: [] }, expertTeam: ["职业规划师"] },
    };
    const put = (cookie, accountId) =>
      api("data", {
        method: "PUT",
        body: JSON.stringify(input),
        headers: { ...headers, Cookie: cookie, "X-Whichway-Account": accountId },
      });
    assert.equal((await put(firstCookie, accountA.id)).status, 200);
    assert.equal((await put(firstCookie, accountA.id)).status, 409);
    assert.equal((await put(cookieB, accountA.id)).status, 409);
    assert.equal((await load(cookieB)).snapshot, null);

    const again = await login("user_a");
    const returned = await load(sessionCookie(again, "whichway_session"));
    assert.equal(returned.account.id, accountA.id);
    assert.deepEqual(returned.snapshot, { workspace: input.snapshot.workspace });
    assert.equal((await api("data")).status, 401);
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
  }
});

test("a chosen avatar is validated, saved with the account and cleared with null", async () => {
  let origin;
  const service = await createLocalAccounts({ filename: ":memory:", readBody });
  const server = http.createServer((req, res) => {
    req.headers.host = "127.0.0.1:5180";
    service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const api = (path, init) => fetch(`${origin}/orchestrate/account/${path}`, { ...init, redirect: "manual" });
  const headers = { Origin: "http://127.0.0.1:5180", "Content-Type": "application/json" };
  const summaryAvatar = async (cookie) =>
    (await (await api("summary", { headers: { Cookie: cookie } })).json()).account.avatar;

  try {
    const created = await api("register", {
      method: "POST",
      headers,
      body: JSON.stringify({ username: "user_a", password }),
    });
    const cookie = sessionCookie(created, "whichway_session");
    const account = (await (await api("data", { headers: { Cookie: cookie } })).json()).account;
    // 未自选时为空，由前端显示默认头像。
    assert.equal(account.avatar, null);

    const save = (avatar, extra = {}) =>
      api("avatar", {
        method: "PUT",
        body: JSON.stringify({ avatar }),
        headers: { ...headers, Cookie: cookie, "X-Whichway-Account": account.id, ...extra },
      });
    assert.equal((await save("amber-steps")).status, 200);
    assert.deepEqual((await (await api("summary", { headers: { Cookie: cookie } })).json()).account, {
      ...account,
      avatar: "amber-steps",
    });
    assert.equal((await save("Amber Steps")).status, 400);
    assert.equal((await save("amber-steps", { Cookie: "" })).status, 401);
    assert.equal((await save("amber-steps", { "X-Whichway-Account": "someone-else" })).status, 409);
    assert.equal(await summaryAvatar(cookie), "amber-steps");

    // 自选头像随账号保存，重新登录仍然生效；传 null 恢复默认。
    const again = await api("login", {
      method: "POST",
      headers,
      body: JSON.stringify({ username: "user_a", password }),
    });
    const reopened = await (
      await api("data", { headers: { Cookie: sessionCookie(again, "whichway_session") } })
    ).json();
    assert.equal(reopened.account.avatar, "amber-steps");
    assert.equal((await save(null)).status, 200);
    assert.equal(await summaryAvatar(cookie), null);
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
  }
});

test("cloud account snapshots survive service restarts and reappear on a second device", async () => {
  const folder = await mkdtemp(join(tmpdir(), "whichway-account-test-"));
  const origin = "https://whichway.example.test";
  const filename = join(folder, "accounts.sqlite");
  const previous = new DatabaseSync(filename);
  previous.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE zhihu_identities (
      subject TEXT PRIMARY KEY, account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), display_name TEXT NOT NULL
    ) STRICT;
    CREATE TABLE zhihu_avatars (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), url TEXT NOT NULL
    ) STRICT;
    CREATE TABLE oauth_attempts (
      challenge_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE account_data (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL, snapshot TEXT
    ) STRICT;
  `);
  previous.prepare("INSERT INTO accounts VALUES (?, ?, '', '')").run("legacy-zhihu", "zhihu:legacy-zhihu");
  previous.prepare("INSERT INTO zhihu_identities VALUES (?, ?, ?)").run("hash-1", "legacy-zhihu", "知乎用户");
  previous.prepare("INSERT INTO zhihu_avatars VALUES (?, ?)").run("legacy-zhihu", "https://picx.zhimg.com/test.jpg");
  previous.prepare("INSERT INTO oauth_attempts VALUES (?, ?)").run("abc", 1);
  previous.prepare("INSERT INTO account_data VALUES (?, 1, NULL)").run("legacy-zhihu");
  previous.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run("a".repeat(64), "legacy-zhihu", Date.now() + 60_000);
  previous.exec(`
    CREATE TABLE demo_accounts (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
    ) STRICT;
  `);
  previous.prepare("INSERT INTO accounts VALUES (?, ?, '', '')").run("legacy-demo", "demo:legacy-demo");
  previous.prepare("INSERT INTO demo_accounts VALUES (?, ?)").run("legacy-demo", Date.now() + 60_000);
  previous.close();

  const basePath = "/orchestrate/account";
  const options = { filename, basePath, readBody };
  let service = await createLocalAccounts(options);
  const server = http.createServer((req, res) => {
    req.headers.host = new URL(origin).host;
    return service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const api = (path, init) =>
    fetch("http://127.0.0.1:" + server.address().port + path, {
      ...init,
      redirect: "manual",
    });
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const get = (cookie) => api(basePath + "/data", { headers: { Cookie: cookie } });
  const load = async (cookie) => (await get(cookie)).json();
  const login = (username, secret = password) =>
    api(basePath + "/login", {
      method: "POST",
      headers,
      body: JSON.stringify({ username, password: secret }),
    });

  try {
    const created = await api(basePath + "/register", {
      method: "POST",
      headers,
      body: JSON.stringify({ username: "person_one", password }),
    });
    assert.equal(created.status, 201);
    const desktopHeader = created.headers.getSetCookie().find((item) => item.startsWith("__Host-whichway_session="));
    assert.match(desktopHeader, /HttpOnly; SameSite=Lax; Path=\/;.+Secure$/);
    const desktop = desktopHeader.split(";")[0];
    const { account } = await load(desktop);
    assert.equal(account.username, "person_one");
    assert.equal(account.avatarUrl, undefined);
    assert.equal((await api(basePath + "/session")).status, 401);
    const gate = await api(basePath + "/session", { headers: { Cookie: desktop } });
    assert.equal(gate.status, 204);
    assert.equal(gate.headers.get("x-whichway-account"), account.id);
    const snapshot = {
      workspace: { version: 12, workspaces: [{ id: "sandbox", chat: [{ text: "synthetic" }] }] },
    };
    const save = await api(basePath + "/data", {
      method: "PUT",
      headers: { ...headers, Cookie: desktop, "X-Whichway-Account": account.id },
      body: JSON.stringify({ version: 0, snapshot }),
    });
    assert.equal(save.status, 200);
    const phoneResponse = await login("person_one");
    const phone = sessionCookie(phoneResponse, "__Host-whichway_session");
    assert.notEqual(desktop, phone);
    await service.close();
    const planted = new DatabaseSync(filename);
    planted.prepare("UPDATE account_data SET snapshot = ? WHERE account_id = ?").run(
      JSON.stringify({
        workspace: {
          version: 12,
          workspaces: [
            {
              id: "sandbox",
              expertConsultation: true,
              expertId: "旧记录",
              chat: [{ text: "synthetic", expertId: "职业规划师", consultations: [{ stance: "留下" }] }],
            },
          ],
        },
        expertTeam: ["职业规划师"],
      }),
      account.id,
    );
    planted.close();
    service = await createLocalAccounts(options);
    assert.deepEqual(await load(phone), { account, version: 1, snapshot });
    const separateResponse = await api(basePath + "/register", {
      method: "POST",
      headers,
      body: JSON.stringify({ username: "person_two", password }),
    });
    const separate = await load(sessionCookie(separateResponse, "__Host-whichway_session"));
    assert.notEqual(separate.account.id, account.id);
    assert.equal(separate.snapshot, null);
    const logout = await api(basePath + "/logout", {
      method: "POST",
      headers: { ...headers, Cookie: phone, "X-Whichway-Account": account.id },
      body: "{}",
    });
    assert.equal(logout.status, 200);
    assert.equal((await get(phone)).status, 401);
    assert.equal((await get(desktop)).status, 200);

    const plainResponse = await api(basePath + "/login", {
      method: "POST",
      headers: { Origin: "http://whichway.example.test", "Content-Type": "application/json" },
      body: JSON.stringify({ username: "person_one", password }),
    });
    const plain = sessionCookie(plainResponse, "whichway_session");
    assert.match(plain, /^whichway_session=[0-9a-f]{64}$/);
    const deadHost = "__Host-whichway_session=" + "ab".repeat(32);
    assert.equal((await get(`${deadHost}; ${plain}`)).status, 200);
    const hostAgain = sessionCookie(await login("person_one"), "__Host-whichway_session");
    const logoutBoth = await api(basePath + "/logout", {
      method: "POST",
      headers: { ...headers, Cookie: `${hostAgain}; ${plain}`, "X-Whichway-Account": account.id },
      body: "{}",
    });
    assert.equal(logoutBoth.status, 200);
    const cleared = logoutBoth.headers.getSetCookie();
    assert.ok(cleared.some((item) => item.startsWith("__Host-whichway_session=;") && /Max-Age=0/.test(item)));
    assert.ok(cleared.some((item) => item.startsWith("whichway_session=;") && /Max-Age=0/.test(item)));
    assert.equal((await get(hostAgain)).status, 401);
    assert.equal((await get(plain)).status, 401);
    assert.equal((await get(desktop)).status, 200);

    // 体验账号接口已下线：不再存在 demo 登录入口。
    assert.equal(
      (await api(basePath + "/demo", { method: "POST", headers, body: "{}" })).status,
      404,
    );
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
    const check = new DatabaseSync(filename);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM accounts WHERE username LIKE 'zhihu:%'").get().n, 0);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM accounts WHERE username LIKE 'demo:%'").get().n, 0);
    assert.deepEqual(
      check
        .prepare(
          `SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('zhihu_identities', 'zhihu_avatars', 'oauth_attempts', 'demo_accounts')`,
        )
        .all(),
      [],
    );
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM accounts WHERE username = 'person_one'").get().n, 1);
    check.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("legacy database migrates columns and backfills existing users with initial credits", async () => {
  const folder = await mkdtemp(join(tmpdir(), "whichway-account-test-"));
  const filename = join(folder, "accounts.sqlite");
  const previous = new DatabaseSync(filename);
  previous.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE account_data (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL, snapshot TEXT
    ) STRICT;
  `);
  const salt = randomBytes(16);
  previous
    .prepare("INSERT INTO accounts VALUES (?, ?, ?, ?)")
    .run("old-user", "old_user", salt.toString("hex"), scryptSync(password, salt, 32).toString("hex"));
  previous
    .prepare("INSERT INTO account_data VALUES (?, 3, ?)")
    .run("old-user", JSON.stringify({ workspace: { version: 12, workspaces: [] } }));
  previous.close();

  let origin;
  const service = await createLocalAccounts({ filename, readBody });
  const server = http.createServer((req, res) => {
    req.headers.host = "127.0.0.1:5180";
    return service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Origin: "http://127.0.0.1:5180", "Content-Type": "application/json" };

  try {
    const response = await fetch(`${origin}/orchestrate/account/login`, {
      method: "POST",
      headers,
      body: JSON.stringify({ username: "old_user", password }),
    });
    assert.equal(response.status, 200);
    const cookie = sessionCookie(response, "whichway_session");
    const data = await (
      await fetch(`${origin}/orchestrate/account/data`, { headers: { Cookie: cookie } })
    ).json();
    assert.equal(data.account.username, "old_user");
    assert.equal(data.account.role, "user");
    assert.equal(data.account.banned, false);
    assert.equal(data.account.credits, 2000 * 1_000_000);
    assert.equal(data.account.avatar, null);
    assert.equal(data.version, 3);
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
    const check = new DatabaseSync(filename);
    const row = check
      .prepare("SELECT role, credits, created_at, avatar FROM accounts WHERE username = 'old_user'")
      .get();
    assert.equal(row.role, "user");
    assert.equal(row.credits, 2000 * 1_000_000);
    assert.ok(row.created_at > 0);
    assert.equal(row.avatar, null);
    check.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("bootstrap admin joins the credit system with a one-time 4000 grant", async () => {
  const folder = await mkdtemp(join(tmpdir(), "whichway-admin-credit-"));
  const filename = join(folder, "accounts.sqlite");
  const make = () => createLocalAccounts({ filename, readBody, admin: { username: "admin", password } });

  // 引导创建的管理员一次性获赠 4000 积分，流水与注册赠送同类。
  const service = await make();
  const check = new DatabaseSync(filename);
  const admin = check.prepare("SELECT id, role, credits FROM accounts WHERE username = 'admin'").get();
  assert.equal(admin.role, "admin");
  assert.equal(admin.credits, 4000 * 1_000_000);
  assert.deepEqual(
    check
      .prepare("SELECT kind, delta_micro, note FROM credit_events WHERE account_id = ? ORDER BY id")
      .all(admin.id)
      .map(({ kind, delta_micro, note }) => ({ kind, delta_micro, note })),
    [{ kind: "register", delta_micro: 4000 * 1_000_000, note: "管理员初始积分" }],
  );
  check.close();

  // 管理员的模型调用同样扣费，允许余额扣成负数。
  await service.billing.runWithAccount({ id: admin.id, role: "admin" }, () =>
    service.billing.chargeCall("light", { input: 100, cached: 0, output: 10 }),
  );
  // 100×1 + 10×4 = 140 微积分。
  const spent = 4000 * 1_000_000 - 140;

  // 重启只同步角色和密码，不重复发放初始积分。
  await service.close();
  const again = await make();
  const recheck = new DatabaseSync(filename);
  assert.equal(recheck.prepare("SELECT credits FROM accounts WHERE username = 'admin'").get().credits, spent);
  assert.equal(
    recheck
      .prepare("SELECT COUNT(*) AS n FROM credit_events WHERE account_id = ? AND kind = 'register'")
      .get(admin.id).n,
    1,
  );
  recheck.close();
  again.close();
  await rm(folder, { recursive: true, force: true });
});

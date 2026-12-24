import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createAudit } from "./audit.js";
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
  return response.headers.getSetCookie().find((item) => item.startsWith(name + "="))?.split(";")[0];
}

test("audit logs cover auth and admin actions with the client ip", async () => {
  let origin;
  const service = await createLocalAccounts({
    filename: ":memory:",
    readBody,
    admin: { username: "admin", password },
  });
  // 与 server.js 相同的请求包装：审计与管理操作依赖当前账号上下文。
  const server = http.createServer(async (req, res) => {
    req.headers.host = "127.0.0.1:5180";
    const pathname = new URL(req.url, origin).pathname;
    const account = await service.session(req);
    await service.billing.runWithAccount(account, () => service.handle(req, res, pathname, account));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Origin: origin, "Content-Type": "application/json", "User-Agent": "whichway-audit-test" };
  const call = (path, { method = "GET", body, cookie, ip, account } = {}) =>
    fetch(`${origin}${path}`, {
      method,
      headers: {
        ...headers,
        ...(cookie && { Cookie: cookie }),
        ...(ip && { "X-Forwarded-For": ip }),
        ...(account && { "X-WhichWay-Account": account }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "manual",
    });
  let adminCookie;

  try {
    adminCookie = sessionCookie(
      await call("/orchestrate/account/login", { method: "POST", body: { username: "admin", password } }),
      "whichway_session",
    );
    const register = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "person_one", password },
    });
    assert.equal(register.status, 201);
    const personCookie = sessionCookie(register, "whichway_session");
    const personId = (await (await call("/orchestrate/account/data", { cookie: personCookie })).json()).account.id;

    // 代理头带 IP 的登录、失败登录和登出。
    assert.equal(
      (
        await call("/orchestrate/account/login", {
          method: "POST",
          body: { username: "person_one", password },
          ip: "203.0.113.7, 10.0.0.1",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/orchestrate/account/login", {
          method: "POST",
          body: { username: "ghost", password: "wrong-password" },
          ip: "198.51.100.9",
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call("/orchestrate/account/logout", {
          method: "POST",
          body: {},
          cookie: personCookie,
          account: personId,
        })
      ).status,
      200,
    );

    // 管理操作：封禁、解封、调积分、改设置。
    await call(`/orchestrate/admin/users/${personId}/ban`, { method: "POST", cookie: adminCookie, body: {} });
    await call(`/orchestrate/admin/users/${personId}/unban`, { method: "POST", cookie: adminCookie, body: {} });
    await call(`/orchestrate/admin/users/${personId}/credits`, {
      method: "POST",
      cookie: adminCookie,
      body: { deltaCredits: 1, note: "审计测试" },
    });
    await call("/orchestrate/admin/settings", { method: "POST", cookie: adminCookie, body: { logRetentionDays: 90 } });
    assert.equal(
      (await call("/orchestrate/admin/settings", { method: "POST", cookie: adminCookie, body: { logRetentionDays: -5 } }))
        .status,
      400,
    );
    const settings = await (await call("/orchestrate/admin/settings", { cookie: adminCookie })).json();
    assert.equal(settings.settings.logRetentionDays, 90);

    const adminLogs = async (query) =>
      (await call(`/orchestrate/admin/logs${query}`, { cookie: adminCookie })).json();

    // 九条日志按时间倒序：最新的一条是保存设置。
    const all = await adminLogs("");
    assert.equal(all.logs.length, 9);
    assert.equal(all.total, 9);
    assert.equal(all.remaining, 0);
    assert.deepEqual(
      all.logs.slice(0, 4).map(({ kind, action }) => ({ kind, action })),
      [
        { kind: "admin", action: "settings" },
        { kind: "admin", action: "credits" },
        { kind: "admin", action: "unban" },
        { kind: "admin", action: "ban" },
      ],
    );
    const byAction = new Map(all.logs.map((row) => [row.action, row]));
    const registerRow = byAction.get("register");
    assert.equal(registerRow.username, "person_one");
    assert.equal(registerRow.user_agent, undefined);
    const loginRow = all.logs.find((row) => row.action === "login" && row.username === "person_one");
    assert.equal(loginRow.ip, "203.0.113.7");
    const adminLoginRow = all.logs.find((row) => row.action === "login" && row.username === "admin");
    assert.equal(adminLoginRow.ip, "127.0.0.1");
    const failedRow = byAction.get("login-failed");
    assert.equal(failedRow.ip, "198.51.100.9");
    assert.equal(failedRow.status, "failed");
    assert.equal(failedRow.reason, "账号或密码不正确");
    assert.equal(byAction.get("logout").username, "person_one");
    assert.equal(byAction.get("ban").username, "admin");
    assert.equal(byAction.get("ban").status, "ok");
    assert.ok(all.logs.every(row => !("detail" in row)));

    // kind 过滤与用户名搜索、分页。
    const authOnly = await adminLogs("?kind=auth");
    assert.equal(authOnly.logs.length, 5);
    assert.equal(authOnly.total, 5);
    assert.ok(authOnly.logs.every((row) => row.kind === "auth"));
    assert.equal((await adminLogs("?kind=use")).logs.length, 0);
    const personRows = await adminLogs("?query=person_one");
    assert.deepEqual(
      personRows.logs.map(({ action }) => action),
      ["logout", "login", "register"],
    );
    const paged = await adminLogs("?kind=auth&limit=2");
    assert.equal(paged.logs.length, 2);
    assert.equal(paged.total, 5);
    assert.equal(paged.remaining, 3);
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
  }
});

test("prune deletes only rows beyond the retention window", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE accounts (id TEXT PRIMARY KEY, username TEXT)");
  const audit = await createAudit(db);
  const insert = db.prepare("INSERT INTO audit_logs (kind, action, created_at) VALUES ('use', 'chat', ?)");
  insert.run(Date.now() - 3 * 86_400_000);
  insert.run(Date.now());
  // 0 表示永久保留。
  assert.equal(await audit.prune(0), 0);
  assert.equal((await audit.list({})).logs.length, 2);
  assert.equal(await audit.prune(2), 1);
  assert.equal((await audit.list({})).logs.length, 1);
  db.close();
});

test("AI audit summaries distinguish legacy, successful and failed calls", async () => {
  const { auditSummary } = await import("./audit.js");
  const row = { kind: "use", action: "chat" };
  assert.equal(auditSummary(row).status, undefined);
  const ok = auditSummary({ ...row, detail: JSON.stringify({ status: "ok", durationMs: 0, requestId: "hidden" }) });
  assert.equal(ok.durationMs, 0);
  assert.equal(ok.requestId, undefined);
  const failed = auditSummary({ ...row, detail: JSON.stringify({ status: "failed", reason: "超时", requestId: "test" }) });
  assert.equal(failed.requestId, "test");
  assert.equal(failed.reason, "超时");
});

import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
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
  return response.headers.getSetCookie().find((item) => item.startsWith(name + "="))?.split(";")[0];
}

test("admin api manages users, credits and system settings", async () => {
  let origin;
  const service = await createLocalAccounts({
    filename: ":memory:",
    readBody,
    admin: { username: "admin", password },
  });
  const server = http.createServer((req, res) => {
    req.headers.host = "127.0.0.1:5180";
    return service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const call = (path, { method = "GET", body, cookie } = {}) =>
    fetch(`${origin}${path}`, {
      method,
      headers: { ...headers, ...(cookie && { Cookie: cookie }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "manual",
    });

  try {
    // .env 提供的管理员账号可以直接登录并访问后台。
    const adminLogin = await call("/orchestrate/account/login", {
      method: "POST",
      body: { username: "admin", password },
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = sessionCookie(adminLogin, "whichway_session");

    // 新注册用户获得初始积分。
    const register = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "person_one", password },
    });
    assert.equal(register.status, 201);
    const personCookie = sessionCookie(register, "whichway_session");
    const personData = await (await call("/orchestrate/account/data", { cookie: personCookie })).json();
    const personId = personData.account.id;
    assert.equal(personData.account.credits, 2000 * 1_000_000);

    const summary = await (await call("/orchestrate/account/summary", { cookie: personCookie })).json();
    assert.deepEqual(summary.account, personData.account);

    // 普通用户进不了管理接口。
    assert.equal((await call("/orchestrate/admin/overview", { cookie: personCookie })).status, 403);
    assert.equal((await call("/orchestrate/admin/users")).status, 401);

    // 概览与用户列表。
    const overview = await (await call("/orchestrate/admin/overview", { cookie: adminCookie })).json();
    assert.equal(overview.users, 2);
    assert.equal(overview.settings.initialCredits, 2000);
    assert.equal(overview.settings.signupAllowed, true);
    const found = (await (await call("/orchestrate/admin/users?query=person", { cookie: adminCookie })).json()).users;
    assert.deepEqual(found.map(({ username, protected: isProtected }) => ({ username, isProtected })), [
      { username: "person_one", isProtected: false },
    ]);
    const everyone = (await (await call("/orchestrate/admin/users", { cookie: adminCookie })).json()).users;
    assert.equal(everyone.length, 2);
    assert.ok(everyone.some(({ username, protected: isProtected }) => username === "admin" && isProtected));

    // 调整积分并留下流水。
    const adjust = await call(`/orchestrate/admin/users/${personId}/credits`, {
      method: "POST",
      cookie: adminCookie,
      body: { deltaCredits: -1999.5, note: "测试扣减" },
    });
    assert.equal(adjust.status, 200);
    assert.equal((await adjust.json()).balance, 0.5 * 1_000_000);
    const afterAdjust = await (await call("/orchestrate/account/data", { cookie: personCookie })).json();
    assert.equal(afterAdjust.account.credits, 0.5 * 1_000_000);
    const events = (
      await (await call(`/orchestrate/admin/users/${personId}/events`, { cookie: adminCookie })).json()
    ).events;
    assert.deepEqual(
      events.map(({ kind, delta_micro }) => ({ kind, delta_micro })),
      [
        { kind: "admin-adjust", delta_micro: -Math.round(1999.5 * 1_000_000) },
        { kind: "register", delta_micro: 2000 * 1_000_000 },
      ],
    );

    // 内置管理员不能被封禁或降级。
    assert.equal((await call("/orchestrate/admin/users/unknown/events", { cookie: adminCookie })).status, 404);
    const adminId = everyone.find(({ username }) => username === "admin").id;
    assert.equal(
      (await call(`/orchestrate/admin/users/${adminId}/ban`, { method: "POST", cookie: adminCookie, body: {} }))
        .status,
      403,
    );
    assert.equal(
      (await call(`/orchestrate/admin/users/${adminId}/role`, {
        method: "POST",
        cookie: adminCookie,
        body: { role: "user" },
      })).status,
      403,
    );

    // 封禁立即生效：旧会话失效，登录被拒；解封后可重新登录。
    const ban = await call(`/orchestrate/admin/users/${personId}/ban`, {
      method: "POST",
      cookie: adminCookie,
      body: {},
    });
    assert.equal(ban.status, 200);
    assert.equal((await call("/orchestrate/account/data", { cookie: personCookie })).status, 401);
    const bannedLogin = await call("/orchestrate/account/login", {
      method: "POST",
      body: { username: "person_one", password },
    });
    assert.equal(bannedLogin.status, 403);
    assert.equal((await bannedLogin.json()).error, "账号已被封禁，如有疑问请联系管理员。");
    assert.equal(
      (await call(`/orchestrate/admin/users/${personId}/unban`, { method: "POST", cookie: adminCookie, body: {} }))
        .status,
      200,
    );
    const relogin = await call("/orchestrate/account/login", {
      method: "POST",
      body: { username: "person_one", password },
    });
    assert.equal(relogin.status, 200);
    const freshCookie = sessionCookie(relogin, "whichway_session");

    // 系统设置：注册开关关闭后注册被拒，恢复后可以注册。
    const close = await call("/orchestrate/admin/settings", {
      method: "POST",
      cookie: adminCookie,
      body: { signupAllowed: false },
    });
    assert.equal(close.status, 200);
    assert.equal((await close.json()).settings.signupAllowed, false);
    const rejected = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "person_two", password },
    });
    assert.equal(rejected.status, 403);
    assert.equal((await rejected.json()).error, "暂时未开放注册。");

    // 改价立即生效：管理员改完价格，下一次扣费按新价计算。
    const prices = {
      light: { input: 10, cached: 2, output: 40 },
      standard: { input: 4, cached: 0.8, output: 16 },
      strong: { input: 20, cached: 4, output: 80 },
    };
    const update = await call("/orchestrate/admin/settings", {
      method: "POST",
      cookie: adminCookie,
      body: { signupAllowed: true, prices },
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).settings.prices.light.input, 10);
    assert.equal(
      (
        await call("/orchestrate/admin/settings", {
          method: "POST",
          cookie: adminCookie,
          body: { prices: { light: { input: -1 } } },
        })
      ).status,
      400,
    );
    await service.billing.runWithAccount({ id: personId, role: "user" }, () =>
      service.billing.chargeCall("light", { input: 100, cached: 0, output: 10 }),
    );
    const charged = await (await call("/orchestrate/account/data", { cookie: freshCookie })).json();
    // (100−0)×10 + 10×40 = 1400 微积分。
    assert.equal(charged.account.credits, 0.5 * 1_000_000 - 1400);

    // 角色切换后新管理员立即获得后台权限。
    assert.equal(
      (
        await call(`/orchestrate/admin/users/${personId}/role`, {
          method: "POST",
          cookie: adminCookie,
          body: { role: "admin" },
        })
      ).status,
      200,
    );
    assert.equal((await call("/orchestrate/admin/overview", { cookie: freshCookie })).status, 200);
    assert.equal(
      (
        await call(`/orchestrate/admin/users/${personId}/role`, {
          method: "POST",
          cookie: adminCookie,
          body: { role: "user" },
        })
      ).status,
      200,
    );
    assert.equal((await call("/orchestrate/admin/unknown", { cookie: adminCookie })).status, 404);
  } finally {
    server.close();
    await once(server, "close");
    service.close();
  }
});

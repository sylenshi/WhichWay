import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import yauzl from "yauzl";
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
    const decisions = "/orchestrate/admin/decisions";
    assert.equal((await call(decisions, { cookie: personCookie })).status, 403);
    assert.equal((await call(decisions)).status, 401);
    assert.equal((await call("/orchestrate/admin/traces", { cookie: adminCookie })).status, 404);
    const snapshot = { workspace: { version: 12, memoryProfile: { secret: true }, workspaces: [
      { id: "a", title: "去杭州", formed: true, chat: [{ text: "问题", attachment: { name: "材料", text: "secret" } }], memorySettings: { secret: true } },
      { id: "ws-live", title: "新决策", chat: [] }, { id: "b", title: "其他", archived: true }, { id: "c", showcase: "decision" },
    ] } };
    const saved = await fetch(origin + "/orchestrate/account/data", {
      method: "PUT", headers: { ...headers, Cookie: personCookie, "X-Whichway-Account": personId },
      body: JSON.stringify({ version: 0, snapshot }),
    });
    assert.equal(saved.status, 200);
    assert.equal((await (await call(decisions, { cookie: adminCookie })).json()).total, 2);
    const list = await (await call(decisions + "?query=杭州&status=进行中", { cookie: adminCookie })).json();
    assert.equal(list.total, 1);
    assert.equal(list.decisions[0].chat, undefined);
    const archived = await (await call(decisions + "?query=PERSON&status=已归档", { cookie: adminCookie })).json();
    assert.deepEqual(archived.decisions.map(w => w.id), ["b"]);
    const detailPath = decisions + "?accountId=" + personId + "&id=";
    assert.equal((await call(detailPath + "a", { cookie: personCookie })).status, 403);
    assert.equal((await call(detailPath + "c", { cookie: adminCookie })).status, 404);
    const detail = await (await call(detailPath + "a", { cookie: adminCookie })).json();
    assert.equal(detail.workspace.chat[0].text, "问题");
    assert.ok(!JSON.stringify(detail).includes("secret"));
    const audit = await (await call("/orchestrate/admin/logs?kind=admin", { cookie: adminCookie })).json();
    assert.equal(audit.logs[0].action, "decision-view");
    assert.equal(audit.logs[0].username, "admin");

    const save = (version, workspaces) => fetch(origin + "/orchestrate/account/data", {
      method: "PUT", headers: { ...headers, Cookie: personCookie, "X-Whichway-Account": personId },
      body: JSON.stringify({ version, snapshot: { workspace: { version: 12, workspaces } } }),
    });
    const deletedList = async () => (await call(decisions + "?status=用户已删除", { cookie: adminCookie })).json();
    assert.equal((await save(0, [])).status, 409);
    assert.equal((await deletedList()).total, 0);
    const archivedDecision = { ...snapshot.workspace.workspaces[0], archived: true };
    assert.equal((await save(1, [archivedDecision, { id: "b", title: "其他", archived: true }])).status, 200);
    assert.equal((await deletedList()).total, 0);
    assert.equal((await save(2, [])).status, 200);
    const afterDelete = await (await call("/orchestrate/account/data", { cookie: personCookie })).json();
    assert.deepEqual(afterDelete.snapshot.workspace.workspaces, []);
    const deleted = await deletedList();
    assert.equal(deleted.total, 2);
    const retained = deleted.decisions.find(row => row.id === "a");
    assert.equal(retained.title, "去杭州");
    assert.equal(retained.chat, undefined);
    const retainedPath = detailPath + "a&retainedId=" + retained.retainedId;
    assert.equal((await call(retainedPath, { cookie: personCookie })).status, 403);
    assert.equal((await call(detailPath + "b&retainedId=" + retained.retainedId, { cookie: adminCookie })).status, 404);
    const retainedDetail = await (await call(retainedPath, { cookie: adminCookie })).json();
    assert.deepEqual(retainedDetail.workspace.chat, detail.workspace.chat);
    assert.ok(!JSON.stringify(retainedDetail).includes("secret"));
    assert.equal((await save(3, [{ id: "a", title: "另一条决策" }])).status, 200);
    assert.equal((await (await call(retainedPath, { cookie: adminCookie })).json()).workspace.title, "去杭州");
    assert.equal((await (await call(detailPath + "a", { cookie: adminCookie })).json()).workspace.title, "另一条决策");

    const feedback = "/orchestrate/admin/feedback";
    const submit = (body, accountId = personId) => fetch(origin + "/orchestrate/account/feedback", {
      method: "POST", headers: { ...headers, Cookie: personCookie, "X-Whichway-Account": accountId },
      body: JSON.stringify(body),
    });
    assert.equal((await call(feedback)).status, 401);
    assert.equal((await call(feedback, { cookie: personCookie })).status, 403);
    assert.equal((await submit({ message: "跨账号" }, "other")).status, 409);
    for (const body of [{ message: "  " }, { message: 1 }, { message: "字".repeat(10001) },
      { message: "建议", diagnostics: {} }, { message: "建议", images: [] }]) {
      assert.equal((await submit(body)).status, 400);
    }
    assert.equal((await submit({ message: "  建议\n保留换行  " })).status, 201);
    const reports = await (await call(feedback + "?query=建议", { cookie: adminCookie })).json();
    assert.equal(reports.total, 1);
    assert.equal(reports.feedback[0].username, personData.account.username);
    assert.equal(reports.feedback[0].message, "建议\n保留换行");
    assert.ok(reports.feedback[0].createdAt > 0);
    for (let i = 0; i < 20; i++) assert.equal((await submit({ message: String(i) })).status, 201);
    const page2 = await (await call(feedback + "?query=PERSON&page=2", { cookie: adminCookie })).json();
    assert.equal(page2.total, 21);
    assert.deepEqual(page2.feedback, reports.feedback);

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
    // 任一字段校验失败时，整次设置都不应部分生效。
    assert.equal(
      (
        await call("/orchestrate/admin/settings", {
          method: "POST",
          cookie: adminCookie,
          body: {
            prices: { ...prices, light: { ...prices.light, input: 99 } },
            logRetentionDays: -1,
          },
        })
      ).status,
      400,
    );
    const unchangedSettings = await (await call("/orchestrate/admin/settings", { cookie: adminCookie })).json();
    assert.equal(unchangedSettings.settings.prices.light.input, 10);
    assert.equal(unchangedSettings.settings.logRetentionDays, 180);
    await service.billing.runWithAccount({ id: personId, role: "user" }, () =>
      service.billing.chargeCall("light", { input: 100, cached: 0, output: 10 }),
    );
    const charged = await (await call("/orchestrate/account/data", { cookie: freshCookie })).json();
    // (100−0)×10 + 10×40 = 1400 微积分。
    assert.equal(charged.account.credits, 0.5 * 1_000_000 - 1400);

    // token 用量聚合、存储统计和今日调用次数。
    const usage = await (
      await call("/orchestrate/admin/usage?days=7&tz=28800000", { cookie: adminCookie })
    ).json();
    assert.equal(usage.tzOffsetMs, 28800000);
    assert.equal(usage.days.length, 1);
    assert.equal(usage.days[0].calls, 1);
    assert.equal(usage.days[0].cost, 1400);
    assert.equal(usage.models.length, 1);
    assert.equal(usage.models[0].calls, 1);
    const storage = await (await call("/orchestrate/admin/storage", { cookie: adminCookie })).json();
    assert.equal(storage.approximate, false);
    assert.ok(storage.tables.some(({ name }) => name === "credit_events"));
    assert.ok(storage.tables.every(({ rows, bytes }) => rows >= 0 && bytes >= 0));
    const overviewAfterCharge = await (await call("/orchestrate/admin/overview", { cookie: adminCookie })).json();
    assert.equal(overviewAfterCharge.todayCalls, 1);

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
    await service.close();
  }
});

test("usage reset exports a full ledger zip and clears only model usage rows", async () => {
  let origin;
  const dir = mkdtempSync(path.join(tmpdir(), "whichway-storage-"));
  const service = await createLocalAccounts({
    filename: path.join(dir, "accounts.sqlite"),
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
    const adminCookie = sessionCookie(
      await call("/orchestrate/account/login", { method: "POST", body: { username: "admin", password } }),
      "whichway_session",
    );
    const register = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "person_one", password },
    });
    const personCookie = sessionCookie(register, "whichway_session");
    const personId = (await (await call("/orchestrate/account/data", { cookie: personCookie })).json()).account.id;

    await service.billing.runWithAccount({ id: personId, role: "user" }, () =>
      service.billing.chargeCall("light", { input: 100, cached: 0, output: 10 }),
    );
    await service.billing.runWithAccount({ id: personId, role: "user" }, () =>
      service.billing.chargeCall("light", { input: 50, output: 5 }),
    );
    await call(`/orchestrate/admin/users/${personId}/credits`, {
      method: "POST",
      cookie: adminCookie,
      body: { deltaCredits: 1, note: "清空前的调整" },
    });

    // 文件库能读到真实占用量；聚合端点按模型拆分。
    const storage = await (await call("/orchestrate/admin/storage", { cookie: adminCookie })).json();
    assert.equal(storage.approximate, false);
    assert.ok(storage.totalBytes > 0);
    const usage = await (await call("/orchestrate/admin/usage?days=7&tz=0", { cookie: adminCookie })).json();
    assert.equal(usage.days[0].calls, 2);
    assert.equal(usage.models[0].model, "light模型");
    assert.equal(usage.models[0].calls, 2);
    const overview = await (await call("/orchestrate/admin/overview", { cookie: adminCookie })).json();
    assert.equal(overview.todayCalls, 2);
    const balanceBeforeReset = overview.credits;

    // 导出并清空：响应是 zip 留底，内容包含全部流水（含即将被清掉的用量行）。
    const reset = await call("/orchestrate/admin/usage/reset", { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(reset.status, 200);
    assert.equal(reset.headers.get("content-type"), "application/zip");
    const zip = Buffer.from(await reset.arrayBuffer());
    assert.deepEqual([...zip.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    const archive = await yauzl.fromBufferPromise(zip, { autoClose: false });
    const files = {};
    for await (const entry of archive.eachEntry()) {
      const stream = await archive.openReadStreamPromise(entry);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      files[entry.fileName] = Buffer.concat(chunks);
    }
    archive.close();
    const csv = files["积分流水.csv"].subarray(3).toString("utf8");
    assert.ok(csv.includes("kind"));
    assert.ok(csv.includes("usage"));
    assert.ok(csv.includes("register"));
    assert.ok(csv.includes("admin-adjust"));
    assert.ok(csv.includes("created_at_iso"));
    const snapshot = JSON.parse(files["积分流水.json"].toString("utf8"));
    // 全部流水：管理员引导赠送 + 用户注册 + 两次模型消耗 + 一次管理员调整。
    assert.equal(snapshot.events.length, 5);

    // 清空后：只有模型消耗流水消失，注册与管理员调整保留。
    const events = (
      await (await call(`/orchestrate/admin/users/${personId}/events`, { cookie: adminCookie })).json()
    ).events;
    assert.deepEqual(
      events.map(({ kind }) => kind),
      ["admin-adjust", "register"],
    );
    const after = await (await call("/orchestrate/admin/overview", { cookie: adminCookie })).json();
    assert.equal(after.todayCalls, 0);
    assert.equal(after.todayCost, 0);
    assert.equal(after.credits, balanceBeforeReset);
    const clearedUsage = await (await call("/orchestrate/admin/usage?days=7&tz=0", { cookie: adminCookie })).json();
    assert.equal(clearedUsage.days.length, 0);
    assert.equal(clearedUsage.models.length, 0);
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

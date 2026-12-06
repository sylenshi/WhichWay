import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createLocalAccounts } from "./local-accounts.js";

test("Zhihu authorization binds a one-time callback to the browser and isolates account data", async () => {
  let origin;
  let upstreamCalls = 0;
  const zhihu = { appId: "test-app", appKey: "test-key", redirectUri: "http://127.0.0.1/callback" };
  const service = createLocalAccounts({
    filename: ":memory:",
    origin: "http://127.0.0.1:5180",
    zhihu,
    async readBody(req) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      return Buffer.concat(chunks);
    },
    async request(url, options) {
      upstreamCalls += 1;
      if (url.endsWith("/access_token")) return Response.json({ access_token: options.body.get("code") });
      return Response.json({ code: 20000, data: { hash_id: options.headers.Authorization, fullname: "知乎测试用户" } });
    },
  });
  const server = http.createServer((req, res) => service.handle(req, res, new URL(req.url, origin).pathname));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const api = (path, init) => fetch(`${origin}/orchestrate/local/${path}`, { ...init, redirect: "manual" });

  async function authorize(code) {
    const start = await api("zhihu/start");
    assert.equal(start.status, 303);
    const challenge = start.headers.getSetCookie()[0].split(";")[0];
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const callback = `zhihu/callback?authorization_code=${code}&state=${state}`;
    const denied = await api(callback);
    assert.equal(denied.headers.get("location"), "/?login=state");
    const accepted = await api(callback, { headers: { Cookie: challenge } });
    assert.equal(accepted.headers.get("location"), "/");
    const session = accepted.headers.getSetCookie().find((item) => item.startsWith("whichway_dev_session="));
    assert.match(session, /HttpOnly/);
    const replay = await api(callback, { headers: { Cookie: challenge } });
    assert.equal(replay.headers.get("location"), "/?login=state");
    return session.split(";")[0];
  }

  try {
    const a = await authorize("user-a");
    const b = await authorize("user-b");
    assert.equal(upstreamCalls, 4);
    const load = async (cookie) => (await api("data", { headers: { Cookie: cookie } })).json();
    const accountA = (await load(a)).account;
    const accountB = (await load(b)).account;
    assert.notEqual(accountA.id, accountB.id);
    const input = { version: 0, snapshot: { workspace: { version: 12, workspaces: [] }, expertTeam: [] } };
    const put = (cookie, accountId) => api("data", {
      method: "PUT", body: JSON.stringify(input),
      headers: { Cookie: cookie, "X-Whichway-Account": accountId, Origin: "http://127.0.0.1:5180", "Content-Type": "application/json" },
    });
    assert.equal((await put(a, accountA.id)).status, 200);
    assert.equal((await put(a, accountA.id)).status, 409);
    assert.equal((await put(b, accountA.id)).status, 409);
    assert.equal((await load(b)).snapshot, null);
    assert.deepEqual((await load(await authorize("user-a"))).snapshot, input.snapshot);
    assert.equal((await api("data")).status, 401);
    assert.equal((await api("signup", { method: "POST" })).status, 404);
  } finally {
    server.close();
    await once(server, "close");
    service.close();
  }
});

test("cloud account snapshots survive service restarts and reappear on a second device", async () => {
  const folder = await mkdtemp(join(tmpdir(), "whichway-account-test-"));
  const origin = "https://whichway.example.test";
  const filename = join(folder, "accounts.sqlite");
  const previous = new DatabaseSync(filename);
  previous.exec(`
    CREATE TABLE zhihu_identities (
      subject TEXT PRIMARY KEY, account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), display_name TEXT NOT NULL
    ) STRICT;
  `);
  previous.close();
  const basePath = "/orchestrate/account";
  const callbackPath = "/auth/callback";
  let profileRequests = 0;
  const options = {
    filename,
    origin, basePath, callbackPath, loginPath: "/login", homePath: "/home", cloud: true,
    zhihu: { appId: "app-qa", appKey: "key-qa", redirectUri: origin + callbackPath },
    async readBody(req) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      return Buffer.concat(chunks);
    },
    async request(url, requestOptions) {
      if (url.endsWith("/access_token")) return Response.json({ Data: { access_token: requestOptions.body.get("code") } });
      profileRequests += 1;
      const id = requestOptions.headers.Authorization;
      const avatar = id.endsWith("person-one") ? "https://picx.zhimg.com/test.jpg" : "https://example.org/not-zhihu.jpg";
      return Response.json({ Data: { hash_id: id, fullname: "测试用户", avatar_path: avatar } });
    },
  };
  let service = createLocalAccounts(options);
  const server = http.createServer((req, res) => {
    // Emulate the production reverse proxy's forwarded Host on this loopback test server.
    req.headers.host = new URL(origin).host;
    return service.handle(req, res, new URL(req.url, origin).pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const api = (path, init) => fetch("http://127.0.0.1:" + server.address().port + path, {
    ...init, redirect: "manual",
  });
  const get = (cookie) => api(basePath + "/data", { headers: { Cookie: cookie } });
  const load = async (cookie) => (await get(cookie)).json();

  async function authorize(subject, checkState = false) {
    const start = await api(basePath + "/zhihu/start");
    const challenge = start.headers.getSetCookie()[0];
    assert.match(challenge, /^__Secure-whichway_state=/);
    assert.match(challenge, /HttpOnly; SameSite=Lax; Path=\/auth\/callback;.+Secure$/);
    const cookie = challenge.split(";")[0];
    const url = new URL(start.headers.get("location"));
    assert.equal(url.searchParams.get("redirect_uri"), origin + callbackPath);
    const callback = callbackPath + "?authorization_code=" + subject;
    if (checkState) {
      const result = await api(callback, { headers: { Cookie: cookie } });
      assert.equal(result.headers.get("location"), "/login?login=state");
      assert.equal(profileRequests, 0);
    }
    const result = await api(callback + "&state=" + url.searchParams.get("state"), { headers: { Cookie: cookie } });
    assert.equal(result.headers.get("location"), "/home");
    const session = result.headers.getSetCookie().find((item) => item.startsWith("__Host-whichway_session="));
    assert.match(session, /HttpOnly; SameSite=Lax; Path=\/;.+Secure$/);
    return session.split(";")[0];
  }

  try {
    const desktop = await authorize("person-one", true);
    const { account } = await load(desktop);
    assert.equal(account.avatarUrl, "https://picx.zhimg.com/test.jpg");
    assert.equal((await api(basePath + "/session")).status, 401);
    const gate = await api(basePath + "/session", { headers: { Cookie: desktop } });
    assert.equal(gate.status, 204);
    assert.equal(gate.headers.get("x-whichway-account"), account.id);
    const snapshot = { workspace: { version: 12, workspaces: [{ id: "sandbox", chat: [{ text: "synthetic" }] }] }, expertTeam: [] };
    const save = await api(basePath + "/data", {
      method: "PUT",
      headers: { Cookie: desktop, Origin: origin, "Content-Type": "application/json", "X-Whichway-Account": account.id },
      body: JSON.stringify({ version: 0, snapshot }),
    });
    assert.equal(save.status, 200);
    const phone = await authorize("person-one");
    assert.notEqual(desktop, phone);
    service.close();
    service = createLocalAccounts(options);
    assert.deepEqual(await load(phone), { account, version: 1, snapshot });
    const separate = await load(await authorize("person-two"));
    assert.notEqual(separate.account.id, account.id);
    assert.equal(separate.snapshot, null);
    assert.equal(separate.account.avatarUrl, null);
    const logout = await api(basePath + "/logout", {
      method: "POST",
      headers: { Cookie: phone, Origin: origin, "Content-Type": "application/json", "X-Whichway-Account": account.id },
      body: "{}",
    });
    assert.equal(logout.status, 200);
    assert.equal((await get(phone)).status, 401);
    assert.equal((await get(desktop)).status, 200);

    const demoRequest = (requestOrigin, cookie) => api(basePath + "/demo", {
      method: "POST", headers: { Origin: requestOrigin, "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) }, body: "{}",
    });
    const demoCookie = (response) => response.headers.getSetCookie()[0].split(";")[0];
    assert.equal((await demoRequest("https://unrelated.example.test")).status, 403);
    assert.equal((await demoRequest(origin, desktop)).status, 200);
    const firstDemo = await demoRequest(origin);
    assert.equal(firstDemo.status, 201);
    const firstDemoCookie = demoCookie(firstDemo);
    const demo = await load(firstDemoCookie);
    assert.equal(demo.account.username, "体验账号");
    assert.notEqual(demo.account.id, account.id);
    assert.equal(demo.snapshot.workspace.memoryProfile.entries.length, 4);
    const saveDemo = await api(basePath + "/data", {
      method: "PUT",
      headers: { Cookie: firstDemoCookie, Origin: origin, "Content-Type": "application/json", "X-Whichway-Account": demo.account.id },
      body: JSON.stringify({ version: demo.version, snapshot }),
    });
    assert.equal(saveDemo.status, 200);
    const secondDemo = await demoRequest(origin);
    assert.equal(secondDemo.status, 201);
    const second = await load(demoCookie(secondDemo));
    assert.notEqual(second.account.id, demo.account.id);
    assert.deepEqual(second.snapshot, demo.snapshot);
    assert.deepEqual((await load(firstDemoCookie)).snapshot, snapshot);
  } finally {
    server.close();
    await once(server, "close");
    service.close();
    await rm(folder, { recursive: true, force: true });
  }
});

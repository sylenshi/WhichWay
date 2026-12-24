import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { openDatabase, resolveDbConfig } from "./index.js";
import { createLocalAccounts } from "../accounts/local-accounts.js";

async function unusedLocalPort() {
  const srv = net.createServer();
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  const { port } = srv.address();
  srv.close();
  await once(srv, "close");
  return port;
}

test("resolveDbConfig applies defaults and validates driver and port", () => {
  const defaults = resolveDbConfig({}, "/tmp/project");
  assert.equal(defaults.driver, "auto");
  assert.equal(defaults.filename, "/tmp/project/server/local-data/accounts.sqlite");
  assert.equal(defaults.mysql.host, "127.0.0.1");
  assert.equal(defaults.mysql.port, 3306);
  assert.equal(defaults.mysql.database, "whichway");
  assert.equal(defaults.mysql.configured, false);

  const custom = resolveDbConfig(
    {
      WHICHWAY_DB_DRIVER: "MYSQL",
      WHICHWAY_ACCOUNT_DB: ":memory:",
      WHICHWAY_MYSQL_HOST: "127.0.0.1",
      WHICHWAY_MYSQL_PORT: "3307",
      WHICHWAY_MYSQL_DATABASE: "ww_prod",
      WHICHWAY_MYSQL_USER: "whichway",
      WHICHWAY_MYSQL_PASSWORD: "secret",
    },
    "/tmp/project",
  );
  assert.equal(custom.driver, "mysql");
  assert.equal(custom.filename, ":memory:");
  assert.equal(custom.mysql.port, 3307);
  assert.equal(custom.mysql.database, "ww_prod");
  assert.equal(custom.mysql.configured, true);

  assert.throws(() => resolveDbConfig({ WHICHWAY_DB_DRIVER: "postgres" }), /Invalid WHICHWAY_DB_DRIVER/);
  assert.throws(() => resolveDbConfig({ WHICHWAY_MYSQL_PORT: "99999" }), /Invalid WHICHWAY_MYSQL_PORT/);
});

test("openDatabase supports sqlite, auto fallback without config, auto fallback on unreachable MySQL, and strict mysql fail-fast", async () => {
  const logs = [];
  const logger = {
    info: (msg) => logs.push({ level: "info", msg }),
    warn: (msg) => logs.push({ level: "warn", msg }),
  };

  // 1. Explicit sqlite
  const db1 = await openDatabase({ driver: "sqlite", filename: ":memory:", logger });
  assert.equal(db1.dialect, "sqlite");
  await db1.close();

  // 2. auto without MySQL user -> SQLite
  const db2 = await openDatabase({
    driver: "auto",
    filename: ":memory:",
    mysql: { host: "127.0.0.1", port: 3306, database: "whichway", user: "" },
    logger,
  });
  assert.equal(db2.dialect, "sqlite");
  assert.ok(logs.some((l) => l.level === "info" && l.msg.includes("driver=sqlite")));
  await db2.close();

  // 3. auto with unreachable MySQL -> falls back to SQLite and never logs password
  const closedPort = await unusedLocalPort();
  const db3 = await openDatabase({
    driver: "auto",
    filename: ":memory:",
    mysql: {
      host: "127.0.0.1",
      port: closedPort,
      database: "whichway",
      user: "whichway",
      password: "super-secret-password-do-not-log",
      connectTimeout: 500,
    },
    logger,
  });
  assert.equal(db3.dialect, "sqlite");
  assert.ok(logs.some((l) => l.level === "warn" && l.msg.includes("falling back to SQLite")));
  assert.ok(logs.every((l) => !l.msg.includes("super-secret-password-do-not-log")));
  await db3.close();

  // 4. strict mysql missing user -> fail fast
  await assert.rejects(
    () =>
      openDatabase({
        driver: "mysql",
        filename: ":memory:",
        mysql: { host: "127.0.0.1", port: closedPort, database: "whichway", user: "" },
        logger,
      }),
    /WHICHWAY_MYSQL_USER/,
  );

  // 5. strict mysql unreachable -> fail fast
  await assert.rejects(
    () =>
      openDatabase({
        driver: "mysql",
        filename: ":memory:",
        mysql: {
          host: "127.0.0.1",
          port: closedPort,
          database: "whichway",
          user: "whichway",
          password: "secret",
          connectTimeout: 500,
        },
        logger,
      }),
  );

  // 6. createLocalAccounts with auto + unreachable MySQL falls back cleanly
  const service = await createLocalAccounts({
    driver: "auto",
    filename: ":memory:",
    mysql: {
      host: "127.0.0.1",
      port: closedPort,
      database: "whichway",
      user: "whichway",
      password: "secret",
      connectTimeout: 500,
    },
    logger,
    readBody: async () => Buffer.alloc(0),
  });
  assert.equal(service.driver, "sqlite");
  await service.close();
});

import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { migrateSqliteToMysql } from "../../scripts/migrate-sqlite-to-mysql.js";

const testMysql = process.env.WHICHWAY_TEST_MYSQL_USER
  ? {
      host: process.env.WHICHWAY_TEST_MYSQL_HOST || "127.0.0.1",
      port: Number(process.env.WHICHWAY_TEST_MYSQL_PORT || 3306),
      database: process.env.WHICHWAY_TEST_MYSQL_DATABASE || "whichway_test",
      user: process.env.WHICHWAY_TEST_MYSQL_USER,
      password: process.env.WHICHWAY_TEST_MYSQL_PASSWORD || "",
    }
  : null;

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

async function resetMysqlTables(mysqlConfig) {
  const db = await openDatabase({ driver: "mysql", mysql: mysqlConfig, logger: null });
  try {
    await db.exec("SET FOREIGN_KEY_CHECKS = 0");
    for (const table of [
      "audit_logs",
      "credit_events",
      "billing_settings",
      "user_feedback",
      "deleted_decisions",
      "account_data",
      "sessions",
      "accounts",
    ]) {
      await db.exec(`DROP TABLE IF EXISTS \`${table}\``);
    }
    await db.exec("SET FOREIGN_KEY_CHECKS = 1");
  } finally {
    await db.close();
  }
}

test("MySQL end-to-end accounts, billing, audit, admin, and storageStats", { skip: !testMysql }, async () => {
  await resetMysqlTables(testMysql);
  const password = "password1";
  const service = await createLocalAccounts({
    driver: "auto",
    filename: ":memory:",
    mysql: testMysql,
    logger: null,
    readBody,
    admin: { username: "admin", password },
  });
  assert.equal(service.driver, "mysql");

  let origin;
  const server = http.createServer(async (req, res) => {
    req.headers.host = "127.0.0.1:5180";
    const pathname = new URL(req.url, origin).pathname;
    const account = await service.session(req);
    await service.billing.runWithAccount(account, () => service.handle(req, res, pathname, account));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;

  const call = (p, { method = "GET", body, cookie, account } = {}) =>
    fetch(`${origin}${p}`, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(cookie && { Cookie: cookie }),
        ...(account && { "X-WhichWay-Account": account }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "manual",
    });

  try {
    // Admin login
    const adminLogin = await call("/orchestrate/account/login", {
      method: "POST",
      body: { username: "admin", password },
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = sessionCookie(adminLogin, "whichway_session");

    // User register + duplicate 409
    const reg = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "mysql_user", password },
    });
    assert.equal(reg.status, 201);
    const userCookie = sessionCookie(reg, "whichway_session");
    const dup = await call("/orchestrate/account/register", {
      method: "POST",
      body: { username: "mysql_user", password },
    });
    assert.equal(dup.status, 409);

    const dataRes = await (await call("/orchestrate/account/data", { cookie: userCookie })).json();
    const userId = dataRes.account.id;
    assert.equal(dataRes.version, 0);

    // Save snapshot v0 -> v1, conflict on stale v0, then delete workspace -> retained in deleted_decisions
    const snap1 = {
      workspace: {
        version: 12,
        workspaces: [
          { id: "ws-1", title: "读研还是工作", formed: true, updatedAt: new Date().toISOString() },
          { id: "ws-2", title: "转行测试", formed: true, updatedAt: new Date().toISOString() },
        ],
      },
    };
    const save1 = await call("/orchestrate/account/data", {
      method: "PUT",
      cookie: userCookie,
      account: userId,
      body: { version: 0, snapshot: snap1 },
    });
    assert.equal(save1.status, 200);
    assert.equal((await save1.json()).version, 1);

    const conflict = await call("/orchestrate/account/data", {
      method: "PUT",
      cookie: userCookie,
      account: userId,
      body: { version: 0, snapshot: snap1 },
    });
    assert.equal(conflict.status, 409);

    const save2 = await call("/orchestrate/account/data", {
      method: "PUT",
      cookie: userCookie,
      account: userId,
      body: {
        version: 1,
        snapshot: { workspace: { version: 12, workspaces: [snap1.workspace.workspaces[0]] } },
      },
    });
    assert.equal(save2.status, 200);

    // Avatar & feedback
    const avatarRes = await call("/orchestrate/account/avatar", {
      method: "PUT",
      cookie: userCookie,
      account: userId,
      body: { avatar: "amber-steps" },
    });
    assert.equal(avatarRes.status, 200);
    const fbRes = await call("/orchestrate/account/feedback", {
      method: "POST",
      cookie: userCookie,
      account: userId,
      body: { message: "MySQL 模式运行很顺畅" },
    });
    assert.equal(fbRes.status, 201);

    // Billing charge + admin usage + usage reset
    await service.billing.runWithAccount({ id: userId, role: "user" }, () =>
      service.billing.chargeCall("light", { input: 1000, cached: 200, output: 500 }),
    );
    const usage = await (
      await call("/orchestrate/admin/usage?days=7&tz=28800000", { cookie: adminCookie })
    ).json();
    assert.equal(usage.days.length, 1);
    assert.equal(usage.days[0].calls, 1);
    assert.equal(usage.days[0].cost, 2840);
    assert.equal(usage.models[0].model, "light模型");

    // Admin decisions, feedback, settings, storage, logs, usage reset
    const decisions = await (await call("/orchestrate/admin/decisions", { cookie: adminCookie })).json();
    assert.equal(decisions.total, 2);
    assert.ok(decisions.decisions.some((d) => d.id === "ws-2" && d.status === "用户已删除"));

    const feedbacks = await (await call("/orchestrate/admin/feedback?query=mysql", { cookie: adminCookie })).json();
    assert.equal(feedbacks.total, 1);

    const settingsRes = await (
      await call("/orchestrate/admin/settings", {
        method: "POST",
        cookie: adminCookie,
        body: { logRetentionDays: 90, initialCredits: 1500 },
      })
    ).json();
    assert.equal(settingsRes.settings.logRetentionDays, 90);
    assert.equal(settingsRes.settings.initialCredits, 1500);

    const storage = await (await call("/orchestrate/admin/storage", { cookie: adminCookie })).json();
    assert.equal(storage.approximate, false);
    assert.equal(storage.walBytes, 0);
    assert.ok(storage.totalBytes > 0);
    assert.equal(storage.tables.length, 8);
    assert.equal(storage.tables.find((t) => t.name === "accounts")?.rows, 2);

    const logs = await (await call("/orchestrate/admin/logs?limit=20", { cookie: adminCookie })).json();
    assert.ok(logs.total >= 3);

    const reset = await call("/orchestrate/admin/usage/reset", {
      method: "POST",
      cookie: adminCookie,
      body: {},
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.headers.get("x-whichway-cleared"), "1");
  } finally {
    server.close();
    await once(server, "close");
    await service.close();
  }
});

test("migrateSqliteToMysql copies all tables and is idempotent", { skip: !testMysql }, async () => {
  await resetMysqlTables(testMysql);
  const dir = mkdtempSync(path.join(tmpdir(), "whichway-mig-"));
  const sqlitePath = path.join(dir, "accounts.sqlite");

  try {
    // Seed a SQLite database with data via createLocalAccounts
    const sqliteSvc = await createLocalAccounts({
      driver: "sqlite",
      filename: sqlitePath,
      readBody,
      admin: { username: "admin", password: "password1" },
    });
    await sqliteSvc.billing.setSetting("logRetentionDays", 45);
    await sqliteSvc.audit.record({ kind: "auth", action: "login", detail: { ok: true } });
    await sqliteSvc.close();

    // Dry run should not create tables
    const drySummary = await migrateSqliteToMysql({ sqlitePath, mysqlConfig: testMysql, dryRun: true, logger: null });
    assert.equal(drySummary.find((t) => t.table === "accounts")?.sourceRows, 1);
    assert.equal(drySummary.find((t) => t.table === "billing_settings")?.sourceRows, 4);
    assert.equal(drySummary.find((t) => t.table === "audit_logs")?.sourceRows, 1);

    // First real run inserts all rows
    const firstRun = await migrateSqliteToMysql({ sqlitePath, mysqlConfig: testMysql, dryRun: false, logger: null });
    assert.equal(firstRun.find((t) => t.table === "accounts")?.inserted, 1);
    assert.equal(firstRun.find((t) => t.table === "billing_settings")?.inserted, 4);
    assert.equal(firstRun.find((t) => t.table === "credit_events")?.inserted, 1);
    assert.equal(firstRun.find((t) => t.table === "audit_logs")?.inserted, 1);

    // Second run is idempotent (0 inserted, all skipped)
    const secondRun = await migrateSqliteToMysql({ sqlitePath, mysqlConfig: testMysql, dryRun: false, logger: null });
    assert.equal(secondRun.find((t) => t.table === "accounts")?.inserted, 0);
    assert.equal(secondRun.find((t) => t.table === "accounts")?.skipped, 1);
    assert.equal(secondRun.find((t) => t.table === "billing_settings")?.inserted, 0);
    assert.equal(secondRun.find((t) => t.table === "billing_settings")?.skipped, 4);

    // Open MySQL with createLocalAccounts and verify migrated setting survived
    const mysqlSvc = await createLocalAccounts({
      driver: "mysql",
      mysql: testMysql,
      logger: null,
      readBody,
      admin: { username: "admin", password: "password1" },
    });
    assert.equal(await mysqlSvc.billing.getSetting("logRetentionDays"), 45);
    await mysqlSvc.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await resetMysqlTables(testMysql);
  }
});

import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";

const VALID_DRIVERS = new Set(["auto", "mysql", "sqlite"]);

const quoteSqlite = (name) => `"${name.replace(/"/g, '""')}"`;
const quoteMysql = (name) => "`" + name.replace(/`/g, "``") + "`";

export function resolveDbConfig(settings = {}, projectRoot = process.cwd()) {
  const driver = String(settings.WHICHWAY_DB_DRIVER || "auto")
    .trim()
    .toLowerCase();
  if (!VALID_DRIVERS.has(driver)) {
    throw new Error(`Invalid WHICHWAY_DB_DRIVER "${settings.WHICHWAY_DB_DRIVER}". Expected auto, mysql, or sqlite.`);
  }

  const rawSqlite = String(settings.WHICHWAY_ACCOUNT_DB || "").trim() || "server/local-data/accounts.sqlite";
  const filename = rawSqlite === ":memory:" ? ":memory:" : resolve(projectRoot, rawSqlite);

  const host = String(settings.WHICHWAY_MYSQL_HOST || "").trim() || "127.0.0.1";
  const rawPort = String(settings.WHICHWAY_MYSQL_PORT || "").trim();
  const port = rawPort ? Number(rawPort) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid WHICHWAY_MYSQL_PORT "${settings.WHICHWAY_MYSQL_PORT}".`);
  }
  const database = String(settings.WHICHWAY_MYSQL_DATABASE || "").trim() || "whichway";
  const user = String(settings.WHICHWAY_MYSQL_USER || "").trim();
  const password = settings.WHICHWAY_MYSQL_PASSWORD ?? "";

  return {
    driver,
    filename,
    mysql: {
      host,
      port,
      database,
      user,
      password,
      configured: Boolean(user && host && database),
    },
  };
}

function sqliteEstimateTableBytes(db, name) {
  const columns = db.prepare(`PRAGMA table_info(${quoteSqlite(name)})`).all();
  const textColumns = columns
    .filter((column) => (column.type || "").toUpperCase().includes("TEXT"))
    .map((column) => column.name);
  const others = columns.length - textColumns.length;
  const textSum = textColumns.length
    ? textColumns.map((column) => `COALESCE(SUM(LENGTH(CAST(${quoteSqlite(column)} AS BLOB))), 0)`).join(" + ")
    : "0";
  const { count, bytes } = db
    .prepare(`SELECT COUNT(*) AS count, ${textSum} AS bytes FROM ${quoteSqlite(name)}`)
    .get();
  return bytes + count * (others * 8 + 12);
}

function sqliteStorageStats(db) {
  let approximate = false;
  let totalBytes = 0;
  let walBytes = 0;
  let pageBytes = null;
  try {
    const main = db.prepare("PRAGMA database_list").all().find((row) => row.name === "main" && row.file);
    if (main) {
      totalBytes = statSync(main.file).size;
      try {
        walBytes = statSync(`${main.file}-wal`).size;
      } catch {
        walBytes = 0;
      }
    }
    pageBytes = new Map(
      db
        .prepare("SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name")
        .all()
        .map((row) => [row.name, row.bytes]),
    );
  } catch {
    approximate = true;
  }
  const objects = db
    .prepare(
      "SELECT name, tbl_name, type FROM sqlite_schema WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  const tables = objects
    .filter((row) => row.type === "table")
    .map((table) => {
      const count = db.prepare(`SELECT COUNT(*) AS count FROM ${quoteSqlite(table.name)}`).get().count;
      const bytes = pageBytes
        ? (pageBytes.get(table.name) || 0) +
          objects
            .filter((row) => row.type === "index" && row.tbl_name === table.name)
            .reduce((sum, row) => sum + (pageBytes.get(row.name) || 0), 0)
        : sqliteEstimateTableBytes(db, table.name);
      return { name: table.name, rows: count, bytes };
    })
    .sort((a, b) => b.bytes - a.bytes);
  return { approximate, totalBytes, walBytes, tables };
}

export function wrapSqlite(db) {
  let txQueue = Promise.resolve();

  const runner = {
    dialect: "sqlite",
    async get(sql, params = []) {
      return db.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const info = db.prepare(sql).run(...params);
      return {
        changes: Number(info?.changes ?? 0),
        lastInsertRowid: info?.lastInsertRowid ?? null,
      };
    },
    async exec(sql) {
      if (Array.isArray(sql)) {
        for (const stmt of sql) db.exec(stmt);
      } else {
        db.exec(sql);
      }
    },
  };

  return {
    ...runner,
    raw: db,
    async transaction(fn) {
      const run = txQueue.then(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(runner);
          db.exec("COMMIT");
          return result;
        } catch (error) {
          try {
            db.exec("ROLLBACK");
          } catch {}
          throw error;
        }
      });
      txQueue = run.catch(() => {});
      return run;
    },
    isUniqueViolation(error) {
      return error?.errcode === 2067 || /UNIQUE constraint failed/.test(error?.message || "");
    },
    async tableExists(name) {
      return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name));
    },
    async getColumns(tableName) {
      return new Set(db.prepare(`PRAGMA table_info(${quoteSqlite(tableName)})`).all().map(({ name }) => name));
    },
    async storageStats() {
      return sqliteStorageStats(db);
    },
    async close() {
      db.close();
    },
  };
}

export function createSqliteAdapter(filename = "server/local-data/accounts.sqlite") {
  if (filename !== ":memory:") {
    mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  return wrapSqlite(db);
}

function makeMysqlRunner(executor) {
  return {
    dialect: "mysql",
    async get(sql, params = []) {
      const [rows] = await executor.query(sql, params);
      return rows[0];
    },
    async all(sql, params = []) {
      const [rows] = await executor.query(sql, params);
      return rows;
    },
    async run(sql, params = []) {
      const [result] = await executor.query(sql, params);
      return {
        changes: Number(result?.affectedRows ?? 0),
        lastInsertRowid: result?.insertId ?? null,
      };
    },
    async exec(sql) {
      const statements = Array.isArray(sql) ? sql : [sql];
      for (const stmt of statements) {
        if (stmt && stmt.trim()) await executor.query(stmt);
      }
    },
  };
}

export async function createMysqlAdapter(config) {
  const pool = mysql.createPool({
    host: config.host || "127.0.0.1",
    port: Number(config.port) || 3306,
    database: config.database || "whichway",
    user: config.user,
    password: config.password ?? "",
    charset: "utf8mb4",
    waitForConnections: true,
    connectionLimit: config.connectionLimit || 10,
    connectTimeout: config.connectTimeout || 5000,
    supportBigNumbers: true,
    bigNumberStrings: false,
    decimalNumbers: true,
  });

  try {
    await pool.query("SELECT 1");
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }

  const runner = makeMysqlRunner(pool);

  return {
    ...runner,
    raw: pool,
    async transaction(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const tx = makeMysqlRunner(conn);
        const result = await fn(tx);
        await conn.commit();
        return result;
      } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
      } finally {
        conn.release();
      }
    },
    isUniqueViolation(error) {
      return error?.errno === 1062 || error?.code === "ER_DUP_ENTRY";
    },
    async tableExists(name) {
      const row = await runner.get(
        "SELECT 1 AS found FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [name],
      );
      return Boolean(row);
    },
    async getColumns(tableName) {
      const rows = await runner.all(
        "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [tableName],
      );
      return new Set(rows.map(({ name }) => name));
    },
    async storageStats() {
      const rows = await runner.all(
        `SELECT TABLE_NAME AS name, COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0) AS bytes
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`,
      );
      const tables = [];
      let totalBytes = 0;
      for (const row of rows) {
        const { count } = await runner.get(`SELECT COUNT(*) AS count FROM ${quoteMysql(row.name)}`);
        const bytes = Number(row.bytes) || 0;
        totalBytes += bytes;
        tables.push({ name: row.name, rows: Number(count) || 0, bytes });
      }
      tables.sort((a, b) => b.bytes - a.bytes);
      return { approximate: false, totalBytes, walBytes: 0, tables };
    },
    async close() {
      await pool.end();
    },
  };
}

export function ensureDb(db) {
  if (db && typeof db.transaction === "function" && (db.dialect === "sqlite" || db.dialect === "mysql")) {
    return db;
  }
  return wrapSqlite(db);
}

export async function openDatabase({
  driver = "auto",
  filename = "server/local-data/accounts.sqlite",
  mysql: mysqlConfig = null,
  logger = console,
} = {}) {
  const mode = String(driver || "auto")
    .trim()
    .toLowerCase();
  if (!VALID_DRIVERS.has(mode)) {
    throw new Error(`Invalid database driver "${driver}". Expected auto, mysql, or sqlite.`);
  }

  if (mode === "sqlite") {
    return createSqliteAdapter(filename);
  }

  const hasMysqlConfig = Boolean(mysqlConfig?.user && (mysqlConfig?.host || "127.0.0.1") && (mysqlConfig?.database || "whichway"));

  if (mode === "mysql") {
    if (!hasMysqlConfig) {
      throw new Error("WHICHWAY_DB_DRIVER=mysql requires WHICHWAY_MYSQL_USER (and host/database) to be configured.");
    }
    const adapter = await createMysqlAdapter(mysqlConfig);
    logger?.info?.(
      `[whichway-db] driver=mysql (${mysqlConfig.host || "127.0.0.1"}:${mysqlConfig.port || 3306}/${mysqlConfig.database || "whichway"})`,
    );
    return adapter;
  }

  // auto mode
  if (!hasMysqlConfig) {
    logger?.info?.(`[whichway-db] driver=sqlite (MySQL not configured, using ${filename})`);
    return createSqliteAdapter(filename);
  }

  try {
    const adapter = await createMysqlAdapter(mysqlConfig);
    logger?.info?.(
      `[whichway-db] driver=mysql (${mysqlConfig.host || "127.0.0.1"}:${mysqlConfig.port || 3306}/${mysqlConfig.database || "whichway"})`,
    );
    return adapter;
  } catch (error) {
    const reason = error?.code || error?.message || String(error);
    logger?.warn?.(
      `[whichway-db] MySQL unavailable (${mysqlConfig.host || "127.0.0.1"}:${mysqlConfig.port || 3306}/${mysqlConfig.database || "whichway"}: ${reason}), falling back to SQLite (${filename})`,
    );
    return createSqliteAdapter(filename);
  }
}

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

import { createMysqlAdapter, resolveDbConfig } from "../src/db/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// 外键依赖顺序：先主表 accounts，再子表与独立表。
const TABLES = [
  {
    name: "accounts",
    columns: ["id", "username", "salt", "password_hash", "role", "banned", "credits", "created_at", "avatar"],
  },
  {
    name: "sessions",
    columns: ["token_hash", "account_id", "expires_at"],
  },
  {
    name: "account_data",
    columns: ["account_id", "version", "snapshot"],
  },
  {
    name: "deleted_decisions",
    columns: ["id", "account_id", "workspace_id", "title", "deleted_at", "workspace"],
  },
  {
    name: "user_feedback",
    columns: ["id", "account_id", "message", "created_at"],
  },
  {
    name: "billing_settings",
    columns: ["name", "value"],
  },
  {
    name: "credit_events",
    columns: [
      "id",
      "account_id",
      "kind",
      "tier",
      "model",
      "input_tokens",
      "cached_tokens",
      "output_tokens",
      "delta_micro",
      "balance_after_micro",
      "note",
      "created_at",
    ],
  },
  {
    name: "audit_logs",
    columns: ["id", "account_id", "kind", "action", "ip", "user_agent", "detail", "created_at"],
  },
];

const MYSQL_SCHEMA = [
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
  `CREATE TABLE IF NOT EXISTS billing_settings (
    name VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS credit_events (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    account_id VARCHAR(64) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    tier VARCHAR(32) NULL,
    model VARCHAR(128) NULL,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    cached_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    delta_micro BIGINT NOT NULL,
    balance_after_micro BIGINT NOT NULL,
    note VARCHAR(512) NULL,
    created_at BIGINT NOT NULL,
    INDEX credit_events_time (created_at),
    INDEX credit_events_account (account_id, created_at),
    CONSTRAINT fk_credit_events_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    account_id VARCHAR(64) NULL,
    kind VARCHAR(32) NOT NULL,
    action VARCHAR(64) NOT NULL,
    ip VARCHAR(128) NULL,
    user_agent VARCHAR(512) NULL,
    detail TEXT NULL,
    created_at BIGINT NOT NULL,
    INDEX audit_logs_time (created_at),
    INDEX audit_logs_account (account_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

export async function migrateSqliteToMysql({ sqlitePath, mysqlConfig, dryRun = false, logger = console }) {
  if (!existsSync(sqlitePath)) {
    throw new Error(`SQLite file not found: ${sqlitePath}`);
  }
  if (!mysqlConfig?.user || !mysqlConfig?.host || !mysqlConfig?.database) {
    throw new Error("MySQL config is incomplete (require host, database, user).");
  }

  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const mysqlDb = await createMysqlAdapter(mysqlConfig);
  const summary = [];

  try {
    if (!dryRun) {
      await mysqlDb.exec(MYSQL_SCHEMA);
    }

    const sqliteTables = new Set(
      sqlite
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all()
        .map((r) => r.name),
    );

    for (const table of TABLES) {
      if (!sqliteTables.has(table.name)) {
        summary.push({ table: table.name, sourceRows: 0, inserted: 0, skipped: 0 });
        continue;
      }

      const existingCols = new Set(
        sqlite
          .prepare(`PRAGMA table_info("${table.name}")`)
          .all()
          .map((c) => c.name),
      );
      const cols = table.columns.filter((c) => existingCols.has(c));
      const rows = sqlite.prepare(`SELECT ${cols.join(", ")} FROM "${table.name}"`).all();

      if (dryRun) {
        const targetExists = await mysqlDb.tableExists(table.name);
        const targetRows = targetExists
          ? Number((await mysqlDb.get(`SELECT COUNT(*) AS c FROM \`${table.name}\``))?.c ?? 0)
          : 0;
        summary.push({ table: table.name, sourceRows: rows.length, targetRows, inserted: 0, skipped: 0 });
        continue;
      }

      let inserted = 0;
      const placeholders = cols.map(() => "?").join(", ");
      const sql = `INSERT IGNORE INTO \`${table.name}\` (${cols.join(", ")}) VALUES (${placeholders})`;

      await mysqlDb.transaction(async (tx) => {
        for (const row of rows) {
          const values = cols.map((c) => (row[c] === undefined ? null : row[c]));
          const { changes } = await tx.run(sql, values);
          inserted += changes;
        }
      });

      summary.push({
        table: table.name,
        sourceRows: rows.length,
        inserted,
        skipped: rows.length - inserted,
      });
    }

    logger?.info?.(
      `[migrate] ${dryRun ? "DRY RUN " : ""}SQLite (${sqlitePath}) -> MySQL (${mysqlConfig.host}:${mysqlConfig.port || 3306}/${mysqlConfig.database})`,
    );
    for (const item of summary) {
      if (dryRun) {
        logger?.info?.(`  - ${item.table}: sqlite=${item.sourceRows}, mysql=${item.targetRows ?? 0}`);
      } else {
        logger?.info?.(
          `  - ${item.table}: source=${item.sourceRows}, inserted=${item.inserted}, skipped=${item.skipped}`,
        );
      }
    }
    return summary;
  } finally {
    sqlite.close();
    await mysqlDb.close();
  }
}

function parseCliArgs(argv) {
  let dryRun = false;
  let sqliteOverride = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--sqlite" && argv[i + 1]) sqliteOverride = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node server/scripts/migrate-sqlite-to-mysql.js [--dry-run] [--sqlite <path>]");
      process.exit(0);
    }
  }
  return { dryRun, sqliteOverride };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { dryRun, sqliteOverride } = parseCliArgs(process.argv.slice(2));
  let fileEnv = {};
  try {
    fileEnv = parseEnv(readFileSync(path.join(projectRoot, ".env"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const dbConfig = resolveDbConfig({ ...fileEnv, ...process.env }, projectRoot);
  const sqlitePath = sqliteOverride ? path.resolve(process.cwd(), sqliteOverride) : dbConfig.filename;
  await migrateSqliteToMysql({ sqlitePath, mysqlConfig: dbConfig.mysql, dryRun });
}

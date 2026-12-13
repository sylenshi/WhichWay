import http from "node:http";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { documentEndpoint } from "../../shared/document.mjs";
import { resumeEndpoint } from "../../shared/resume.mjs";
import { readBody } from "./http/body.js";
import { adminBasePath } from "./accounts/admin.js";
import { recordAudit } from "./accounts/audit.js";
import { defaultPrices } from "./billing/index.js";
import { ORCHESTRATE_TIMEOUT_MS } from "./orchestration/index.js";
import { respondToDocument } from "./routes/document.js";
import { respondToOrchestrate } from "./routes/orchestrate.js";
import { respondToResume } from "./routes/resume.js";

const port = Number(process.env.WHICHWAY_PORT || 8787);
const host = "127.0.0.1";
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function priceFrom(value, fallback) {
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : fallback;
}

// .env 只负责首次启动播种积分设置；之后以数据库为准，后台改价立即全局生效。
function billingSeed(settings) {
  const tier = (name, fallback) => ({
    input: priceFrom(settings[`WHICHWAY_PRICE_${name}_INPUT`], fallback.input),
    cached: priceFrom(settings[`WHICHWAY_PRICE_${name}_CACHED`], fallback.cached),
    output: priceFrom(settings[`WHICHWAY_PRICE_${name}_OUTPUT`], fallback.output),
  });
  const initialCredits = Number(settings.WHICHWAY_INITIAL_CREDITS);
  return {
    signupAllowed: String(settings.WHICHWAY_SIGNUP_ALLOWED || "true").toLowerCase() !== "false",
    initialCredits: Number.isFinite(initialCredits) && initialCredits >= 0 ? initialCredits : 2000,
    logRetentionDays: Number(settings.WHICHWAY_LOG_RETENTION_DAYS),
    prices: {
      light: tier("LIGHT", defaultPrices.light),
      standard: tier("STANDARD", defaultPrices.standard),
      strong: tier("STRONG", defaultPrices.strong),
    },
  };
}

function persistEnvValue(key, value) {
  const file = path.join(projectRoot, ".env");
  let existing = "";
  try {
    existing = readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  appendFileSync(file, `${existing && !existing.endsWith("\n") ? "\n" : ""}${key}=${value}\n`);
}

async function loadAccounts() {
  const { createLocalAccounts } = await import("./accounts/local-accounts.js");
  let config = {};
  try {
    config = parseEnv(readFileSync(path.join(projectRoot, ".env"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const settings = { ...config, ...process.env };
  const filename = path.resolve(projectRoot, settings.WHICHWAY_ACCOUNT_DB || "server/local-data/accounts.sqlite");
  const basePath = "/orchestrate/account";
  const adminUsername = (settings.WHICHWAY_ADMIN_USERNAME || "admin").trim().toLowerCase();
  let adminPassword = settings.WHICHWAY_ADMIN_PASSWORD || "";
  if (!adminPassword) {
    adminPassword = randomBytes(18).toString("base64url");
    persistEnvValue("WHICHWAY_ADMIN_PASSWORD", adminPassword);
  }
  return {
    basePath,
    service: await createLocalAccounts({
      filename,
      readBody,
      basePath,
      admin: { username: adminUsername, password: adminPassword },
      seed: billingSeed(settings),
    }),
  };
}

const accounts = await loadAccounts();

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const account = accounts.service.session(req);
  await accounts.service.billing.runWithAccount(account, async () => {
    if (accounts && (path.startsWith(accounts.basePath + "/") || path.startsWith(adminBasePath + "/"))) {
      try {
        await accounts.service.handle(req, res, path, account);
      } catch {
        if (!res.headersSent && !res.destroyed) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({ error: "账号服务暂时不可用。" }));
        }
      }
      return;
    }
    if (["/orchestrate", documentEndpoint, resumeEndpoint].includes(path)) {
      if (!account) return accounts.service.authRequired(res);
      // 会产生模型费用的入口检查积分和封禁；文档解析不调用模型，只检查封禁。
      const blocked =
        path === "/orchestrate" || path === resumeEndpoint
          ? accounts.service.billing.canUseAI(account)
          : account.banned
            ? { status: 403, reason: "banned", error: "账号已被封禁，如有疑问请联系管理员。" }
            : null;
      if (blocked) {
        recordAudit({ req, kind: "use", action: "blocked", detail: { path, reason: blocked.reason } });
        res.writeHead(blocked.status, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ error: blocked.error, reason: blocked.reason }));
        return;
      }
    }
    if (path === documentEndpoint) {
      await respondToDocument(req, res);
      return;
    }
    if (path === resumeEndpoint) {
      await respondToResume(req, res);
      return;
    }
    await respondToOrchestrate(req, res, path);
  });
});

server.requestTimeout = ORCHESTRATE_TIMEOUT_MS + 30_000;
server.headersTimeout = 60_000;
server.timeout = 0;
server.listen(port, host, () => {
  console.log(`orchestrate listening on http://${host}:${port}`);
  // 操作日志保留期：启动时已清理一次，之后每天再清一次（0 表示永久保留）。
  const pruneAuditLogs = () => {
    try {
      accounts.service.audit.prune(accounts.service.billing.getSetting("logRetentionDays"));
    } catch (error) {
      console.warn(`操作日志清理失败：${String(error?.message || error).slice(0, 200)}`);
    }
  };
  setInterval(pruneAuditLogs, 24 * 60 * 60 * 1000).unref();
});

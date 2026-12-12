import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { documentEndpoint } from "../../shared/document.mjs";
import { resumeEndpoint } from "../../shared/resume.mjs";
import { readBody } from "./http/body.js";
import { ORCHESTRATE_TIMEOUT_MS } from "./orchestration/index.js";
import { respondToDocument } from "./routes/document.js";
import { respondToOrchestrate } from "./routes/orchestrate.js";
import { respondToResume } from "./routes/resume.js";

const port = Number(process.env.WHICHWAY_PORT || 8787);
const host = "127.0.0.1";

async function loadAccounts() {
  const { createLocalAccounts } = await import("./accounts/local-accounts.js");
  let config = {};
  try {
    config = parseEnv(readFileSync(new URL("../../.env", import.meta.url), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const settings = { ...config, ...process.env };
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const filename = path.resolve(projectRoot, settings.WHICHWAY_ACCOUNT_DB || "server/local-data/accounts.sqlite");
  const basePath = "/orchestrate/account";
  return {
    basePath,
    service: createLocalAccounts({ filename, readBody, basePath }),
  };
}

const accounts = await loadAccounts();

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (accounts && path.startsWith(accounts.basePath + "/")) {
    try {
      await accounts.service.handle(req, res, path);
    } catch {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ error: "账号服务暂时不可用。" }));
      }
    }
    return;
  }
  if (["/orchestrate", documentEndpoint, resumeEndpoint].includes(path)) {
    if (!accounts.service.session(req)) return accounts.service.authRequired(res);
    if (req.method !== "GET" && !accounts.service.isSameOrigin(req)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ error: "业务请求须从问径同源页面发起。" }));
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

server.requestTimeout = ORCHESTRATE_TIMEOUT_MS + 30_000;
server.headersTimeout = ORCHESTRATE_TIMEOUT_MS + 40_000;
server.timeout = 0;
server.listen(port, host, () => {
  console.log(`orchestrate listening on http://${host}:${port}`);
});

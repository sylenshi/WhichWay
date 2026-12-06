import http from "node:http";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { ORCHESTRATE_TIMEOUT_MS, orchestrate } from "./agent.js";
import { loadEnv } from "./env.js";
import { DocumentError, parseDocument } from "./document.js";
import { documentEndpoint, documentFileLimit, documentTypes } from "../../shared/document.mjs";
import { logEvent } from "./log.js";
import { requestSchema } from "./schema.js";
import { parseResume, ResumeError } from "./resume.js";
import { resumeDocxType, resumeEndpoint, resumeFileLimit, resumePdfType, resumeTextLimit } from "../../shared/resume.mjs";

const failureCopy = {
  timeout: "模型服务响应超时，请重试。",
  validation: "模型返回的格式无法使用，请重试。",
  upstream: "模型服务暂时不可用，请稍后重试。",
};

const port = Number(process.env.WHICHWAY_PORT || 8787);
const host = "127.0.0.1";
const progressType = "application/x-ndjson";
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function send(res, status, body) {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

class BodyLimitError extends Error {}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      if (size > limit) return;
      size += chunk.length;
      if (size > limit) {
        reject(new BodyLimitError());
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size <= limit) resolve(Buffer.concat(chunks, size));
    });
    req.on("error", reject);
  });
}

async function respondToResume(req, res) {
  const sendResume = (status, body) => {
    if (res.destroyed) return;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST") {
    sendResume(405, { error: "请使用 POST 提交简历。" });
    return;
  }
  const type = (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!["application/json", resumePdfType, resumeDocxType].includes(type)) {
    sendResume(415, { error: "请提供 PDF、DOCX 或简历文字。" });
    return;
  }
  const controller = new AbortController();
  res.once("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  const timeout = AbortSignal.timeout(60_000);
  const signal = AbortSignal.any([controller.signal, timeout]);
  try {
    const limit = type === "application/json" ? resumeTextLimit * 6 + 100 : resumeFileLimit;
    const body = await readBody(req, limit);
    signal.throwIfAborted();
    const entries = await parseResume(body, type, signal);
    sendResume(200, { entries });
  } catch (error) {
    if (controller.signal.aborted) return;
    if (timeout.aborted) sendResume(504, { error: "解析超时，请稍后重试或缩短简历正文。" });
    else if (error instanceof BodyLimitError) sendResume(413, { error: type === "application/json"
      ? "简历文字超过 60,000 字符，请精简后再试。" : "简历文件不能超过 10 MB。" });
    else if (error instanceof ResumeError) sendResume(error.status, { error: error.message });
    else sendResume(502, { error: "AI 服务未能完成解析。请检查模型配置，或稍后重试。" });
  }
}

async function respondToDocument(req, res) {
  const reply = (status, data) => {
    if (res.destroyed) return;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (req.method !== "POST") return reply(405, { error: "请使用 POST 上传文档。" });
  const type = req.headers["content-type"]?.split(";")[0]?.trim();
  if (!Object.values(documentTypes).includes(type)) {
    return reply(415, { error: "请选择 PDF、DOCX 或 UTF-8 文本文件。" });
  }
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(120_000);
  const signal = AbortSignal.any([controller.signal, timeout]);
  res.once("close", () => { if (!res.writableEnded) controller.abort(); });
  try {
    const bytes = await readBody(req, documentFileLimit);
    signal.throwIfAborted();
    reply(200, await parseDocument(bytes, type, {
      secret: type === documentTypes.pdf ? loadEnv().zhihuAccessSecret : undefined,
      signal,
    }));
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error instanceof BodyLimitError) reply(413, { error: "文档最多 10 MB。" });
    else if (timeout.aborted) reply(504, { error: "文档解析超时，请拆分文件或稍后重试。" });
    else if (error instanceof DocumentError) reply(error.status, { error: error.message });
    else reply(502, { error: "文档解析暂时不可用，请稍后重试。" });
  }
}

async function loadAccounts() {
  const cloud = process.env.WHICHWAY_CLOUD_ACCOUNTS === "1";
  if (!cloud && process.env.WHICHWAY_LOCAL_ACCOUNTS !== "1") return null;
  const { createLocalAccounts } = await import("./local-accounts.js");
  const { zhihuLoginConfig } = await import("./zhihu-login.js");
  let config = {};
  try {
    config = parseEnv(readFileSync(new URL("../../.env", import.meta.url), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const settings = { ...config, ...process.env };
  const origin = cloud ? settings.WHICHWAY_PUBLIC_ORIGIN : settings.WHICHWAY_LOCAL_ORIGIN || "http://127.0.0.1:5180";
  if (cloud && (!origin || !origin.startsWith("https://") || new URL(origin).origin !== origin)) {
    throw new Error("WHICHWAY_PUBLIC_ORIGIN must be an HTTPS origin");
  }
  const allowedOrigins = new Set([origin, ...(cloud
    ? (settings.WHICHWAY_ADDITIONAL_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean)
    : [])]);
  if (cloud && [...allowedOrigins].some(value => !value.startsWith("https://") || new URL(value).origin !== value)) {
    throw new Error("Additional public origins must be HTTPS origins");
  }
  const basePath = cloud ? "/orchestrate/account" : "/orchestrate/local";
  const callbackPath = cloud ? "/auth/callback" : basePath + "/zhihu/callback";
  const filename = cloud ? settings.WHICHWAY_ACCOUNT_DB : settings.WHICHWAY_LOCAL_DB ||
    fileURLToPath(new URL("../local-data/accounts.sqlite", import.meta.url));
  if (cloud && !filename?.startsWith("/")) {
    throw new Error("WHICHWAY_ACCOUNT_DB must be an absolute persistent database path");
  }
  return {
    basePath, callbackPath, ...(cloud && { protectedOrigin: origin }),
    service: createLocalAccounts({
      filename, origin, readBody, basePath, callbackPath, cloud, allowedOrigins,
      zhihu: zhihuLoginConfig(settings, origin, callbackPath),
      ...(cloud && { loginPath: "/login", homePath: "/home" }),
    }),
  };
}

const accounts = await loadAccounts();

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (accounts && (path === accounts.callbackPath || path.startsWith(accounts.basePath + "/"))) {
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
  if (accounts?.protectedOrigin && ["/orchestrate", documentEndpoint, resumeEndpoint].includes(path)) {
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
  if (req.method === "OPTIONS") {
    res.writeHead(204, headers);
    res.end();
    return;
  }
  if (req.method === "GET" && path === "/orchestrate/health") {
    send(res, 200, { status: "ok", protocol: 2 });
    return;
  }
  if (req.method !== "POST" || path !== "/orchestrate") {
    send(res, 404, { error: "not found" });
    return;
  }
  let payload;
  try {
    payload = JSON.parse((await readBody(req, 1_000_000)).toString("utf8") || "{}");
  } catch {
    send(res, 400, { error: "请求内容无法读取。", reason: "invalid-request" });
    return;
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    logEvent({ event: "invalid-request", issues: parsed.error.issues.map(({ code, path }) => ({ code, path })) });
    send(res, 400, { error: "请求格式不受编排服务支持。", reason: "invalid-request" });
    return;
  }
  const id = crypto.randomUUID().slice(0, 8);
  const started = Date.now();
  const meta = {
    id,
    trigger: parsed.data.trigger.type,
    formed: Boolean(parsed.data.workspace.formed),
    revision: parsed.data.revision,
  };
  logEvent({ ...meta, event: "start" });
  const streamed = (req.headers.accept || "").split(",").some((type) => type.split(";")[0].trim() === progressType);
  const controller = new AbortController();
  res.once("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ORCHESTRATE_TIMEOUT_MS)]);
  const writeEvent = (event) => {
    if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };
  const onProgress = streamed ? (stage, detail) => writeEvent({ type: "progress", stage,
    ...(detail?.text && { detail: { label: detail.label, text: String(detail.text).slice(0, 180) } }),
  }) : undefined;
  const finish = (status, body) => {
    if (res.destroyed) return;
    if (!streamed) {
      send(res, status, body);
      return;
    }
    const event = status === 200 ? { type: "result", result: body } : { type: "error", ...body };
    res.end(`${JSON.stringify(event)}\n`);
  };
  if (streamed) {
    res.writeHead(200, { ...headers, "Content-Type": `${progressType}; charset=utf-8`, "Cache-Control": "no-store" });
  }
  try {
    const result = await orchestrate(parsed.data, signal, meta, { onProgress, includeLegacyBoard: !streamed });
    if (result.revision !== parsed.data.revision) {
      logEvent({ ...meta, event: "finish", outcome: "revision", durationMs: Date.now() - started });
      finish(502, { error: "这次回复与当前进度不匹配，请重试。", reason: "revision" });
      return;
    }
    logEvent({ ...meta, event: "finish", outcome: "ok", durationMs: Date.now() - started });
    finish(200, result);
  } catch (error) {
    const reason = error?.reason || (signal.aborted ? "timeout" : "upstream");
    logEvent({
      ...meta,
      event: "finish",
      outcome: reason,
      durationMs: Date.now() - started,
      detail: String(error?.detail || error?.message || reason).slice(0, 2000),
    });
    finish(502, {
      error: failureCopy[reason] || failureCopy.upstream,
      reason,
    });
  }
});

server.requestTimeout = ORCHESTRATE_TIMEOUT_MS + 30_000;
server.headersTimeout = ORCHESTRATE_TIMEOUT_MS + 40_000;
server.timeout = 0;
server.listen(port, host, () => {
  console.log(`orchestrate listening on http://${host}:${port}`);
});

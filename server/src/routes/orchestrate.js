import { recordAudit } from "../accounts/audit.js";
import { BodyLimitError, BodyTimeoutError, readBody } from "../http/body.js";
import { logEvent } from "../model/log.js";
import { requestSchema } from "../model/schema.js";
import { ORCHESTRATE_TIMEOUT_MS, orchestrate } from "../orchestration/index.js";

const failureCopy = {
  timeout: "模型服务响应超时，请重试。",
  validation: "模型返回的格式无法使用，请重试。",
  upstream: "模型服务暂时不可用，请稍后重试。",
};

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

export async function respondToOrchestrate(req, res, path) {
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
  } catch (error) {
    if (typeof error?.close === "function") {
      res.once("finish", () => error.close());
      res.once("close", () => error.close());
    }
    const stalled = error instanceof BodyTimeoutError;
    send(res, stalled ? 408 : error instanceof BodyLimitError ? 413 : 400, {
      error: stalled ? "上传中断，请重试。" : "请求内容无法读取。",
      reason: "invalid-request",
    });
    return;
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    logEvent({ event: "invalid-request", issues: parsed.error.issues.map(({ code, path }) => ({ code, path })) });
    send(res, 400, { error: "请求格式不受编排服务支持。", reason: "invalid-request" });
    return;
  }
  const id = crypto.randomUUID();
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
  const onProgress = streamed
    ? (stage, detail) =>
        writeEvent({
          type: "progress",
          stage,
          ...(detail?.text && { detail: { label: detail.label, text: String(detail.text).slice(0, 180) } }),
        })
    : undefined;
  const finish = (status, body) => {
    recordAudit({ req, kind: "use", action: meta.trigger, detail: {
      durationMs: Date.now() - started,
      status: status === 200 ? "ok" : "failed",
      ...(status !== 200 && { requestId: id, reason: body.error }),
    } });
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
    const onDraft = streamed ? (result) => writeEvent({ type: "turn", result }) : undefined;
    const result = await orchestrate(parsed.data, signal, meta, { onProgress, onDraft, includeLegacyBoard: !streamed });
    if (result.revision !== parsed.data.revision) {
      logEvent({ ...meta, event: "finish", outcome: "revision", durationMs: Date.now() - started });
      finish(502, { error: "这次回复与当前进度不匹配，请重试。", reason: "revision" });
      return;
    }
    const cited = new Set(result.copilot?.citedIds || []);
    for (const ref of result.foundation?.brief?.references || []) cited.add(ref.sourceId);
    logEvent({
      ...meta, event: "finish", outcome: "ok", durationMs: Date.now() - started,
      hasDraft: Boolean(result.foundation), sourceCount: result.copilot?.sources?.length || 0, citedCount: cited.size,
    });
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
}

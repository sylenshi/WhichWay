import {
  documentFileLimit,
  documentTooLargeMessage,
  documentTypes,
  documentUnsupportedTypeMessage,
} from "../documents/document-config.js";
import { recordAudit } from "../accounts/audit.js";
import { DocumentError, parseDocument } from "../documents/parse.js";
import { BodyLimitError, BodyTimeoutError, readBody } from "../http/body.js";
import { loadEnv } from "../model/env.js";

export async function respondToDocument(req, res) {
  const started = Date.now();
  const reply = (status, data, error) => {
    if (req.method === "POST") recordAudit({ req, kind: "use", action: "document-import",
      detail: { durationMs: Date.now() - started, status: status === 200 ? "ok" : "failed",
        ...(status !== 200 && { reason: status === 413 ? "文件过大" : status === 415 ? "不支持的格式" :
          [408, 504].includes(status) ? "解析超时" : "解析失败" }) } });
    if (typeof error?.close === "function") {
      res.once("finish", () => error.close());
      res.once("close", () => error.close());
    }
    if (res.destroyed) {
      error?.close?.();
      return;
    }
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (req.method !== "POST") return reply(405, { error: "请使用 POST 上传文档。" });
  const type = req.headers["content-type"]?.split(";")[0]?.trim();
  if (!Object.values(documentTypes).includes(type)) {
    return reply(415, { error: documentUnsupportedTypeMessage });
  }
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(120_000);
  const signal = AbortSignal.any([controller.signal, timeout]);
  res.once("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const bytes = await readBody(req, documentFileLimit);
    signal.throwIfAborted();
    const parsed = await parseDocument(bytes, type, {
      secret: type === documentTypes.pdf ? loadEnv().zhihuAccessSecret : undefined,
      signal,
    });
    reply(200, parsed);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error instanceof BodyLimitError) reply(413, { error: documentTooLargeMessage }, error);
    else if (error instanceof BodyTimeoutError) reply(408, { error: "上传中断，请重试。" }, error);
    else if (timeout.aborted) reply(504, { error: "文档解析超时，请拆分文件或稍后重试。" });
    else if (error instanceof DocumentError) reply(error.status, { error: error.message });
    else reply(502, { error: "文档解析暂时不可用，请稍后重试。" });
  }
}

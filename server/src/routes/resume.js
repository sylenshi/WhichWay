import { recordAudit } from "../accounts/audit.js";
import { BodyLimitError, BodyTimeoutError, readBody } from "../http/body.js";
import { parseResume, ResumeError } from "../resume/parse.js";
import {
  resumeDocxType,
  resumeFileLimit,
  resumeFileTooLargeMessage,
  resumePdfType,
  resumeTextLimit,
  resumeTextTooLongMessage,
} from "../resume/resume-config.js";

export async function respondToResume(req, res) {
  const started = Date.now();
  const sendResume = (status, body, error) => {
    if (req.method === "POST") recordAudit({ req, kind: "use", action: "resume-import",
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
    else if (error instanceof BodyLimitError)
      sendResume(
        413,
        {
          error: type === "application/json" ? resumeTextTooLongMessage : resumeFileTooLargeMessage,
        },
        error,
      );
    else if (error instanceof BodyTimeoutError) sendResume(408, { error: "上传中断，请重试。" }, error);
    else if (error instanceof ResumeError) sendResume(error.status, { error: error.message });
    else sendResume(502, { error: "AI 服务未能完成解析。请检查模型配置，或稍后重试。" });
  }
}

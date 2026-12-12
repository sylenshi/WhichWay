import { setTimeout } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { documentTextLimit, documentTypes, documentUnsupportedTypeMessage } from "../../../shared/document.mjs";
import { readDocxText, ResumeError } from "../resume/parse.js";

const zhihu = "https://developer.zhihu.com";
const tasks = "/api/v1/pdf-parse/tasks";
const resultHosts = new Set(["zhihu-openapi.bj.bcebos.com"]);
const resultLimit = 24 * 1024 * 1024;

export class DocumentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function zhihuJson(path, secret, signal, request, options = {}) {
  const response = await request(zhihu + path, {
    ...options,
    signal,
    redirect: "error",
    headers: {
      ...options.headers,
      Authorization: `Bearer ${secret}`,
      "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    },
  });
  const result = await response.json().catch(() => null);
  if (response.status === 429 || [30001, 30002, 40003].includes(result?.Code)) {
    throw new DocumentError(429, "知乎 PDF 解析正在限流或额度不足，请稍后重试。");
  }
  if ([401, 403].includes(response.status) || result?.Code === 20001) {
    throw new DocumentError(503, "知乎 PDF 解析权限不可用，请检查开放平台配置。");
  }
  if (!response.ok || result?.Code !== 0 || !result.Data) {
    throw new DocumentError(502, "知乎 PDF 解析暂时不可用，请稍后重试。");
  }
  return result.Data;
}

async function downloadResult(rawUrl, signal, request) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    /* 上游返回的链接无效。 */
  }
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password || !resultHosts.has(url.hostname)) {
    throw new DocumentError(502, "知乎返回了无法读取的解析结果地址。");
  }
  const response = await request(url, { signal, redirect: "error" });
  if (!response.ok || !response.body) throw new DocumentError(502, "暂时无法读取知乎解析结果。");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > resultLimit) {
        await reader.cancel();
        throw new DocumentError(413, "PDF 解析结果过大，请拆分文件后再上传。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new DocumentError(502, "知乎返回的 PDF 解析结果格式无效。");
  }
}

export function readPdfBlocks(result) {
  if (!Array.isArray(result?.pages)) throw new DocumentError(502, "知乎返回的 PDF 解析结果不含页面。");
  const text = [];
  const figures = [];
  let figureCount = 0;
  let figureSize = 0;
  for (const [index, page] of result.pages.entries()) {
    const number = (Number.isInteger(page?.page) && page.page >= 0 ? page.page : index) + 1;
    const contents = [];
    for (const block of Array.isArray(page?.blocks) ? page.blocks : []) {
      const content = typeof block?.content === "string" ? block.content.trim() : "";
      if (content) contents.push(content);
      if (!block?.image) continue;
      figureCount += 1;
      const { media_type: mediaType, data } = block.image;
      if (
        figures.length < 5 &&
        ["image/jpeg", "image/png"].includes(mediaType) &&
        typeof data === "string" &&
        data.length > 0 &&
        figureSize + data.length <= 600_000 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(data)
      ) {
        figures.push({ page: number, mediaType, data });
        figureSize += data.length;
      }
    }
    if (contents.length) text.push(`第 ${number} 页\n${contents.join("\n\n")}`);
  }
  if (!text.length && !figures.length) throw new DocumentError(422, "这份 PDF 未提取到可读内容。");
  return { text: text.join("\n\n"), figures, figureCount };
}

async function parsePdf(bytes, secret, signal, request, pause) {
  if (!secret) throw new DocumentError(503, "请配置知乎 Access Secret 后使用 PDF 解析。");
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
    throw new DocumentError(422, "此文件不是有效的 PDF。");
  }
  const form = new FormData();
  // 无须把文件原名或用户身份传给知乎。
  form.set("file", new Blob([bytes], { type: documentTypes.pdf }), "document.pdf");
  const upload = await zhihuJson("/resources/v1/files", secret, signal, request, { method: "POST", body: form });
  if (typeof upload.file_id !== "string" || !upload.file_id) throw new DocumentError(502, "知乎未返回 PDF 文件标识。");
  let task = await zhihuJson(tasks, secret, signal, request, {
    method: "POST",
    body: JSON.stringify({ file_id: upload.file_id }),
    headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
  });
  const taskId = task.task_id;
  if (typeof taskId !== "string" || !taskId) throw new DocumentError(502, "知乎未返回解析任务标识。");
  while (task.task_status === "pending" || task.task_status === "running") {
    await pause(1500, undefined, { signal });
    task = await zhihuJson(`${tasks}/${encodeURIComponent(taskId)}`, secret, signal, request);
  }
  if (task.task_status === "failed") throw new DocumentError(422, "知乎未能解析此 PDF，请检查文件后重试。");
  if (task.task_status !== "succeeded" || !task.result?.url) {
    throw new DocumentError(502, "知乎未返回有效的解析结果。");
  }
  return readPdfBlocks(await downloadResult(task.result.url, signal, request));
}

export async function parseDocument(bytes, type, { secret, signal, request = fetch, pause = setTimeout }) {
  if (!bytes.length) throw new DocumentError(400, "文档为空。");
  let result;
  if (type === documentTypes.pdf) {
    result = await parsePdf(bytes, secret, signal, request, pause);
  } else if (type === documentTypes.docx) {
    try {
      result = { text: (await readDocxText(bytes, signal)).trim(), figures: [], figureCount: 0 };
    } catch (error) {
      if (!(error instanceof ResumeError)) throw error;
      throw new DocumentError(error.status, "无法读取此 DOCX。请检查文件，或另存为纯文本后上传。");
    }
  } else if (type === documentTypes.txt) {
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    } catch {
      throw new DocumentError(422, "请将文本文件另存为 UTF-8 后重试。");
    }
    if (!text || text.includes("\0")) throw new DocumentError(422, "文档没有可读文字。");
    result = { text, figures: [], figureCount: 0 };
  } else {
    throw new DocumentError(415, documentUnsupportedTypeMessage);
  }
  if (!result.text && !result.figures.length) throw new DocumentError(422, "文档没有可读内容。");
  return {
    ...result,
    truncated: result.text.length > documentTextLimit,
    text: result.text.slice(0, documentTextLimit),
  };
}

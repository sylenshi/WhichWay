import { open } from "node:fs/promises";

// 只留下 JSON 的结构字符，连数字、键名、中文及转义内容也不得输出。
function outline(value, at = 0) {
  const start = Math.max(0, at - 60);
  return value.slice(start, start + 160).replace(/[^{}[\]",:\\`\s]+/gu, "•");
}

export function describeOutput(text, raw, debug) {
  const value = typeof text === "string" ? text : "";
  const hasRaw = typeof raw === "string";
  const first = value.trimStart()[0];
  return {
    visibleChars: value.length,
    shape: !first ? "empty" : ({ "{": "object", "[": "array", "`": "fence", '"': "string" }[first] || "other"),
    rawAvailable: hasRaw,
    ...(hasRaw && { rawChars: raw.length, matchesRaw: value === raw }),
    ...(debug && { sdkShape: outline(value), ...(hasRaw && { rawShape: outline(raw) }) }),
  };
}

export function syntaxDetails(error, value, debug) {
  const message = error.message;
  const match = message.match(/at position (\d+) \(line/);
  let offset = match ? Number(match[1]) : /end of JSON|unterminated/i.test(message) ? value.length : undefined;
  // V8 的 Unexpected token 错误有时只给字符。仅在位置唯一时推断。
  const token = message.match(/^Unexpected token '(.)',/u)?.[1];
  if (offset === undefined && token && value.includes(token) && value.indexOf(token) === value.lastIndexOf(token))
    offset = value.indexOf(token);
  const syntax = !value.trim() ? "empty" : /after JSON/i.test(message) ? "trailing" :
    /unterminated|end of JSON/i.test(message) ? "incomplete" :
    /escape|control character/i.test(message) ? "escape" : "invalid";
  return { syntax, offset, ...(debug && { errorShape: outline(value, offset) }) };
}

const allowed = new Set(("time event trigger revision formed round outcome reason durationMs stage tier model effort " +
  "inputTokens outputTokens reasoningTokens maxOutputTokens finishReason steps httpStatus mode provider tool count " +
  "errorType syntax offset visibleChars rawChars rawAvailable matchesRaw shape toolChoice toolCalls format " +
  "hasDraft sourceCount citedCount priorSources normalizedCopilot fenced").split(" "));

export function groupTraces(content) {
  const groups = new Map();
  for (const line of content.split("\n")) {
    if (!line.startsWith("{")) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (typeof entry.id !== "string" || !/^[a-f0-9-]{8,36}$/i.test(entry.id) || typeof entry.event !== "string") continue;
    const safe = Object.fromEntries(Object.entries(entry).filter(([key, value]) =>
      allowed.has(key) && (typeof value === "boolean" || typeof value === "number" ||
        (typeof value === "string" && /^[\w.:+/-]{1,90}$/.test(value)))));
    if (!safe.event) continue;
    if (Array.isArray(entry.issues)) safe.issues = entry.issues.slice(0, 5).map((issue) =>
      [issue?.path?.join?.("."), issue?.code].filter((item) => /^[\w.]{1,90}$/.test(item)).join(" "));
    if (!groups.has(entry.id)) groups.set(entry.id, []);
    groups.get(entry.id).push(safe);
  }
  return [...groups].reverse().slice(0, 100).map(([id, events]) => ({ id, events }));
}

export async function recentTraces() {
  let handle;
  try {
    handle = await open(new URL("../../../logs/orchestrate.log", import.meta.url), "r");
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(Math.min(size, 2 * 1024 * 1024));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, size - buffer.length);
    return groupTraces(buffer.toString("utf8", 0, bytesRead));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  } finally {
    await handle?.close();
  }
}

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

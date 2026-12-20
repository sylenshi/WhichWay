import { AsyncLocalStorage } from "node:async_hooks";

const privateLines = new AsyncLocalStorage();
const contact =
  /[\w.+-]{1,100}@[\w.-]+\.[a-z]{2,}|(?<!\d)\d{17}[\dx](?!\d)|(?<!\d)(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)|(?<!\d)0\d{2,3}[- ]?\d{7,8}(?!\d)|(?:微信号?|手机号?|电话|学号|身份证号?|证件号|住址|家庭地址|姓名|QQ|WeChat|Tel|Name)\s*[:：]\s*[^，,；;\n]+/giu;

export function redactPersonal(text) {
  return text.replace(contact, "【已隐藏】");
}

const compact = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\d]/gu, "");
export function withPrivateMemory(request, run) {
  const lines = request.workspace?.memoryContext?.entries.map((entry) => entry.text) || [];
  const legacy = request.personalMemory?.split("\n").filter((line) => line.startsWith("- ")) || [];
  return privateLines.run(
    [...lines, ...legacy].map(compact).filter((s) => s.length >= 4),
    run,
  );
}

// Apply the same boundary to planned queries and direct tool calls, before ranking or network I/O.
export function publicQuery(text) {
  if (!text) return true;
  if (redactPersonal(text) !== text || /身份证|手机号|家庭住址|微信号|学号/.test(text)) return false;
  const lines = privateLines.getStore();
  if (!lines?.length) return true;
  if (/我的|本人|私人|简历原文/.test(text)) return false;
  const query = compact(text);
  if (lines.some((line) => query.includes(line))) return false;
  const numbers = text.match(/\d+(?:\.\d+)?(?:分钟|小时|元|万|岁|公里|%)/g) || [];
  if (numbers.some((n) => lines.some((line) => line.includes(compact(n))))) return false;
  for (let i = 0; i + 8 <= query.length; i++) {
    const phrase = query.slice(i, i + 8);
    if (lines.some((line) => line.includes(phrase))) return false;
  }
  return true;
}

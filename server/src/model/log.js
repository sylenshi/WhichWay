import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const file = path.join(root, "logs", "orchestrate.log");

// 日志只保留最新的若干行，避免文件无限增长。超过 keep + slack 时重写一次，而不是每行都重写。
const keepLogEntries = 1000;
const trimLogSlack = 500;
let entries = null;

export function countLogEntries(content) {
  return content ? content.split("\n").length - 1 : 0;
}

export function trimLogLines(content, keep = keepLogEntries) {
  const lines = content.split("\n");
  return (lines.length > keep + 1 ? lines.slice(-keep - 1) : lines).join("\n");
}

export function resetLog() {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
    entries = 0;
  } catch (error) {
    console.error(`log reset failed: ${error?.message || error}`);
  }
}

export const turnLog = new AsyncLocalStorage();

export function logEvent(entry) {
  const fields = { ...turnLog.getStore(), ...entry };
  // 上游错误消息可能带原文、请求头或模型输出。
  delete fields.detail;
  const line = JSON.stringify({ time: new Date().toISOString(), ...fields });
  console.log(line);
  if (process.env.NODE_TEST_CONTEXT) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${line}\n`);
    entries = (entries ?? countLogEntries(fs.readFileSync(file, "utf8"))) + 1;
    if (entries > keepLogEntries + trimLogSlack) {
      fs.writeFileSync(file, trimLogLines(fs.readFileSync(file, "utf8")));
      entries = keepLogEntries;
    }
  } catch (error) {
    console.error(`log write failed: ${error?.message || error}`);
  }
}

export const logPath = "logs/orchestrate.log";

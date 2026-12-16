import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const file = path.join(root, "logs", "orchestrate.log");

export function resetLog() {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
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
  } catch (error) {
    console.error(`log write failed: ${error?.message || error}`);
  }
}

export const logPath = "logs/orchestrate.log";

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
  const line = JSON.stringify({ time: new Date().toISOString(), ...turnLog.getStore(), ...entry });
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${line}\n`);
  } catch (error) {
    console.error(`log write failed: ${error?.message || error}`);
  }
}

export const logPath = "logs/orchestrate.log";

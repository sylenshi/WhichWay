import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function loadEnv() {
  const file = path.join(root, ".env");
  const text = fs.readFileSync(file, "utf8");
  const env = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;
    env[trimmed.slice(0, index)] = trimmed.slice(index + 1);
  }
  const raw = env.WHICHWAY_AI_BASE_URL || "";
  const baseURL = raw.replace(/\/chat\/completions\/?$/, "");
  return {
    baseURL,
    chatURL: raw.includes("/chat/completions") ? raw : `${baseURL.replace(/\/$/, "")}/chat/completions`,
    model: env.WHICHWAY_AI_MODEL,
    apiKey: env.WHICHWAY_AI_API_KEY,
    reasoningEffort: (env.WHICHWAY_AI_REASONING_EFFORT || "low").trim().toLowerCase(),
    zhihuAccessSecret: process.env.ZHIHU_ACCESS_SECRET?.trim() || parseEnv(text).ZHIHU_ACCESS_SECRET?.trim(),
  };
}

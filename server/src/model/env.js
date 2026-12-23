import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function loadEnv() {
  return resolveEnv(parseEnv(fs.readFileSync(path.join(root, ".env"), "utf8")), process.env);
}

export function resolveEnv(file, runtime = {}) {
  const key = (name) => runtime[name]?.trim() || file[name]?.trim();
  function profile(prefix, defaults, effort, tier) {
    const raw = key(prefix + "BASE_URL") || defaults?.baseURL || "";
    const baseURL = raw.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
    const apiKey = key(prefix + "API_KEY") || (baseURL === defaults?.baseURL ? defaults.apiKey : undefined);
    if (defaults && baseURL !== defaults.baseURL && !apiKey)
      throw new Error(prefix + "API_KEY is required for a different endpoint");
    const reasoningEffort = (key(prefix + "REASONING_EFFORT") || effort).toLowerCase();
    if (!["off", "low", "medium", "high", "xhigh", "max"].includes(reasoningEffort))
      throw new Error("Invalid " + prefix + "REASONING_EFFORT");
    return {
      tier,
      baseURL,
      chatURL: baseURL + "/chat/completions",
      apiKey,
      model: key(prefix + "MODEL") || defaults?.model,
      reasoningEffort,
    };
  }
  const standard = profile("WHICHWAY_AI_", null, "low", "standard");
  const profiles = {
    standard,
    light: profile("WHICHWAY_AI_LIGHT_", standard, "low", "light"),
    strong: profile("WHICHWAY_AI_STRONG_", standard, "high", "strong"),
  };
  return {
    ...standard,
    debugJson: key("WHICHWAY_DEBUG_JSON") === "1",
    profiles,
    zhihuAccessSecret: key("ZHIHU_ACCESS_SECRET"),
    searchKeys: {
      doubao: key("ARK_DOUBAO_SEARCH_API_KEY"),
      yuanbao: key("TENCENTCLOUD_WSA_APIKEY"),
      stepfun: key("STEPFUN_API_KEY"),
    },
  };
}

export function modelFor(env, tier) {
  return env.profiles ? { ...env, ...env.profiles[tier] } : env;
}

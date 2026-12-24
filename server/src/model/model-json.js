import { describeOutput, syntaxDetails } from "./diagnostics.js";
import { logEvent } from "./log.js";
import { timeInstructions } from "./time.js";
import { chargeModelCall } from "../billing/index.js";
import { z } from "zod";

export function outputLimit(requested) {
  return Number.isSafeInteger(requested) && requested > 4096 ? requested : 4096;
}

// 两种模型调用方式均使用当前任务所选档位的思考强度。
function reasoningEffortOf(env) {
  return (
    String(env.reasoningEffort || "low")
      .trim()
      .toLowerCase() || "low"
  );
}

// 直接 fetch 时写进请求体的字段。
export function modelThinking(env) {
  const effort = reasoningEffortOf(env);
  return effort === "off" ? { thinking: { type: "disabled" } } : { reasoning_effort: effort };
}

// Mastra 的 custom provider 只认驼峰 reasoningEffort，由它换成 reasoning_effort；thinking 关闭时它会丢掉这个值。
export function modelProviderOptions(env) {
  const effort = reasoningEffortOf(env);
  return { custom: effort === "off" ? { thinking: { type: "disabled" } } : { reasoningEffort: effort } };
}

export async function generateModelJson(env, instructions, schema, input, signal, maxOutputTokens) {
  const start = Date.now();
  let outcome = "ok";
  const stats = { format: "json_object", maxOutputTokens: outputLimit(maxOutputTokens) };
  try {
    return await sendJson(env, instructions, schema, input, signal, stats);
  } catch (error) {
    outcome = signal?.aborted ? signal.reason?.name || "aborted" : error.name;
    if (error instanceof z.ZodError)
      stats.issues = error.issues.slice(0, 5).map(({ path, code }) => ({ path, code }));
    throw error;
  } finally {
    logEvent({
      event: "model-call",
      tier: env.tier,
      model: env.model,
      effort: env.reasoningEffort,
      outcome,
      ...stats,
      durationMs: Date.now() - start,
    });
  }
}

async function sendJson(env, instructions, schema, input, signal, stats) {
  const response = await fetch(env.chatURL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.model,
      ...modelThinking(env),
      max_tokens: stats.maxOutputTokens,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${instructions}\n${timeInstructions()}\n必须符合以下 JSON Schema：${JSON.stringify(z.toJSONSchema(schema))}`,
        },
        { role: "user", content: JSON.stringify(input) },
      ],
    }),
    signal,
  });
  stats.httpStatus = response.status;
  if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
  stats.stage = "http-json";
  const data = await response.json();
  await chargeModelCall(
    env.tier,
    {
      input: data.usage?.prompt_tokens,
      cached: data.usage?.prompt_tokens_details?.cached_tokens,
      output: data.usage?.completion_tokens,
    },
    { model: env.model },
  );
  const content = data.choices?.[0]?.message?.content;
  stats.finishReason = data.choices?.[0]?.finish_reason;
  Object.assign(stats, describeOutput(content, content, env.debugJson));
  stats.stage = "content";
  stats.inputTokens = data.usage?.prompt_tokens;
  stats.reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens;
  stats.outputTokens = data.usage?.completion_tokens;
  if (typeof content !== "string") throw new Error("Model did not return JSON");
  return parseModelJson(content, schema, stats, env.debugJson);
}

export function parseModelJson(content, schema, stats = {}, debug = false) {
  const raw = content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  stats.stage = "json";
  stats.fenced = raw !== content.trim();
  let value;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    Object.assign(stats, syntaxDetails(error, raw, debug));
    throw error;
  }
  stats.stage = "schema";
  if (schema.shape?.copilot && typeof value?.text === "string" && value.copilot == null)
    value.copilot = { text: value.text, sourceIds: value.sourceIds };
  if (schema.shape?.copilot && typeof value?.copilot === "string" && value.copilot.trim()) {
    value.copilot = { text: value.copilot.trim() };
    stats.normalizedCopilot = true;
  }
  if (schema.shape?.copilot && value?.copilot?.sourceIds === null) delete value.copilot.sourceIds;
  const result = schema.parse(value);
  stats.stage = "complete";
  return result;
}

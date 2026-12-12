import { z } from "zod";

// 思考强度只在这里配置：low（默认）、medium、high，off 关闭思考。改 .env 的 WHICHWAY_AI_REASONING_EFFORT，四处模型调用一起生效。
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
  const response = await fetch(env.chatURL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.model,
      ...modelThinking(env),
      temperature: 0.2,
      max_tokens: maxOutputTokens,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${instructions}\n必须符合以下 JSON Schema：${JSON.stringify(z.toJSONSchema(schema))}`,
        },
        { role: "user", content: JSON.stringify(input) },
      ],
    }),
    signal,
  });
  if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("Model did not return JSON");
  return schema.parse(JSON.parse(content));
}

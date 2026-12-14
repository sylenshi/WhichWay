import { loadEnv } from "./model/env.js";
import { modelThinking, outputLimit } from "./model/model-json.js";

const env = loadEnv();
try {
  const response = await fetch(env.chatURL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.model,
      ...modelThinking(env),
      max_tokens: outputLimit(),
      messages: [{ role: "user", content: "只回复一个词：通" }],
    }),
  });
  const text = await response.text();
  console.log(
    JSON.stringify(
      {
        url: env.chatURL,
        model: env.model,
        effort: env.reasoningEffort,
        status: response.status,
        body: text.slice(0, 500),
      },
      null,
      2,
    ),
  );
  if (!response.ok) process.exitCode = 1;
} catch (error) {
  const cause = error?.cause;
  console.log(
    JSON.stringify(
      {
        url: env.chatURL,
        model: env.model,
        error: cause?.code || error.message,
        hostname: cause?.hostname || null,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}

import { ORCHESTRATE_TIMEOUT_MS, orchestrate } from "./orchestration/index.js";
import { requestSchema } from "./model/schema.js";

const request = requestSchema.parse({
  revision: "1",
  trigger: {
    type: "chat",
    text: "大三下，在读研和直接秋招之间犹豫。绩点 3.5，家里能支持一年学费，但这学期每周只能实习三天。",
    context: null,
  },
  workspace: {
    title: "新的长程决策",
    goal: "",
    formed: false,
    nodeTitle: "",
    nodes: [],
    candidates: [],
    criteria: [],
    cells: [],
    card: null,
    chat: [
      { who: "ai", text: "说说你接下来几个月面临的分岔口。你现在在比较哪几条路，哪一件最让你拿不准？" },
      {
        who: "you",
        text: "大三下，在读研和直接秋招之间犹豫。绩点 3.5，家里能支持一年学费，但这学期每周只能实习三天。",
      },
    ],
  },
});

try {
  const result = await orchestrate(request, AbortSignal.timeout(ORCHESTRATE_TIMEOUT_MS));
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error?.name || "error");
  process.exitCode = 1;
}

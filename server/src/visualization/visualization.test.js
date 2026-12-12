import assert from "node:assert/strict";
import test from "node:test";
import { createVisualizationTools, visualizationSnapshot } from "./index.js";

const snapshot = {
  candidates: [{ id: "train" }, { id: "car" }],
  criteria: [{ id: "cost" }, { id: "time" }],
  cells: [
    { candidateId: "train", criterionId: "cost", summary: "350 元", status: "满足" },
    { candidateId: "car", criterionId: "time", summary: "30 分钟", status: "满足" },
  ],
};

test("rendering requires guidelines and two valid dimensions for an interactive chart", async () => {
  const { tools, getWidget } = createVisualizationTools(snapshot);
  const widget = {
    module: "chart",
    mode: "interactive",
    title: "通勤取舍",
    reason: "切换花费和时间。",
    criterionIds: ["cost", "time"],
  };
  assert.equal((await tools.show_widget.execute(widget)).ok, false);
  await tools.widget_guidelines.execute({ module: "chart" });
  assert.equal((await tools.show_widget.execute({ ...widget, criterionIds: ["cost", "cost"] })).ok, false);
  assert.equal((await tools.show_widget.execute({ ...widget, criterionIds: ["cost", "unknown"] })).ok, false);
  assert.equal(getWidget(), null);
  assert.equal((await tools.show_widget.execute(widget)).ok, true);
  assert.deepEqual(getWidget(), widget);
});

test("a static diagram accepts existing cell references and rejects invented ones", async () => {
  const { tools, getWidget } = createVisualizationTools(snapshot);
  await tools.widget_guidelines.execute({ module: "diagram" });
  const widget = {
    module: "diagram",
    mode: "static",
    title: "通勤核对顺序",
    reason: "先估成本，再试行。",
    steps: [{ label: "估算成本", reference: { candidateId: "train", criterionId: "time" } }, { label: "实地试行" }],
  };
  assert.equal((await tools.show_widget.execute(widget)).ok, false);
  widget.steps[0].reference.criterionId = "cost";
  assert.equal((await tools.show_widget.execute(widget)).ok, true);
  assert.deepEqual(getWidget(), widget);
});

test("visualization sees the table as updated by this turn", () => {
  const proposals = [
    { addCriterion: { id: "walk" } },
    { candidateId: "train", criterionId: "walk", summary: "步行 8 分钟", status: "满足" },
    { candidateId: "train", criterionId: "cost", summary: "360 元", status: "满足" },
  ];
  const next = visualizationSnapshot(snapshot, { tableProposals: proposals });
  assert.equal(next.criteria.at(-1).id, "walk");
  assert.equal(next.cells.find(({ criterionId }) => criterionId === "cost").summary, "360 元");
  assert.equal(next.cells.find(({ criterionId }) => criterionId === "walk").summary, "步行 8 分钟");
  assert.equal(snapshot.cells[0].summary, "350 元");
});

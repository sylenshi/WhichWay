import test from "node:test";
import assert from "node:assert/strict";
import { freshDemoState, initialState, loadState, productState, reducer, storageKey } from "../state/index.js";
import { decisionGraphLayout, activeLineageIds } from "./decision-history.js";

const active = (state) => state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId);
const send = (state, type, payload) => reducer(state, { type, payload });
const start = (scenario) => {
  const state = freshDemoState();
  return {
    ...state,
    activeWorkspaceId: state.workspaces.find((workspace) => workspace.demoScenario === scenario).id,
  };
};
const discuss = (state, text) => send(state, "SEND_CHAT", text);
const acceptLast = (state) => {
  const insight = active(state).chat.at(-1)?.insight;
  assert.ok(insight, "the scenario should propose a reviewable update");
  assert.equal(insight.status, "待确认");
  return send(state, "ACCEPT_INSIGHT", insight.id);
};

test("the product opens on a new decision, with a read-only conversation and the AI-product decision as showcases", () => {
  const state = productState();
  assert.equal(state.activeWorkspaceId, "ws-live");
  assert.equal(state.workspaces.filter((workspace) => workspace.showcase).length, 2);
  assert.equal(state.workspaces[0].showcase, "conversation");
  assert.equal(state.workspaces[0].title, "升学规划");
  const opening = state.workspaces[0].chat;
  assert.equal(opening.filter(m => m.who === "you").length, 4);
  assert.equal(opening.at(-1).insight.status, "待确认");
  assert.equal(state.workspaces[0].formed, false);
  assert.equal(state.workspaces[1].showcase, "decision");
  assert.equal(state.workspaces[1].title, "求职规划");
  assert.ok(state.workspaces[1].decisionNodes.length >= 4);
  const viewing = { ...state, activeWorkspaceId: state.workspaces[0].id };
  const blocked = send(viewing, "SEND_CHAT", "还想再改一句");
  assert.deepEqual(active(blocked).chat, opening);
});

test("the three long-horizon demos span cold start, 8-month grad application (question phase), and 9-month job hunt (final choice)", () => {
  const state = freshDemoState();
  assert.deepEqual(
    state.workspaces.map((workspace) => workspace.decisionNodes.length),
    [0, 3, 4],
  );
  assert.deepEqual(
    state.workspaces.map((workspace) => workspace.formed),
    [false, true, true],
  );
  assert.deepEqual(
    state.workspaces.map((workspace) => (workspace.pendingQuestions || []).length),
    [0, 2, 0],
  );
  // Default landing workspace is ws-grad so users immediately see the clean single-card view
  assert.equal(state.activeWorkspaceId, "ws-grad");
  for (const workspace of state.workspaces) {
    assert.equal(workspace.decision, null);
    for (const node of workspace.decisionNodes) {
      assert.ok(node.snapshot.question);
      assert.ok(node.snapshot.decision?.choiceId);
      assert.ok(node.snapshot.candidates.length >= 2);
      assert.ok(node.snapshot.criteria.length > 0);
      assert.ok(Object.keys(node.snapshot.cells).length >= 2);
    }
  }
});

test("cold 12-month journey forms spring step, answers time window card, and advances to July/September fork", () => {
  let state = start("cold");
  const text = "我想冲互联网 AI 产品岗，这学期课少每周能实习 4 天；如果申港硕不想花几万找中介。";
  state = discuss(state, text);
  assert.equal(active(state).chat.at(-1).insight.crystallize, "cold-explore");
  state = acceptLast(state);

  let workspace = active(state);
  assert.equal(workspace.formed, true);
  assert.equal(workspace.pendingQuestions.length, 1);

  // Answer the single cloze question first
  const step = workspace.pendingQuestions[0];
  state = send(state, "ANSWER_CLOZE_STEP", {
    stepId: step.id,
    value: step.presets[0].value,
  });
  workspace = active(state);
  assert.equal(workspace.pendingQuestions.length, 0);
  assert.ok(workspace.rules?.timeBoundary);

  // Confirm spring main direction -> advances automatically to autumn fork
  state = send(state, "MAKE_DECISION", {
    choiceId: "spring-intern-first",
    rationale: "优先攒产品项目经历",
  });
  workspace = active(state);
  assert.equal(workspace.decisionNodes.length, 1);
  assert.match(workspace.decisionNodes[0].title, /^3月 · /);
  assert.equal(workspace.decision, null);
  assert.equal(workspace.demoStage, "cold-autumn-fork");
  assert.equal(workspace.pendingQuestions.length, 1);

  // Fill July review step -> updates comparison cell
  const julyStep = workspace.pendingQuestions[0];
  state = send(state, "ANSWER_CLOZE_STEP", {
    stepId: julyStep.id,
    value: julyStep.presets[0].value,
  });
  workspace = active(state);
  assert.equal(workspace.pendingQuestions.length, 0);
  assert.equal(workspace.cells["autumn-job-main"]["resume-ready"].status, "满足");
});

test("8-month grad school demo answers single cloze cards one by one, enforces 35w budget redline, and records November decision", () => {
  let state = start("thesis");
  assert.equal(active(state).pendingQuestions.length, 2);

  // Step 1: Deadline check
  const q1 = active(state).pendingQuestions[0];
  state = send(state, "ANSWER_CLOZE_STEP", {
    stepId: q1.id,
    value: q1.presets[0].value,
  });
  assert.equal(active(state).pendingQuestions.length, 1);
  assert.equal(active(state).cells["opt-lock-cityu"].window.status, "部分满足");

  // Step 2: Sunk deposit exceeds 35w redline -> marks opt-lock-cityu redline cell 不满足
  const q2 = active(state).pendingQuestions[0];
  state = send(state, "ANSWER_CLOZE_STEP", {
    stepId: q2.id,
    value: q2.presets[0].value,
  });
  assert.equal(active(state).pendingQuestions.length, 0);
  assert.equal(active(state).cells["opt-lock-cityu"]["budget-fit"].status, "不满足");

  // Choosing the option that violates the 35w redline is blocked
  const blockedAttempt = send(state, "MAKE_DECISION", { choiceId: "opt-lock-cityu" });
  assert.equal(active(blockedAttempt).decision, null);

  // Choosing the budget-safe option succeeds and logs the 4th milestone node
  state = send(state, "MAKE_DECISION", {
    choiceId: "opt-wait-cuhk",
    rationale: "严守35万预算，等港中文首轮结果并补申港理工",
  });
  const workspace = active(state);
  assert.equal(workspace.decisionNodes.length, 4);
  assert.equal(workspace.decision.choiceId, "opt-wait-cuhk");
  assert.match(workspace.decisionNodes[3].title, /^11月 · /);
});

test("9-month AI PM job hunt preserves muted summer branch, blocks sub-32w offer, and confirms final offer", () => {
  let state = start("intern");
  const workspace0 = active(state);
  assert.equal(workspace0.decisionNodes.length, 4);
  assert.equal(workspace0.decisionNodes[1].muted, true);
  assert.equal(workspace0.decisionNodes[2].parentId, workspace0.decisionNodes[0].id);

  // Sub-32w blocked offer cannot be selected
  const rejected = send(state, "MAKE_DECISION", { choiceId: "offer-lanzhou" });
  assert.equal(active(rejected).decision, null);

  // Chat insight updates cell after confirmation
  state = discuss(state, "蔚蓝HR刚刚电话说可以加薪到总包38万！");
  state = acceptLast(state);
  assert.match(active(state).cells["offer-weilan"].comp.summary, /38万/);

  // Final sign-off
  state = send(state, "MAKE_DECISION", {
    choiceId: "offer-weilan",
    rationale: "",
  });
  const workspace = active(state);
  assert.equal(workspace.decisionNodes.length, 5);
  assert.equal(workspace.decision.choiceId, "offer-weilan");
  assert.equal(workspace.stage, "commit");
});

test("loading legacy v8 storage retains user work and prepends v9 long-horizon demos only once", () => {
  const legacy = structuredClone(initialState);
  const custom = legacy.workspaces.find((workspace) => workspace.id === "ws-thesis");
  custom.title = "我的真实论文记录，不应被新版示例覆盖";
  custom.cells["dir-rec"].data.text = "我自己核实的数据进度";
  legacy.activeWorkspaceId = custom.id;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved = legacy;
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem(key) {
          assert.equal(key, storageKey);
          return JSON.stringify(saved);
        },
      },
    });
    const reloaded = loadState();
    const retained = reloaded.workspaces.find((workspace) => workspace.id === custom.id);
    assert.equal(retained.title, custom.title);
    assert.deepEqual(retained.cells, custom.cells);
    const fresh = reloaded.workspaces.filter((workspace) => workspace.demoVersion === 3);
    assert.equal(fresh.length, 3);
    saved = reloaded;
    const again = loadState();
    const still = again.workspaces.find((workspace) => workspace.id === custom.id);
    assert.equal(still.title, custom.title);
    assert.equal(again.workspaces.filter((workspace) => workspace.showcase).length, 2);
    assert.equal(
      again.workspaces.some((workspace) => workspace.id === "ws-grad"),
      false,
    );
    assert.equal(
      again.workspaces.some((workspace) => workspace.id === "ws-cold"),
      false,
    );
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test("revising historical choice and cloze nodes preserves stage month, deduplicates sibling branches, and stashes drafts", () => {
  let state = start("intern");

  // 1. Revise March root choice (job-n1) -> creates sibling root at parentId=null stamped 3月, stashes 11月 draft
  state = send(state, "REVISE_NODE_CHOICE", {
    nodeId: "job-n1",
    choiceId: "backend",
    rationale: "尝试传统Java后端春招路线",
  });
  const afterMarchBranch = active(state);
  assert.equal(afterMarchBranch.decisionNodes.length, 5);
  const backendRoot = afterMarchBranch.decisionNodes[4];
  assert.equal(backendRoot.parentId, null);
  assert.equal(backendRoot.title, "3月 · 传统后端开发");
  assert.equal(afterMarchBranch.activeStepLabel, "5月 · 后端暑期实习选择");
  assert.ok(afterMarchBranch.branchDrafts?.["job-n4"], "original 11月 draft is stashed");

  // 2. Re-selecting the exact same sibling choice switches cleanly without duplicating nodes
  const deduped = active(
    send(state, "REVISE_NODE_CHOICE", {
      nodeId: "job-n1",
      choiceId: "backend",
    }),
  );
  assert.equal(deduped.decisionNodes.length, 5);

  // 3. Revise August cloze boundary (job-n3: 32w -> 25w) -> creates 8月 sibling at parentId=job-n1 and unlocks 26.6w offer
  const augSnap = afterMarchBranch.decisionNodes.find((n) => n.id === "job-n3").snapshot;
  const relaxPreset = augSnap.cardSnapshot.presets[0];
  state = send(state, "REVISE_NODE_CLOZE", {
    nodeId: "job-n3",
    value: relaxPreset.value,
  });
  const afterAugBranch = active(state);
  assert.equal(afterAugBranch.decisionNodes.length, 6);
  const augBranchNode = afterAugBranch.decisionNodes[5];
  assert.equal(augBranchNode.parentId, "job-n1");
  assert.match(augBranchNode.title, /^8月 · /);
  const lanzhou = afterAugBranch.candidates.find((c) => c.id === "offer-lanzhou");
  assert.equal(lanzhou.blocked, false);
  assert.equal(afterAugBranch.cells["offer-lanzhou"].comp.status, "满足");

  // 4. Switching back to stashed 11月 draft restores original 32w finals while stashing 25w & backend drafts
  state = send(state, "ACTIVATE_BRANCH_DRAFT", { baseNodeId: "job-n4" });
  const restored = active(state);
  assert.equal(restored.draftBaseId, "job-n4");
  assert.equal(restored.activeStepLabel, "11月 · 秋招终选签约");
  assert.equal(restored.candidates.find((c) => c.id === "offer-lanzhou").blocked, true);

  // 5. Hierarchical Git swimlane layout aligns sibling stages by depth column and isolates active lineage
  const laidOut = decisionGraphLayout(restored.decisionNodes);
  const byId = Object.fromEntries(laidOut.map((n) => [n.id, n]));
  assert.equal(byId["job-n1"].col, 0);
  assert.equal(byId[backendRoot.id].col, 0);
  assert.equal(byId["job-n1"].x, byId[backendRoot.id].x);
  assert.notEqual(byId["job-n1"].lane, byId[backendRoot.id].lane);
  assert.equal(byId["job-n2"].x, byId["job-n3"].x);
  assert.equal(byId["job-n3"].x, byId[augBranchNode.id].x);

  const lineage = activeLineageIds(laidOut, "job-n4");
  assert.deepEqual([...lineage], ["job-n4", "job-n3", "job-n1"]);
  assert.equal(lineage.has(backendRoot.id), false);
  assert.equal(lineage.has(augBranchNode.id), false);
});

test("free-form answers retain user wording without silently marking unknown facts satisfied", () => {
  let state = start("thesis");
  const step = active(state).pendingQuestions[0];
  const answer = "招生办还没有答复，我目前不确定截止时间";
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: step.id, value: answer });
  const workspace = active(state);
  assert.equal(workspace.pendingQuestions.length, 1);
  assert.equal(workspace.cells["opt-lock-cityu"].window.text, answer);
  assert.equal(workspace.cells["opt-lock-cityu"].window.status, "待核实");
  assert.equal(workspace.sources.at(-1).text, answer);
});

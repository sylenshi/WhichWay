import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { initialState, freshDemoState, productState, reducer } from "./state/index.js";
import { workspaceAtDecision } from "./lib/decision-history.js";
import { expertCategories, experts, getExpert, getIndividualExpert } from "../../shared/experts.mjs";

let server,
  App,
  ArenaWorkbench,
  DecisionSheet,
  Companion,
  Icebreaker,
  CellDetails,
  DecisionBoard,
  DecisionComparison,
  SourceLibrary,
  ReferencePicker,
  SingleDecisionCard,
  ExpertsPage;
before(async () => {
  server = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  ({ default: App } = await server.ssrLoadModule("/src/app/App.jsx"));
  ({ ArenaWorkbench } = await server.ssrLoadModule("/src/decision/ArenaWorkbench.jsx"));
  ({ DecisionSheet } = await server.ssrLoadModule("/src/decision/DecisionSheet.jsx"));
  ({ Companion } = await server.ssrLoadModule("/src/chat/Companion.jsx"));
  ({ Icebreaker } = await server.ssrLoadModule("/src/chat/Icebreaker.jsx"));
  ({ CellDetails, ReferencePicker } = await server.ssrLoadModule("/src/cells/CellDetails.jsx"));
  ({ SourceLibrary } = await server.ssrLoadModule("/src/documents/SourceLibrary.jsx"));
  ({ DecisionBoard, DecisionComparison } = await server.ssrLoadModule("/src/decision/DecisionBoard.jsx"));
  ({ SingleDecisionCard } = await server.ssrLoadModule("/src/decision/CoachingWorkbench.jsx"));
  ({ ExpertsPage } = await server.ssrLoadModule("/src/pages/ExpertsPage.jsx"));
});
after(async () => {
  await server?.close();
});
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
const propsFor = (workspace) => ({
  workspace,
  selection: {
    candidateId: workspace.candidates[0].id,
    criterionId: workspace.criteria[0].id,
  },
  send() {},
  onSelect() {},
  onClearSelection() {},
  onCloseRight() {},
});

for (const workspace of initialState.workspaces.filter((w) => w.formed)) {
  test(`${workspace.id}: choice phase shows one single-card and defaults to the chart`, () => {
    const html = render(DecisionSheet, propsFor(workspace));
    assert.equal((html.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
    const pathClass = workspace.id === "ws-intern" ? "tradeoff-map-path" : "tradeoff-option";
    assert.equal((html.match(new RegExp(`class="${pathClass}"`, "g")) || []).length, workspace.candidates.length);
    assert.match(html, /aria-pressed="true"[^>]*>[^<]*<svg[^]*?<\/svg> 取舍图/);
    assert.ok(!html.includes("arena-workbench compact-matrix"));
    assert.ok(html.includes("暂无决策记录"));
    assert.ok(!html.includes(">决策演进<"));
    assert.ok(!html.includes("hgit-title-group"));
    assert.ok(!html.includes("candidate-manager"));
    assert.ok(!html.includes("secondary-toggle-btn"));
    for (const removed of [
      "baseline-bar",
      "focus-deck",
      "focus-mode-tabs",
      "cloze-sentence-box",
      "smart-diagnostics",
      "copilot-intent-pills",
      "page-lead",
      "decision-constraint",
      "cell-hover-card",
    ]) {
      assert.ok(!html.includes(removed), `must not render ${removed}`);
    }
    const fullText = workspace.cells[workspace.candidates[0].id][workspace.criteria[0].id].text;
    assert.ok(!html.includes(fullText), "full explanation belongs in the inspector");
  });

  test(`${workspace.id}: comparison notes belong in the reference details while the side panel only renders Copilot`, () => {
    const props = propsFor(workspace);
    const detail = render(CellDetails, props);
    const cell = workspace.cells[props.selection.candidateId][props.selection.criterionId];
    assert.ok(detail.includes(cell.text));
    assert.ok(!detail.includes("condition-status"));
    assert.ok(!detail.includes("project-chat-compose"));
    const copilot = render(Companion, props);
    assert.ok(copilot.includes("project-chat-compose"));
    assert.ok(copilot.includes("cabin-composer"));
    assert.ok(!copilot.includes("clean-compose"));
    assert.ok(!copilot.includes("editorial-inspector"));
    assert.ok(!copilot.includes("smart-diagnostics"));
    assert.ok(!copilot.includes("copilot-intent-pills"));
    assert.ok(!copilot.includes("detail-tab"));
    assert.ok(!copilot.includes('role="tablist"'));
    assert.ok(!copilot.includes("引用详情"));
    const chart = render(DecisionSheet, props);
    assert.ok(chart.includes("方案对照"));
    assert.ok(chart.includes("取舍图"));
    const table = render(ArenaWorkbench, props);
    assert.ok(!table.includes("tradeoff-grid"));
    assert.equal(
      (table.match(/aria-haspopup="dialog"/g) || []).length,
      workspace.candidates.length * workspace.criteria.length,
    );
  });
}

test("comparison board stays expanded through question-answering and final choice phases", () => {
  let state = freshDemoState();
  const grad = state.workspaces.find((w) => w.id === "ws-grad");
  const html = render(DecisionSheet, propsFor(grad));

  // Strictly 1 card on screen
  assert.equal((html.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
  assert.ok(html.includes("港城大这笔 5 万港币留位费最晚哪天截止？"));
  assert.ok(html.includes("cloze-progress"));
  assert.ok(html.includes("1 / 2"));
  assert.ok(html.includes("下一步"));
  assert.ok(!html.includes("上一题"));
  assert.ok(!html.includes("下一题"));
  assert.ok(!html.includes("暂时跳过"));
  assert.ok(!html.includes("核实截止窗口"));
  assert.ok(!html.includes("方案对照表"));
  assert.ok(!html.includes("tier-pill"));
  assert.ok(!html.includes("matrix-collapse-btn"));
  assert.ok(!html.includes("展开查看方案对照表"));
  assert.ok(html.includes("tradeoff-grid"));
  assert.equal((html.match(/class="tradeoff-option"/g) || []).length, grad.candidates.length);

  // The same board remains present after moving from questions to a decision.
  state = reducer(state, { type: "SKIP_CLOZE_STEP" });
  state = reducer(state, { type: "SKIP_CLOZE_STEP" });
  const choiceWorkspace = state.workspaces.find((w) => w.id === "ws-grad");
  const choiceHtml = render(DecisionSheet, propsFor(choiceWorkspace));
  assert.equal((choiceHtml.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
  assert.ok(choiceHtml.includes("single-choice-form"));
  assert.ok(choiceHtml.includes("tradeoff-grid"));
  assert.ok(!choiceHtml.includes("matrix-collapse-btn"));
});

test("a live question batch renders all questions with one submit button", () => {
  const questions = [
    { id: "q1", question: "最早什么时候能开始？", explanation: "时间边界", placeholder: "" },
    {
      id: "q2",
      question: "这笔钱能撑多久？",
      explanation: "承受边界",
      placeholder: "",
      custom: true,
      options: [
        { id: "short", label: "一个月内" },
        { id: "long", label: "至少三个月" },
      ],
    },
    { id: "q3", question: "还有哪一层没定？", explanation: "下一层先不选", placeholder: "" },
  ];
  let state = reducer(productState(), { type: "SEND_CHAT", payload: "先说说处境" });
  state = reducer(state, {
    type: "APPLY_TURN",
    payload: {
      revision: "1",
      copilot: { text: "可以按这个开一场决策。" },
      foundation: {
        title: "先看清这一层",
        goal: "看清先后还没定的两层",
        nodeTitle: "当前这一层",
        card: { kind: "cloze-set", questions },
        table: {
          candidates: [
            { id: "a", label: "先走一条", explanation: "一条" },
            { id: "b", label: "先留在原地", explanation: "另一条" },
          ],
          criteria: [{ id: "k", label: "时间", hardLine: false }],
          cells: [],
        },
      },
    },
  });
  const opened = state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId);
  state = reducer(state, { type: "ACCEPT_INSIGHT", payload: opened.chat.at(-1).insight.id });
  const workspace = state.workspaces.find((item) => item.id === state.activeWorkspaceId);
  const html = render(DecisionSheet, propsFor(workspace));
  for (const { question } of questions) assert.ok(html.includes(question));
  assert.ok(html.includes("自定义"));
  assert.equal((html.match(/一并提交回答/g) || []).length, 1);
  assert.equal((html.match(/问问小径/g) || []).length, 1);
  assert.doesNotMatch(html, /向小径咨询哪一题/);
  assert.match(html, /class="single-confirm-row">.*问问小径.*一并提交回答/);
  assert.doesNotMatch(html, /class="single-input-row">[^<]*<button/);
  assert.ok(!html.includes("下一题"));
  assert.ok(!html.includes("上一题"));
  assert.ok(html.includes("先看清这一层"));
  assert.ok(!html.includes("decision-goal"));
  assert.ok(!html.includes("看清先后还没定的两层"));
});

test("copilot hides the cold-start decision card that the opening chat still shows", () => {
  const insight = {
    id: "open-1",
    status: "已记下",
    crystallize: "foundation",
    question: "实习衔接",
    pivots: [
      { label: "第一阶段", text: "第一阶段 · 先走还是先找下家" },
      { label: "第一题", text: "离开腾讯和找下一段日常实习，你想怎么排先后？" },
    ],
  };
  const workspace = {
    title: "实习衔接",
    chat: [{ id: "m1", who: "ai", text: "可以先把这一步定下来。", insight }],
    candidates: [],
    criteria: [],
  };
  const copilot = render(Companion, {
    workspace,
    send() {},
    selection: null,
    onClearSelection() {},
    onCloseRight() {},
  });
  const opening = render(Icebreaker, { workspace, send() {} });
  assert.ok(opening.includes("可以开启这场决策"));
  assert.ok(opening.includes("已开启决策面板"));
  assert.ok(!copilot.includes("可以开启这场决策"));
  assert.ok(!copilot.includes("draft-artifact"));
  assert.ok(copilot.includes("可以先把这一步定下来。"));
});

test("a draft the user already dismissed shows as a hint above the composer, not a card", () => {
  const insight = {
    id: "quiet-1",
    status: "待确认",
    crystallize: "foundation",
    quiet: true,
    title: "实习去留",
    question: "实习去留",
    pivots: [{ label: "第一题", text: "存款能撑几个月？" }],
  };
  const chat = [
    { id: "m1", who: "you", steps: [], text: "每周大概三天。" },
    { id: "m2", who: "ai", steps: [], text: "收到。", insight },
  ];
  const hinted = render(Icebreaker, {
    workspace: { title: "实习去留", chat, candidates: [], criteria: [] },
    send() {},
  });
  assert.ok(hinted.includes("收到。"));
  assert.ok(hinted.includes('class="cabin-draft-hint"'));
  assert.ok(hinted.includes("小径AI 整理了一份草案「实习去留」，想看看就点开"));
  assert.ok(!hinted.includes("draft-artifact"));
  assert.ok(!hinted.includes("开启长程陪跑"));
  // 点开提示后回到原来的卡片；输入框一直可用。
  const opened = render(Icebreaker, {
    workspace: {
      title: "实习去留",
      chat: chat.map((m) => (m.insight ? { ...m, insight: { ...m.insight, quiet: false } } : m)),
      candidates: [],
      criteria: [],
    },
    send() {},
  });
  assert.ok(opened.includes("draft-artifact"));
  assert.ok(opened.includes("开启长程陪跑"));
  assert.ok(!opened.includes("cabin-draft-hint"));
  assert.ok(!hinted.includes("cabin-composer is-locked"));
});

test("the preset comparison keeps saved supplementary boards behind a disclosure", () => {
  const workspace = structuredClone(initialState.workspaces.find((item) => item.id === "ws-thesis"));
  workspace.board = { title: "重复的摘要", document: "<p>先走还是先找下家</p>" };
  const stale = render(DecisionBoard, propsFor(workspace));
  assert.ok(!stale.includes("decision-board-frame"));
  assert.ok(!stale.includes("saved-board"));
  assert.ok(stale.includes("tradeoff-grid"));
  workspace.board = { ...workspace.board, supplement: true };
  const fresh = render(DecisionBoard, propsFor(workspace));
  assert.ok(fresh.includes('class="saved-board"'));
  assert.ok(!fresh.includes("decision-board-frame"));
  assert.ok(fresh.includes("重复的摘要"));
});

test("demo inputs expose no scripted answers or one-click user replies", () => {
  for (const workspace of freshDemoState().workspaces) {
    const html = workspace.formed
      ? render(DecisionSheet, propsFor(workspace))
      : render(Icebreaker, { workspace, send() {} });
    assert.ok(!html.includes("single-quick-pills"));
    assert.ok(!html.includes("cabin-prompts"));
    assert.ok(!html.includes("常见情况快捷填入"));
    for (const sample of workspace.pendingQuestions?.[0]?.presets || []) {
      assert.ok(!html.includes(sample.label));
    }
    for (const sample of workspace.suggestions || []) assert.ok(!html.includes(sample));
  }
});

test("a decision requires an explicit user selection and does not preselect the first candidate", () => {
  const workspace = freshDemoState().workspaces.find((w) => w.id === "ws-job");
  const html = render(DecisionSheet, propsFor(workspace));
  assert.ok(!html.includes("single-option selected"));
  assert.match(html, /<button[^>]*(?:disabled=""|disabled)[^>]*>确认最终签约决定<\/button>/);
});

test("historical nodes render clean read-only snapshot cards and allow branching", () => {
  const state = freshDemoState();
  const grad = state.workspaces.find((w) => w.id === "ws-grad");
  const maySnap = workspaceAtDecision(grad, "grad-n2");
  const html = render(DecisionSheet, {
    ...propsFor(grad),
    workspace: maySnap,
    historyWorkspace: grad,
    selectedNodeId: "grad-n2",
    readOnly: true,
  });
  assert.equal((html.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
  assert.ok(html.includes("single-card readonly"));
  assert.ok(html.includes("35 万人民币"));
  assert.ok(html.includes("从这一步重新调整"));
  assert.ok(!html.includes("历史节点回看"));
  assert.ok(!html.includes("当时记录"));
  assert.ok(html.includes("tradeoff-grid"));
  assert.equal((html.match(/class="tradeoff-option"/g) || []).length, maySnap.candidates.length);
});

test("all candidates remain visible despite a saved comparison subset; unbound actions remain readable", () => {
  const workspace = structuredClone(initialState.workspaces.find((w) => w.id === "ws-thesis"));
  workspace.arenaIds = ["dir-llm"];
  workspace.cells["dir-agent"].data = {
    text: "这段没有摘要的完整判断必须保留，不能因长度被截掉。".repeat(5),
    status: "待核实",
  };
  workspace.actions.push({
    id: "legacy",
    title: "未绑定的旧问题",
    candidateId: "dir-llm",
    criterionId: "",
    status: "待完成",
  });
  const html = render(DecisionSheet, propsFor(workspace));
  const table = render(ArenaWorkbench, propsFor(workspace));
  assert.equal((html.match(/class="tradeoff-option"/g) || []).length, workspace.candidates.length);
  assert.equal((table.match(/class="arena-contender-head/g) || []).length, workspace.candidates.length);
  assert.equal((html.match(/class="single-option /g) || []).length, workspace.candidates.length);
  assert.ok(!html.includes("candidate-manager"));
  assert.ok(!html.includes(workspace.cells["dir-agent"].data.text));
  const detail = render(CellDetails, {
    ...propsFor(workspace),
    selection: { candidateId: "dir-agent", criterionId: "data" },
  });
  assert.ok(detail.includes(workspace.cells["dir-agent"].data.text));
  assert.ok(table.includes('<details class="other-verifications">'));
  assert.ok(table.includes("未绑定的旧问题"));
});

test("the expanded desktop sidebar shows the main destinations and both decision sections", () => {
  const html = render(App, {});
  assert.doesNotMatch(html, /class="sidebar is-collapsed"/);
  assert.match(html, />主页<\/span>/);
  assert.match(html, /class="home-page"/);
  assert.match(html, /你正在考虑的决定/);
  assert.match(html, /还没有决策。可以在上方输入问题/);
  const mainNav = html.match(/<nav class="sidebar-actions"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(mainNav);
  assert.deepEqual(
    Array.from(mainNav.matchAll(/<span>([^<]+)<\/span>/g), ([, label]) => label),
    ["主页", "记忆偏好", "专家团队"],
  );
  assert.match(html, /<button[^>]+aria-label="问径 WhichWay，返回主页"/);
  const sections = html.match(/<section class="sidebar-section"[\s\S]*?<\/section>/g);
  assert.equal(sections?.length, 2);
  assert.match(
    sections[0],
    /aria-labelledby="([^"]+)"><h2 id="\1"[^>]*><svg[\s\S]*?<\/svg><span>决策示例<\/span><\/h2>/,
  );
  assert.match(
    sections[1],
    /aria-labelledby="([^"]+)"><h2 id="\1"[^>]*><svg[\s\S]*?<\/svg><span>我的决策<\/span><\/h2>/,
  );
  for (const section of sections) {
    assert.match(section, /<button[^>]*\bworkspace-item\b/);
    assert.doesNotMatch(section, /\baria-expanded=|\shidden(?:[\s=>])/);
  }
  assert.match(html, /aria-label="重命名「[^」]+」"/);
  assert.match(html, /aria-label="归档「[^」]+」"/);
  assert.doesNotMatch(html, /aria-label="(?:最近|分组|置顶|更多操作：[^"\n]*)"|>资料库<\/span>/);
  assert.match(html, /aria-label="收起左侧栏" aria-expanded="true" aria-controls="workspace-sidebar"/);
  assert.match(html, /class="account-meta"><strong>周予安<\/strong><\/span>/);
  assert.ok(!html.includes("个人账户"));
  assert.doesNotMatch(html, /aria-label="通知"|消息中心|积分/);
});

test("the expert plaza offers individual experts and preserves old team references for decisions", () => {
  const html = render(ExpertsPage, {});
  assert.match(html, /aria-pressed="false">我的专家团<\/button>/);
  assert.match(html, /aria-pressed="true">专家广场<\/button>/);
  assert.equal((html.match(/aria-label="加入专家团：/g) || []).length, experts.length);
  assert.equal(new Set(experts.map(({ art }) => art)).size, experts.length);
  const categories = html.match(/<div class="expert-category-filter"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.deepEqual(
    Array.from(categories.matchAll(/>([^<]+)<\/button>/g), ([, label]) => label),
    ["全部", ...expertCategories],
  );
  assert.doesNotMatch(html, /aria-label="移出专家团：|召唤/);
  const cardCategories = Array.from(
    html.matchAll(/<span class="expert-category">([^<]+)<\/span>/g),
    ([, category]) => category,
  );
  assert.deepEqual(
    cardCategories,
    experts.map(({ category }) => category),
  );
  for (const name of ["升学决策专家团", "交易分析团队"]) {
    assert.ok(getExpert(name));
    assert.equal(getIndividualExpert(name), undefined);
    assert.ok(!html.includes(name));
  }
  assert.equal(getIndividualExpert("内容创作专家"), getExpert("内容创作专家"));
});

test("historical and hover details expose complete evidence with no editing controls", () => {
  const grad = freshDemoState().workspaces.find((w) => w.id === "ws-grad");
  const historical = workspaceAtDecision(grad, "grad-n2");
  const selection = {
    candidateId: historical.candidates[0].id,
    criterionId: historical.criteria[0].id,
  };
  const detail = render(CellDetails, { workspace: historical, selection, readOnly: true });
  assert.ok(detail.includes(historical.cells[selection.candidateId][selection.criterionId].text));
  for (const control of ["reference-edit", "cell-todo-add", "verification-tools"]) {
    assert.ok(!detail.includes(control));
  }
  assert.equal(render(CellDetails, { workspace: historical, selection: null, readOnly: true }), "");
});

test("reference details hide empty sections and keep the controls to add missing details", () => {
  const workspace = structuredClone(initialState.workspaces.find((w) => w.id === "ws-thesis"));
  const props = propsFor(workspace);
  const { candidateId, criterionId } = props.selection;
  workspace.criteria[0].description = " ";
  workspace.cells[candidateId][criterionId] = { status: "待核实", text: " ", sourceIds: ["missing", "blank"] };
  workspace.sources = [{ id: "blank", title: " ", text: " ", url: "javascript:void(0)" }];
  workspace.actions = [{ candidateId, criterionId, status: "已完成", title: "已核实问题" }];

  const readOnly = render(CellDetails, { ...props, readOnly: true });
  assert.match(readOnly, /还没有说明/);
  for (const label of ["评估标准", "引用来源", "待核实", "insp-prose", "已核实问题"]) {
    assert.ok(!readOnly.includes(label), label);
  }
  const editable = render(CellDetails, props);
  assert.match(editable, /reference-edit/);
});

test("reference details render Markdown with verified links and preserve internal records", () => {
  const workspace = structuredClone(initialState.workspaces.find((w) => w.id === "ws-thesis"));
  const props = propsFor(workspace);
  const { candidateId, criterionId } = props.selection;
  const cell = workspace.cells[candidateId][criterionId];
  cell.sourceIds = ["internal", "search"];
  cell.consultedSourceIds = ["consulted"];
  workspace.sources = [
    { id: "internal", title: "面试记录", kind: "对话更新", text: "口头约定四个月" },
    {
      id: "search",
      title: "公开招聘说明",
      kind: "公开网页",
      author: "招聘部门",
      url: "https://example.org/jobs?page=2#requirements",
      text: "实习至少三个月",
      retrievedAt: "2026-11-28T00:00:00.000Z",
    },
    { id: "consulted", title: "同次搜索", url: "https://example.net/research" },
  ];
  const detail = render(CellDetails, { ...props, readOnly: true });
  assert.match(
    detail,
    /href="https:\/\/example\.org\/jobs\?page=2#requirements" target="_blank" rel="noopener noreferrer">公开招聘说明/,
  );
  assert.match(detail, /公开网页 · example\.org · 招聘部门 · 检索于 2026-11-28/);
  assert.ok(detail.indexOf("公开招聘说明") < detail.indexOf("面试记录"));
  assert.match(detail, /<h3>引用来源<\/h3>/);
  assert.match(detail, /口头约定四个月/);
  assert.match(detail, /半年内能拿到数据和算力/);
  assert.match(detail, /<h3>同次检索的其他来源<\/h3>/);
  assert.match(detail, /href="https:\/\/example\.net\/research"/);
  assert.doesNotMatch(detail, /<details|<hr|评估标准/);
});

const zhihuSource = (overrides = {}) => ({
  id: "s1",
  kind: "知乎回答",
  title: "实习经历",
  url: "https://www.zhihu.com/question/1/answer/2",
  text: "先确认可以参加面试的时间。",
  retrievedAt: "2026-11-28T00:00:00.000Z",
  ...overrides,
});
const ownNote = { id: "s-note", kind: "个人核实", title: "存款能撑几个月", text: "约 6 个月" };
const thesisWith = (sources, sourceIds) => {
  const workspace = structuredClone(initialState.workspaces.find((w) => w.id === "ws-thesis"));
  workspace.sources = sources;
  if (sourceIds) {
    const { candidateId, criterionId } = propsFor(workspace).selection;
    workspace.cells[candidateId][criterionId].sourceIds = sourceIds;
    workspace.cells[candidateId][criterionId].consultedSourceIds = [];
  }
  return workspace;
};

test("the Copilot drops the source block and marks only the sources a reply actually cites", () => {
  const workspace = thesisWith([
    zhihuSource(),
    zhihuSource({ id: "s2", title: "背景材料", url: "https://www.zhihu.com/question/1/answer/3" }),
  ]);
  workspace.chat = [
    { id: "c1", who: "ai", steps: [], text: "旧消息上挂着的来源", sources: workspace.sources },
    { id: "c2", who: "ai", steps: [], text: "话里引用了一条资料", citedIds: ["s1", "s-invented"] },
    { id: "c3", who: "ai", steps: [], text: "没有引用的话" },
  ];
  const copilot = render(Companion, propsFor(workspace));
  for (const text of ["旧消息上挂着的来源", "话里引用了一条资料", "没有引用的话"]) {
    assert.ok(copilot.includes(text), text);
  }
  // 来源不再整块铺在消息下面；只有话里实际引用了才出一个角标，编造的 ID 不算。
  assert.ok(!copilot.includes("research-sources"));
  assert.equal((copilot.match(/class="inline-citation-mark"/g) || []).length, 1);
  assert.match(copilot, /aria-expanded="false" aria-label="引用 1：实习经历">\[1\]</);
  assert.ok(!copilot.includes("先确认可以参加面试的时间"));
});

test("the copilot does not render approval cards", () => {
  const workspace = thesisWith([zhihuSource()]);
  workspace.chat = [
    {
      id: "c1",
      who: "ai",
      steps: [],
      text: "依据先放在对话里。",
      insight: {
        id: "i1",
        status: "待确认",
        reason: "多个经验帖描述边实习边求职会精力透支。",
        apply: { candidateName: "先离职再找", criterionName: "在职找会很累", cellSummary: "多个经验帖" },
        sources: [zhihuSource()],
      },
    },
  ];
  const copilot = render(Companion, propsFor(workspace));
  assert.ok(copilot.includes("依据先放在对话里。"));
  assert.ok(!copilot.includes("insight-card"));
  assert.ok(!copilot.includes("收录依据"));
  assert.ok(!copilot.includes("暂不更新"));
  assert.ok(!copilot.includes("同步更新"));
});

test("a live choice card asks xiaojing beside confirm and tags the recommended option", () => {
  const workspace = {
    id: "ws-live-choice",
    formed: true,
    question: "你打算怎么走？",
    questionHint: "两种走法的取舍，先选一个方向再细看。",
    choiceLabel: "确认选择",
    activeCard: {
      kind: "choice",
      purpose: "decision",
      custom: true,
      question: "你打算怎么走？",
      options: [
        { id: "quit", label: "先离职再找", explanation: "先离开，专心找下一段。" },
        { id: "stay", label: "在职边做边找", explanation: "继续做现在的实习，同时找下一段。" },
      ],
    },
    candidates: [],
    criteria: [],
    cells: {},
    choiceAdvice: { question: "你打算怎么走？", optionId: "stay" },
  };
  const html = render(SingleDecisionCard, {
    workspace,
    historyWorkspace: workspace,
    send() {},
  });
  assert.match(html, /问问小径/);
  assert.match(html, /确认选择/);
  assert.ok(!html.includes("查公开依据"));
  assert.match(html, /single-option[^"]*recommended/);
  assert.match(html, /小径推荐/);
  assert.match(html, /在职边做边找/);
});

test("参考源 lists every public source, says which cells cite it, and leaves personal notes out", () => {
  const spare = zhihuSource({ id: "s2", title: "背景材料", url: "https://www.zhihu.com/question/1/answer/3" });
  const workspace = thesisWith([zhihuSource(), spare, ownNote], ["s1", "s-note"]);
  const { candidateId, criterionId } = propsFor(workspace).selection;
  const library = render(SourceLibrary, { workspace });
  assert.match(library, /aria-label="参考源"/);
  assert.match(
    library,
    /href="https:\/\/www\.zhihu\.com\/question\/1\/answer\/2" target="_blank" rel="noopener noreferrer">实习经历/,
  );
  assert.match(library, /知乎回答 · www\.zhihu\.com · 检索于 2026-11-28/);
  assert.match(library, /查看检索摘要/);
  assert.ok(library.includes("先确认可以参加面试的时间。"));
  const cited = `${workspace.candidates.find(({ id }) => id === candidateId).name} · ${workspace.criteria.find(({ id }) => id === criterionId).name}`;
  assert.ok(library.includes(`引用于：${cited}`));
  assert.equal((library.match(/class="research-source-note"/g) || []).length, 1);
  assert.ok(!library.includes("存款能撑几个月"));
  const sheet = render(DecisionSheet, propsFor(workspace));
  assert.match(sheet, /aria-pressed="false" aria-controls="[^"]*">[^<]*<svg[^]*?<\/svg> 参考源/);
  // 没有公开资料时只留一句引导，不出空列表。
  for (const sources of [[ownNote], []]) {
    const empty = render(SourceLibrary, { workspace: { ...workspace, sources } });
    assert.match(empty, /查公开依据后，检索到的资料会集中放在这里。/);
    assert.ok(!empty.includes("<ul"));
  }
});

test("reference details remove a citation or add one from the library, never in read-only views", () => {
  const spare = zhihuSource({ id: "s2", title: "背景材料", url: "https://www.zhihu.com/question/1/answer/3" });
  const workspace = thesisWith([zhihuSource(), spare, ownNote], ["s1", "s-note"]);
  const props = propsFor(workspace);
  const editable = render(CellDetails, props);
  assert.equal((editable.match(/class="reference-source-remove"/g) || []).length, 2);
  assert.match(editable, /aria-label="移除引用：实习经历"/);
  assert.match(editable, /aria-label="移除引用：存款能撑几个月"/);
  assert.match(editable, /<button type="button" class="cell-todo-add">\+ 添加引用<\/button>/);
  // 公开资料的摘要默认收起；个人记录只有原文，直接显示。
  assert.match(editable, /aria-expanded="false">查看摘要</);
  assert.ok(!editable.includes("先确认可以参加面试的时间。"));
  assert.ok(editable.includes("约 6 个月"));
  assert.ok(!editable.includes("背景材料"));
  const readOnly = render(CellDetails, { ...props, readOnly: true });
  for (const control of ["reference-source-remove", "+ 添加引用", "reference-source-picker"]) {
    assert.ok(!readOnly.includes(control), control);
  }
  // 选择列表里只有还没挂到这格的来源；没有可补的来源时不出入口。
  const picks = [];
  const picker = render(ReferencePicker, { entries: [spare], onPick: (id) => picks.push(id), onCancel() {} });
  assert.match(picker, /aria-label="可添加的引用"/);
  assert.match(picker, /aria-label="添加：背景材料"/);
  assert.ok(!picker.includes("实习经历"));
  const nothing = render(CellDetails, propsFor(thesisWith([zhihuSource()], ["s1"])));
  assert.ok(!nothing.includes("+ 添加引用"));
});

test("offer choices and the board include all candidates, with blocked options visible", () => {
  const intern = freshDemoState().workspaces.find((w) => w.id === "ws-job");
  const html = render(DecisionSheet, propsFor(intern));
  assert.equal((html.match(/class="tradeoff-option"/g) || []).length, intern.candidates.length);
  assert.equal((html.match(/class="single-option /g) || []).length, intern.candidates.length);
  assert.ok(html.includes("超出硬底线"));
  assert.ok(!html.includes("contender-badge"));
  assert.ok(!html.includes("低于底线"));
  assert.ok(html.includes('data-tone="no"'));
  const chart = render(DecisionBoard, propsFor(intern));
  assert.equal((chart.match(/class="tradeoff-option"/g) || []).length, intern.candidates.length);
  assert.equal(
    (chart.match(/aria-haspopup="dialog"/g) || []).length,
    intern.candidates.length * intern.criteria.length,
  );
  assert.equal((chart.match(/<h4>优势<\/h4>/g) || []).length, intern.candidates.length);
  assert.equal((chart.match(/<h4>劣势<\/h4>/g) || []).length, intern.candidates.length);
  assert.doesNotMatch(chart, /<h4>(满足|不满足|待核实|部分满足)<\/h4>/);
  assert.match(chart, />底线<\/span>/);
});

test("card submissions replace the decision card and keep their status out of the sidebar", () => {
  const workspace = freshDemoState().workspaces.find((w) => w.id === "ws-grad");
  const props = propsFor(workspace);
  const pending = render(DecisionSheet, {
    ...props,
    cardTurn: { status: "pending", stages: ["sending", "organizing"] },
  });
  assert.match(pending, /class="single-card card-turn"/);
  assert.match(pending, /aria-current="step"/);
  assert.doesNotMatch(pending, /发送本次提交|收到本次提交/);
  assert.ok(!pending.includes("single-cloze-form"));
  assert.ok(pending.includes("tradeoff-grid"));
  const sidebar = render(Companion, { ...props, busy: true, showPending: false });
  assert.ok(!sidebar.includes("正在整理…"));
  const failed = render(DecisionSheet, {
    ...props,
    cardTurn: { status: "failed", type: "ANSWER_CLOZE_STEP", error: "连接已断开" },
  });
  assert.match(failed, /当前进度已保存。连接已断开/);
  assert.match(failed, /重试生成/);
});

test("a failed summary keeps the current card and gives the actual error", () => {
  const grad = freshDemoState().workspaces.find((w) => w.id === "ws-grad");
  const workspace = { ...grad, id: "live-summary", demoScenario: undefined };
  const markup = render(DecisionSheet, {
    ...propsFor(workspace),
    summaryTurn: { status: "failed", error: "连接不到编排服务" },
  });
  assert.match(markup, /决策纪要生成失败。连接不到编排服务/);
  assert.match(markup, /当前推进问题/);
  assert.match(markup, /button--secondary[^>]*>[\s\S]*生成决策纪要/);
  assert.doesNotMatch(markup, /下一步暂未生成/);
});

test("the live canvas has no table, while the comparison keeps full notes and next checks", () => {
  const original = structuredClone(initialState.workspaces.find(({ id }) => id === "ws-intern"));
  const workspace = { ...original, guided: true, goal: "看清下一步" };
  const props = propsFor(workspace);
  const cell = workspace.cells[props.selection.candidateId][props.selection.criterionId];
  cell.summary = "一段完整的格点注解：先确认团队是否真的能明确给出职责范围和交付物。";
  cell.nextCheck = "下次同步时问带教";
  const canvas = render(DecisionBoard, props);
  assert.match(canvas, /方案取舍画布/);
  assert.doesNotMatch(canvas, /<table/);
  const table = render(DecisionComparison, props);
  assert.match(table, /<table/);
  assert.ok(table.includes(cell.summary));
  assert.ok(table.includes(cell.nextCheck));
});

test("an export preview preserves the active card and offers export without closing the decision", () => {
  const original = freshDemoState().workspaces.find(({ id }) => id === "ws-grad");
  const workspace = { ...original, id: "live-export", demoScenario: undefined };
  const markup = render(DecisionSheet, {
    ...propsFor(workspace),
    onCloseSummary() {},
    summaryPreview: { markdown: "## 当前进展\n仍待核实。" },
  });
  assert.match(markup, /导出决策纪要/);
  assert.match(markup, /下载 \.md/);
  assert.match(markup, /<div hidden=""><section[^>]+当前推进问题/);
  assert.match(markup, /返回当前问题/);
  assert.doesNotMatch(markup, /<dialog|确认收尾|从纪要继续/);
  const pending = render(DecisionSheet, {
    ...propsFor(workspace),
    summaryTurn: { status: "pending" },
    onCloseSummary() {},
  });
  assert.match(pending, /取消生成/);
  assert.match(pending, /<div hidden=""><section[^>]+当前推进问题/);
});

test("only the first automatic decision summary offers a return to discussion", () => {
  const original = freshDemoState().workspaces.find(({ id }) => id === "ws-grad");
  const workspace = {
    ...original,
    id: "live-closure",
    demoScenario: undefined,
    closure: { automatic: true, status: "closed", markdown: "## 当前进展\n先完成申请。" },
  };
  const initial = render(DecisionSheet, propsFor(workspace));
  assert.match(initial, />继续讨论</);
  const final = render(DecisionSheet, propsFor({ ...workspace, closure: { ...workspace.closure, final: true } }));
  assert.match(final, /最终决策纪要/);
  assert.doesNotMatch(final, />继续讨论</);
  assert.match(final, /复制 Markdown/);
});

test("a generated tradeoff diagram uses responsive native cards and retains its conditions", () => {
  const workspace = { ...freshDemoState().workspaces[0], guided: true };
  const diagram = {
    title: "留用与成长",
    layout: "fork",
    focus: { title: "到期复盘" },
    checks: [{ title: "核实名额" }, { title: "争取完整任务" }],
    steps: [
      { when: "两项都有进展", title: "继续积累经历" },
      { when: "任一关键条件落空", title: "准备替代计划" },
    ],
    note: { title: "保留外部机会", detail: "拿到明确回复前保持可逆。" },
  };
  const markup = render(DecisionBoard, { workspace, canvas: diagram });
  assert.match(markup, /data-layout="fork"/);
  assert.match(markup, /<ol[^>]*tradeoff-diagram-steps.*两项都有进展.*任一关键条件落空/);
  assert.match(markup, /核实名额/);
  assert.match(markup, /保留外部机会/);
  assert.doesNotMatch(markup, /<iframe|<table/);
});

test("confirmed decisions show read-only snapshot card and its comparison", () => {
  const state = reducer(
    { ...structuredClone(initialState), activeWorkspaceId: "ws-thesis" },
    {
      type: "MAKE_DECISION",
      payload: { choiceId: "dir-rec", rationale: "确认后才显示的独特决定理由" },
    },
  );
  const workspace = state.workspaces.find((w) => w.id === "ws-thesis");
  const html = render(DecisionSheet, propsFor(workspace));
  assert.ok(html.includes("从这一步重新调整"));
  assert.ok(html.includes("确认后才显示的独特决定理由"));
  assert.ok(!html.includes("当时记录"));
  assert.ok(!html.includes("历史节点回看"));
  assert.ok(html.includes("tradeoff-grid"));
});

test("the offer showcase exercises dimension switching and evidence-linked chart entries", () => {
  const workspace = productState().workspaces.find((w) => w.id === "ws-job");
  const html = render(DecisionSheet, propsFor(workspace));
  assert.ok(html.includes("Offer 取舍对比"));
  assert.ok(html.includes('aria-label="切换对照维度"'));
  assert.ok(html.includes("42.6万"));
  assert.equal((html.match(/class="widget-candidate"/g) || []).length, workspace.candidates.length);
  const historical = workspaceAtDecision(workspace, "job-n1");
  assert.ok(!render(DecisionSheet, propsFor(historical)).includes("Offer 取舍对比"));
});

test("a static diagram offers details only on a step with a valid cell reference", () => {
  const workspace = structuredClone(freshDemoState().workspaces.find((w) => w.id === "ws-job"));
  workspace.visualization = {
    module: "diagram",
    mode: "static",
    title: "确认薪资的顺序",
    reason: "先确定底线，再核对报价。",
    steps: [
      { label: "核对 Offer", reference: { candidateId: "offer-weilan", criterionId: "comp" } },
      { label: "确认签约截止", reference: { candidateId: "missing", criterionId: "comp" } },
    ],
  };
  const html = render(DecisionBoard, propsFor(workspace));
  assert.match(html, /class="widget-step-reference"[^>]*>核对 Offer/);
  assert.match(html, /aria-label="查看引用详情"/);
  assert.match(html, /<strong>确认签约截止<\/strong>/);
  assert.ok(!html.includes('aria-label="切换对照维度"'));
});

test("live cards render the expert consultation switch next to ask-xiaojing and Companion renders consultations", () => {
  const live = {
    ...structuredClone(productState().workspaces.find((w) => w.id === "ws-job")),
    id: "ws-live-consult",
    showcase: undefined,
    demoScenario: undefined,
    formed: true,
    decision: null,
    pendingQuestions: [],
    activeCard: {
      kind: "choice",
      purpose: "decision",
      question: "先接哪份 Offer？",
      options: [
        { id: "offer-a", label: "A 厂", explanation: "薪资高" },
        { id: "offer-b", label: "B 厂", explanation: "成长快" },
      ],
    },
    question: "先接哪份 Offer？",
    expertConsultation: false,
    chat: [
      { id: "c1", who: "you", text: "帮我对比一下" },
      {
        id: "c2",
        who: "ai",
        text: "综合来看，先核实 A 厂年终兑现比例再决定。",
        consultations: [
          {
            expertId: "Offer 与薪酬顾问",
            stance: "先看固定月薪和加班时薪。",
            analysis: "名义总包差距小，实际净收益看工时。",
            blindSpot: "还没确认签字费是否绑定服务期。",
          },
        ],
      },
    ],
  };

  const offHtml = render(DecisionSheet, propsFor(live));
  assert.match(offHtml, /role="switch"[^>]*aria-checked="false"[^>]*>.*专家会诊/);
  assert.ok(offHtml.includes("问问小径"));

  const onHtml = render(DecisionSheet, propsFor({ ...live, expertConsultation: true }));
  assert.match(onHtml, /role="switch"[^>]*aria-checked="true"[^>]*>.*专家会诊/);

  const companionHtml = render(Companion, {
    ...propsFor({ ...live, expertConsultation: true }),
    readOnly: false,
    onToggleConsultation() {},
  });
  assert.ok(companionHtml.includes("会诊已开"));
  assert.ok(companionHtml.includes("专家会诊 · 1 位专家参与"));
  assert.ok(companionHtml.includes("Offer 与薪酬顾问"));
  assert.ok(companionHtml.includes("先看固定月薪和加班时薪。"));
  assert.ok(companionHtml.includes("还没确认签字费是否绑定服务期。"));
});

test("in-flight requests disable wrap-up confirmation and resume import", async () => {
  const { DecisionWrapUp } = await server.ssrLoadModule("/src/decision/DecisionWrapUp.jsx");
  const { ResumeImport } = await server.ssrLoadModule("/src/documents/ResumeImport.jsx");
  const workspace = {
    id: "wrap",
    title: "去留",
    closure: { status: "draft", markdown: "先记下来", state: "ready" },
    cells: {},
    sources: [],
  };
  const busy = render(DecisionWrapUp, { workspace, send() {}, busy: true });
  assert.match(busy, /<button\b[^>]*disabled[^>]*>[\s\S]*?确认收尾[\s\S]*?<\/button>/);
  assert.match(busy, /<button\b[^>]*disabled[^>]*>[\s\S]*?继续讨论[\s\S]*?<\/button>/);
  const idle = render(DecisionWrapUp, { workspace, send() {}, busy: false });
  assert.doesNotMatch(idle, /<button\b[^>]*disabled[^>]*>[\s\S]*?确认收尾[\s\S]*?<\/button>/);
  assert.doesNotMatch(idle, /<button\b[^>]*disabled[^>]*>[\s\S]*?继续讨论[\s\S]*?<\/button>/);

  const locked = render(ResumeImport, {
    onImport() {
      return { count: 0 };
    },
    disabled: true,
  });
  const open = render(ResumeImport, {
    onImport() {
      return { count: 0 };
    },
  });
  const fileTag = (html) => html.match(/<input\b[^>]*id="resume-file"[^>]*>/)?.[0] || "";
  assert.match(fileTag(locked), /disabled/);
  assert.doesNotMatch(fileTag(open), /disabled/);
  assert.match(locked, /<button\b[^>]*disabled[^>]*>[\s\S]*?解析简历[\s\S]*?<\/button>/);
});

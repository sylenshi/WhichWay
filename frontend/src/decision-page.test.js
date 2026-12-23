import { studyPanel } from "./lib/showcases.js";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { initialState, freshDemoState, productState, reducer } from "./state/index.js";
import { workspaceAtDecision } from "./lib/decision-history.js";
import { createConversationDraft } from "./state/workspace.js";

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
  AdminPage,
  LoginPreview;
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
  ({ AdminPage } = await server.ssrLoadModule("/src/pages/AdminPage.jsx"));
  ({ LoginPreview } = await server.ssrLoadModule("/src/pages/LoginPreview.jsx"));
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
  test(`${workspace.id}: choice phase shows one single-card and shows the unified canvas`, () => {
    const html = render(DecisionSheet, propsFor(workspace));
    assert.equal((html.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
    assert.equal((html.match(/scope="col"/g) || []).length, workspace.candidates.length);
    assert.ok(html.includes("智能辅助画板"));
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
    assert.ok(chart.includes("智能辅助画板"));
    assert.ok(chart.includes("多维对比表"));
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
  assert.ok(html.includes("cv-view"));
  assert.equal((html.match(/scope="col"/g) || []).length, grad.candidates.length);

  // The same board remains present after moving from questions to a decision.
  state = reducer(state, { type: "SKIP_CLOZE_STEP" });
  state = reducer(state, { type: "SKIP_CLOZE_STEP" });
  const choiceWorkspace = state.workspaces.find((w) => w.id === "ws-grad");
  const choiceHtml = render(DecisionSheet, propsFor(choiceWorkspace));
  assert.equal((choiceHtml.match(/<section class="single-card(?=[" ])/g) || []).length, 1);
  assert.ok(choiceHtml.includes("single-choice-form"));
  assert.ok(choiceHtml.includes("cv-view"));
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
    foundation: {
      personalSummary: "你打算提前准备产品实习。",
      context: { text: "该岗位要求能做用户调研。", sourceId: "s1", quote: "能做用户调研" },
    },
    pivots: [
      { label: "第一阶段", text: "第一阶段 · 先走还是先找下家" },
      { label: "第一题", text: "离开腾讯和找下一段日常实习，你想怎么排先后？" },
    ],
  };
  const workspace = {
    title: "实习衔接",
    sources: [{ id: "s1", title: "岗位要求", url: "https://jobs.example.org/", text: "能做用户调研" }],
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
  assert.doesNotMatch(opening, /第一阶段|第一题|离开腾讯/);
  assert.match(opening, /提前准备产品实习/);
  assert.match(opening, /该岗位要求/);
  assert.ok(opening.includes('href="https://jobs.example.org/"'));
  const missing = render(Icebreaker, { workspace: { ...workspace, sources: [] }, send() {} });
  assert.doesNotMatch(missing, /该岗位要求/);
  delete insight.foundation.context;
  insight.foundation.brief = {
    situation: "你正在准备实习。",
    finding: "两个岗位都涉及调研。",
    nextStep: "先梳理一个案例。",
    references: [{ sourceId: "s1", quote: "能做用户调研" }, { sourceId: "s2", quote: "市场调研" }],
  };
  const incomplete = render(Icebreaker, { workspace, send() {} });
  assert.doesNotMatch(incomplete, /两个岗位/);
  assert.match(incomplete, /提前准备产品实习/);
  workspace.sources.push({ id: "s2", title: "另一岗位", url: "https://jobs.example.org/b", text: "市场调研" });
  const combined = render(Icebreaker, { workspace, send() {} });
  assert.match(combined, /你正在准备实习。.*两个岗位都涉及调研。.*先梳理一个案例。/);
  assert.match(combined, /岗位要求.*另一岗位/);
  assert.doesNotMatch(combined, /提前准备产品实习/);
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
  assert.ok(!hinted.includes("draft-q"));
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
  assert.ok(opened.includes("进入决策面板"));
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

test("the welcome screen keeps the prefilled question editable until the first turn", () => {
  const workspace = createConversationDraft();
  const initialMessage = "读研还是直接就业？";
  const draft = render(Icebreaker, { workspace, initialMessage });
  assert.match(draft, /class="chat-cabin is-welcome"/);
  assert.match(draft, /<textarea[^>]*>读研还是直接就业？<\/textarea>/);
  assert.match(draft, /aria-label="上传文档"/);
  assert.match(draft, /aria-label="发送"/);
  workspace.chat.push({ id: "first", who: "you", text: initialMessage });
  const conversation = render(Icebreaker, { workspace, busy: true });
  assert.doesNotMatch(conversation, /is-welcome/);
  assert.match(conversation, /正在整理…/);
  assert.match(conversation, /读研还是直接就业？/);
});

test("both read-only conversations show the reason without offering a message field", () => {
  for (const Component of [Icebreaker, Companion]) {
    const workspace = createConversationDraft();
    workspace.showcase = Component === Icebreaker ? "conversation" : "decision";
    const example = render(Component, { workspace, readOnly: true });
    const archived = render(Component, { workspace: { ...workspace, archived: true }, readOnly: true });
    assert.match(example, /真实跑测节选 · 只读/);
    assert.match(archived, /已归档，不能继续对话/);
    for (const html of [example, archived]) {
      assert.doesNotMatch(html, /<textarea|aria-label="上传文档"|aria-label="发送"/);
    }
  }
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
  assert.ok(html.includes("cv-view"));
  assert.equal((html.match(/scope="col"/g) || []).length, maySnap.candidates.length);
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
  assert.equal((html.match(/scope="col"/g) || []).length, workspace.candidates.length);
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
    ["主页", "记忆偏好"],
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
    /aria-labelledby="([^"]+)"><h2 id="\1"[^>]*><svg[\s\S]*?<\/svg><span>我的决策<\/span><button[^>]*aria-label="一键归档全部 \d+ 项决策"/,
  );
  for (const section of sections) {
    assert.match(section, /<button[^>]*\bworkspace-item\b/);
    assert.doesNotMatch(section, /\baria-expanded=|\shidden(?:[\s=>])/);
  }
  assert.match(html, /aria-label="重命名「[^」]+」"/);
  assert.match(html, /aria-label="归档「[^」]+」"/);
  assert.doesNotMatch(html, /aria-label="(?:最近|分组|置顶|更多操作：[^"\n]*)"|>资料库<\/span>/);
  assert.match(html, /aria-label="收起左侧栏" aria-expanded="true" aria-controls="workspace-sidebar"/);
  assert.match(html, /class="account-footer"[\s\S]*aria-label="账户菜单"[\s\S]*aria-label="收起左侧栏"/);
  assert.match(html, /class="account-meta"><strong>周予安<\/strong><\/span>/);
  assert.ok(!html.includes("个人账户"));
  assert.doesNotMatch(html, /aria-label="通知"|消息中心|积分/);
});

test("feedback only accepts text and administrators can open the feedback list from users", async () => {
  const { FeedbackDialog } = await server.ssrLoadModule("/src/account/FeedbackDialog.jsx");
  const dialog = render(FeedbackDialog, {});
  assert.match(dialog, /<textarea[^>]+aria-label="反馈内容"/);
  assert.doesNotMatch(dialog, /<input|上传日志|添加图片/);
  assert.match(render(AdminPage, { section: "users" }), /用户反馈/);
  assert.match(render(AdminPage, { section: "decisions" }), /用户已删除/);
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
  assert.ok(!sheet.includes("参考源"));
  assert.ok(sheet.includes("查看依据"));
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
  assert.equal((html.match(/scope="col"/g) || []).length, intern.candidates.length);
  assert.equal((html.match(/class="single-option /g) || []).length, intern.candidates.length);
  assert.ok(html.includes("超出硬底线"));
  assert.ok(!html.includes("contender-badge"));
  assert.ok(!html.includes("低于底线"));
  assert.ok(html.includes('data-status="不满足"'));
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
  assert.match(pending, /role="timer"/);
  const searching = render(DecisionSheet, {
    ...props,
    workspace: { ...workspace, awaitingNextCard: true, pendingQuestions: [] },
    busy: true,
    cardTurn: {
      status: "pending",
      startedAt: Date.now() - 35000,
      stages: ["organizing", { stage: "researching", detail: { label: "查询进度", text: "已完成 1 / 2 项查询" } }],
    },
  });
  assert.ok(searching.includes("已完成 1 / 2 项查询"));
  assert.ok(searching.includes("你可以先查看下方画板"));
  assert.ok(!searching.includes("生成下一步"));
  assert.doesNotMatch(pending, /发送本次提交|收到本次提交/);
  assert.ok(!pending.includes("single-cloze-form"));
  assert.ok(pending.includes("cv-view"));
  const sidebar = render(Companion, { ...props, busy: true, showPending: false });
  assert.ok(!sidebar.includes("正在整理…"));
  const failed = render(DecisionSheet, {
    ...props,
    cardTurn: { status: "failed", type: "ANSWER_CLOZE_STEP", error: "连接已断开" },
  });
  assert.match(failed, /当前进度已保存。连接已断开/);
  assert.match(failed, /重试生成/);
  const reconnecting = render(DecisionSheet, {
    ...props, cardTurn: { status: "pending", stages: ["reconnecting"] },
  });
  assert.match(reconnecting, /正在重新连接.*自动重试一次/);
  const restored = render(DecisionSheet, {
    ...props, readOnly: false,
    workspace: { ...workspace, id: "live-interrupted", demoScenario: undefined, showcase: undefined, formed: true,
      pendingNodeTitle: true, decision: {choiceId: "job"}, activeCard: null, pendingQuestions: [] },
  });
  assert.match(restored, /下一步尚未生成.*你的选择已保存.*重试生成/);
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
  assert.ok(html.includes("cv-view"));
});

test("the samples show cited opening evidence and two paths with distinct comparison boards", () => {
  const opening = productState().workspaces.find(w => w.showcase === "conversation");
  const intro = render(Icebreaker, { workspace: opening, send() {}, readOnly: true, onOpenExample() {} });
  const last = opening.chat.at(-1);
  assert.ok(last.citedIds.length >= 2);
  assert.ok(intro.includes(last.insight.foundation.brief.finding));
  assert.match(intro, /draft-references/);
  const panel = studyPanel();
  const first = render(DecisionSheet, propsFor(panel));
  assert.ok(first.includes(panel.pendingQuestions[0].question));
  assert.doesNotMatch(first, /当前阶段/);
  assert.doesNotMatch(first, /提交回答|生成决策纪要|问问小径/);
  const workspace = productState().workspaces.find(w => w.id === "ws-job");
  const html = render(DecisionSheet, propsFor(workspace));
  assert.doesNotMatch(html, /回到分岔点|decision-guide|观察下方画板/);
  assert.match(html, /我的画廊 · 3/);
  const board = html.split('class="cv-gallery"')[0];
  const canvas = workspace.decisionCanvas;
  assert.equal(canvas.template, "tradeoff");
  assert.ok(board.includes('data-template="tradeoff"'));
  assert.deepEqual([...new Set(canvas.items.map(item => item.group))], ["获得", "放弃", "待核实"]);
  const cited = new Set(canvas.items.flatMap(item => item.refs || []));
  const urls = new Set(workspace.sources.filter(s => cited.has(s.id) && s.url && s.excerpt).map(s => s.url));
  assert.ok(urls.size >= 14);
  assert.ok(board.includes("实际引用 " + urls.size + " 条"));
  assert.match(html, /智能辅助画板/);
  assert.ok(workspace.activeCard && !workspace.closure);
  const { original, alternative } = workspace.sampleFork;
  const branch = id => workspace.decisionNodes.find(node => node.id === id);
  assert.equal(branch(original).parentId, branch(alternative).parentId);
  assert.ok(branch(original).snapshot.candidates.length < branch(alternative).snapshot.candidates.length);
  const fork = render(DecisionSheet, { ...propsFor(workspaceAtDecision(workspace, original)), historyWorkspace: workspace, selectedNodeId: original });
  assert.match(fork, /新建分支/);
  assert.match(html, /平台岗/);
  const node = workspace.decisionNodes.find(n => n.snapshot.decision?.choiceName);
  const historical = workspaceAtDecision(workspace, node.id);
  const record = render(DecisionSheet, { ...propsFor(historical), historyWorkspace: workspace, selectedNodeId: node.id });
  assert.ok(record.includes(node.snapshot.decision.choiceName));
  assert.doesNotMatch(record, /重做这批问题|切至此分支|标为关键条件/);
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

test("six canvas templates render cited evidence and mark uncertainties without exposing legacy tabs", () => {
  for (const template of ["matrix", "tradeoff", "fork", "timeline", "factors", "risks"]) {
    const workspace = thesisWith([zhihuSource()], ["s1"]);
    workspace.decisionCanvas = {
      version: 1,
      template,
      title: "当前分析",
      items: [
        { label: "第一项", text: "现有依据", group: "获得", basis: "fact", refs: ["s1"] },
        { label: "第二项", text: "分析理由", group: "放弃", basis: "inference", refs: ["s1"] },
        { label: "第三项", text: "信息缺口", basis: "pending", refs: [] },
      ],
    };
    const html = render(DecisionSheet, propsFor(workspace));
    assert.ok(html.includes('data-template="' + template + '"'));
    for (const text of ["当前分析", "查看依据", "导出 PDF"]) assert.ok(html.includes(text), text);
    if (template === "matrix") {
      assert.match(html, /class="cv-scroll"/);
      assert.doesNotMatch(html, /cv-points|补充查证|现有依据|信息缺口/);
    } else {
      for (const text of ["现有依据", "AI 推断", "信息缺口"]) assert.ok(html.includes(text), text);
    }
    assert.doesNotMatch(html, /切换方案对照视图|class="source-library"|切换画板模板|重新分析|去查证|cv-filters|解锁/);
  }
});

test("confirmed nodes display real date and time and old dates remain readable", () => {
  const w = structuredClone(freshDemoState().workspaces.find((w) => w.id === "ws-job"));
  const time = new Date(2026, 10, 6, 15, 23);
  w.decisionNodes[0].confirmedAt = time.toISOString();
  w.decisionNodes[1].date = "五月中旬";
  const html = render(DecisionSheet, propsFor(w));
  assert.match(html, /15:23/);
  assert.match(html, /五月中旬/);
});

test("cold start offers direct entry after one message and recovers old over-limit chats", () => {
  const show = (count, readOnly = false) => render(Icebreaker, {
    workspace: { chat: Array.from({ length: count }, (_, id) => ({ id, who: "you", text: "准备实习" })) },
    send() {},
    readOnly,
  });
  assert.doesNotMatch(show(0), /直接进入决策面板/);
  assert.match(show(1), /直接进入决策面板/);
  assert.match(show(4), /直接进入决策面板/);
  assert.match(show(4), /向问径发消息/);
  assert.match(show(6), /直接进入决策面板/);
  assert.doesNotMatch(show(6), /向问径发消息/);
  assert.doesNotMatch(show(4, true), /直接进入决策面板/);
});

test("fifth-turn draft keeps the entry and removes further questions", () => {
  const insight = { id: "draft", status: "待确认", crystallize: "foundation", foundation: { title: "求职" } };
  const html = render(Icebreaker, {
    workspace: {
      coldStartTurns: 5,
      sources: [{ id: "job", title: "岗位说明", url: "https://example.org/job", text: "调研" }],
      chat: [{ id: "m", who: "ai", text: "可以先整理调研案例。", citedIds: ["job"], insight }],
    },
    send() {},
  });
  assert.match(html, /进入决策面板/);
  assert.match(html, /引用 1：岗位说明/);
  assert.doesNotMatch(html, /继续聊聊|向问径发消息/);
});

test("admin page renders the tabbed sections and overview inside the app shell", () => {
  const decisions = render(AdminPage, { section: "decisions" });
  assert.match(decisions, /用户名或决策名称/);
  assert.match(decisions, /已归档/);
  const logs = render(AdminPage, { section: "logs" });
  assert.match(logs, /耗时/);
  assert.doesNotMatch(logs, /调用详情|User-Agent|无检索记录/);
  const html = render(AdminPage, {});
  assert.match(html, /管理后台/);
  assert.match(html, /aria-current="page"/);
  for (const label of ["概览", "用户管理", "决策记录", "批量跑测", "操作日志", "系统设置"]) {
    assert.ok(html.includes(`>${label}</span>`), `missing admin tab: ${label}`);
  }
  assert.match(html, /站内情况概览/);
  assert.match(html, /Token 概览/);
  assert.match(html, /用户数/);
  assert.match(html, /今日消耗/);
  assert.match(html, /今日调用/);
  assert.ok(!html.includes("返回问径"));
  assert.ok(!html.includes("体验账号"));
});

test("login page keeps guest browsing without the retired demo entry", () => {
  const html = render(LoginPreview, { onBrowseAsGuest() {} });
  assert.match(html, /以游客身份浏览/);
  assert.match(html, /使用账号密码登录。决策和记忆保存在服务端。/);
  assert.ok(!html.includes("体验账号"));
});

test("canvas progress skips unused search and handles retry and completion", async () => {
  const { CanvasProgress, advanceCanvas } = await server.ssrLoadModule("/src/decision/CanvasPanel.jsx");
  const start = { stage: "analyzing" };
  const generate = advanceCanvas(start, "generating");
  assert.match(render(CanvasProgress, { progress: generate }), /检索资料（已跳过）/);
  const retry = advanceCanvas(advanceCanvas(generate, "checking"), "retrying");
  assert.equal(retry.stage, "generating");
  assert.match(render(CanvasProgress, { progress: retry }), /重试中/);
  const searched = ["searching", "researching", "generating", "checking"].reduce(advanceCanvas, start);
  const html = render(CanvasProgress, { progress: { ...searched, done: "已更新" } });
  assert.match(html, /分析决策.*检索资料.*生成画板.*核对引用.*cv-result.*<span>已更新/);
  assert.doesNotMatch(html, /is-active|is-skipped/);
  for (const done of ["已更新", "保留原画板"]) {
    const matrix = render(CanvasProgress, { progress: { ...start, done } });
    assert.equal(matrix.match(/is-skipped/g).length, 3);
    assert.equal(matrix.match(/is-done/g).length, 2);
    assert.match(matrix, /分析决策.*检索资料.*生成画板.*核对引用/);
    assert.equal(matrix.match(/aria-current="step"/g).length, 1);
    assert.match(matrix, /cv-result" aria-current="step".*lucide-flag/);
    assert.ok(matrix.includes(`<span>${done}</span>`));
  }
});

test("a reopened canvas keeps its completed progress without an active request", async () => {
  const { CanvasPanel } = await server.ssrLoadModule("/src/decision/CanvasPanel.jsx");
  const { blankWorkspace } = await server.ssrLoadModule("/src/state/workspace.js");
  const workspace = { ...blankWorkspace("test"), formed: true, decisionCanvas: {
    version: 2, template: "factors", title: "条件", items: [],
    progress: { stage: "checking", searched: true, done: "已更新" },
  } };
  const html = render(CanvasPanel, { workspace, history: workspace });
  assert.match(html, /智能辅助画板.*分析决策.*检索资料.*生成画板.*已更新/);
  assert.doesNotMatch(html, /is-active/);
});

test("gallery and PDF use the same frozen decision tree and board with linked PDF citations", async () => {
  const { Snapshot } = await server.ssrLoadModule("/src/decision/CanvasPanel.jsx");
  const view = {
    title: "重命名后的画板", template: "fork", savedAt: "2026-01-01", branch: "b", branchTitle: "选择乙",
    tree: [{ id: "a", title: "起点" }, { id: "b", parentId: "a", title: "选择乙" }],
    columns: [], rows: [], items: [{ label: "条件", refs: ["s"] }],
    sources: [{ id: "s", title: "公开报告", url: "https://example.org/source" }],
  };
  for (const print of [false, true]) {
    const html = render(Snapshot, {view, print});
    assert.match(html, /重命名后的画板.*决策演进树.*起点.*aria-current="step".*选择乙.*条件分支图.*\[1\]/);
    assert.match(html, /decision-graph-canvas.*decision-edge in-lineage.*画板来源/);
    assert.doesNotMatch(html, /查看来源节点|返回当前推进|cv-tree|<button[^>]*data-node-id|<h3>决策演进树/);
    if (print) assert.match(html, /引用来源.*href="https:\/\/example.org\/source"/);
    else assert.match(html, /查看依据 公开报告/);
  }
  const tree = Array.from({length: 9}, (_, i) => ({
    id: String(i), parentId: String(i - 1), title: "步骤" + i, draft: i === 8 ? "进行中" : undefined,
  }));
  tree.push({id: "alt", parentId: "0", title: "其他分支", draft: "待继续"});
  const wide = render(Snapshot, {view: {...view, tree, branch: "8"}, print: true});
  assert.match(wide, /zoom:0\./);
  assert.match(wide, /decision-edge off-lineage draft/);
  assert.match(wide, /selected in-lineage .*draft-node.*画板来源.*stashed-draft-node/s);
  assert.match(render(Snapshot, {view: {...view, tree: undefined}}), /选择乙.*旧快照未保存演进树/);
});

test("native print sends only a copy of the selected snapshot to the local print frame", async () => {
  const { printCanvas } = await server.ssrLoadModule("/src/decision/canvas-export.js");
  const preview = { text: "决策演进树", children: [{ href: "https://example.org/report" }] };
  let printed = 0;
  const doc = {
    documentElement: {},
    createElement: () => ({}),
    head: { querySelector: () => null, append(style) { this.style = style; } },
    body: { replaceChildren(node) { this.node = node; } },
    importNode(node, deep) {
      assert.equal(deep, true);
      return structuredClone(node);
    },
  };
  const frame = { contentDocument: doc, contentWindow: { print() { printed++; } } };
  printCanvas(frame, preview, "方案对照");
  assert.equal(printed, 1);
  assert.equal(doc.title, "方案对照");
  assert.notEqual(doc.body.node, preview);
  assert.deepEqual(doc.body.node, preview);
  assert.match(doc.head.style.textContent, /@page.*A4 landscape/);
  assert.match(doc.head.style.textContent, /break-inside: avoid/);
});

test("admin preview shows saved chat and decision cards without editing controls", async () => {
  const { DecisionPreview } = await server.ssrLoadModule("/src/pages/admin/DecisionsSection.jsx");
  const chat = [{ id: "m", text: "回看用户问题", who: "you" }];
  const early = render(DecisionPreview, { username: "tester", workspace: { title: "前期", chat } });
  assert.match(early, /回看用户问题/);
  assert.doesNotMatch(early, /textarea|上传资料/);
  const workspace = { ...studyPanel(), showcase: undefined, id: "saved", chat };
  const html = render(DecisionPreview, { workspace, username: "tester" });
  assert.match(html, /智能辅助画板/);
  assert.match(html, /回看用户问题/);
  assert.doesNotMatch(html, /提交回答|从这一步重新调整|生成决策纪要|保存画板|aria-label="保存"|重命名画板|继续讨论/);
});

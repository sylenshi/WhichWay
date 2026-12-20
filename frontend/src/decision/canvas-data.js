import { graphNodes, distinguishingAnswer } from "./graph-nodes.js";
import { publicSourceUrl } from "../lib/orchestrate.js";
import { evidenceFallback, templates } from "./canvas-templates.js";

export function evidenceRecords(w, snapshot) {
  const notes = (w.sources || []).filter((s) => s.id && !s.url && s.text && s.title).slice(-10);
  const messages = (w.chat || [])
    .filter((m) => m.who === "you" && m.text)
    .slice(-6)
    .map((m, i) => ({ id: "message:" + i, title: "你提供的", text: m.text }));
  const docs = snapshot.attachments.map((a, i) => ({ id: "document:" + i, title: a.name, text: a.text }));
  return [...notes, ...messages, ...docs].map((r) => ({
    id: r.id,
    title: r.title.slice(0, 200),
    text: r.text.slice(0, 600),
  }));
}

export function fallbackCanvas(w) {
  const evidence = evidenceFallback(w, (w.sources || []).filter((s) => s.id && publicSourceUrl(s.url)));
  if (evidence) return evidence;
  const items = (w.criteria || []).slice(0, 6).map((c) => ({
    label: c.name,
    text: c.description || c.priority || "需要补充判断依据",
    basis: "pending",
    refs: [],
  }));
  return items.length ? { version: 1, template: "factors", title: "需要考虑的因素", items } : null;
}

// 固化可见数据，画廊不再依赖会继续变化的格点或附件。
export function canvasView(w, canvas) {
  if (!canvas || !templates[canvas.template]) return null;
  const pool = new Map(
    [...(w.sources || []), ...(canvas.records || [])]
      .filter((s) => !s.url || publicSourceUrl(s.url))
      .map((s) => [s.id, s]),
  );
  const consulted = new Set(canvas.template === "matrix" && !canvas.preliminary ? [] : canvas.consulted || []);
  const valid = (ids) => [...new Set((ids || []).filter((id) => pool.has(id)))];
  const columns = canvas.template === "matrix" ? (w.candidates || []).map((c) => ({ id: c.id, name: c.name })) : [];
  const rows = columns.length
    ? (w.criteria || [])
        .map((r) => ({
          id: r.id,
          label: r.name,
          floor: r.priority === "必须满足",
          cells: columns.map((c) => {
            const cell = w.cells?.[c.id]?.[r.id] || {};
            const refs = valid(cell.sourceIds);
            const status = cell.status || "待核实";
            const suggestion = status === "待核实" && !refs.length && canvas.preliminary?.find(
              (item) => item.candidateId === c.id && item.criterionId === r.id,
            );
            const showSuggestion = suggestion && (!suggestion.refs.length || valid(suggestion.refs).length);
            return {
              label: c.name + " · " + r.name,
              status,
              text: showSuggestion ? suggestion.text : cell.summary || cell.text || "",
              check: showSuggestion ? suggestion.check : cell.nextCheck,
              selection: { candidateId: c.id, criterionId: r.id },
              refs: showSuggestion ? valid(suggestion.refs) : refs,
              basis: showSuggestion ? "inference" :
                status === "待核实"
                  ? "pending"
                  : refs.length
                    ? "fact"
                    : status === "个人取舍"
                      ? "inference"
                      : "pending",
            };
          }),
        }))
        .sort((a, b) => Number(b.floor) - Number(a.floor))
    : [];
  const items = canvas.template === "matrix" ? [] : (canvas.items || []).map((i) => {
    const refs = valid(i.refs);
    return { ...i, refs, basis: i.basis === "fact" && !refs.length ? "pending" : i.basis };
  });
  const claims = [...rows.flatMap((r) => r.cells), ...items];
  const ids = new Set();
  for (const i of claims) {
    for (const id of i.refs) {
      ids.add(id);
      consulted.add(id);
    }
    if (i.selection)
      for (const id of w.cells?.[i.selection.candidateId]?.[i.selection.criterionId]?.consultedSourceIds || [])
        consulted.add(id);
  }
  const sources = [...ids].map((id) => pool.get(id));
  return publicCanvas({
    version: 1,
    template: canvas.template,
    title: canvas.title,
    columns,
    rows,
    items,
    sources,
    retrieved: [...pool.values()].filter((s) => s.id && s.url).length,
    fallback: !!canvas.fallback,
    consulted: [...consulted].filter((id) => pool.get(id)?.url).length,
    pending: claims.filter((i) => i.basis === "pending" || i.status === "待核实").length,
  });
}

// 先用完整依据判断事实状态，再筛选可公开溯源的角标。旧画廊也走同一规则。
export function publicCanvas(view) {
  // 老快照中的补充卡片可能有独立引用和待核实项，不能计入表格统计。
  if (view.template === "matrix" && (view.items.length || view.fallback)) {
    const cells = view.rows.flatMap((row) => row.cells);
    const cited = new Set(cells.flatMap((cell) => cell.refs));
    view = {
      ...view, items: [], fallback: false,
      sources: view.sources.filter((s) => cited.has(s.id)),
      pending: cells.filter((cell) => cell.basis === "pending").length,
    };
  }
  const sources = view.sources.filter((s) => publicSourceUrl(s.url));
  if (sources.length === view.sources.length) return view;
  const ids = new Set(sources.map((s) => s.id));
  const clean = (item) => ({ ...item, refs: item.refs.filter((id) => ids.has(id)) });
  return {
    ...view,
    sources,
    items: view.items.map(clean),
    rows: view.rows.map((row) => ({ ...row, cells: row.cells.map(clean) })),
  };
}

export function galleryEntry(history, view, nodeId) {
  const { rawNodes, hasDraftNode } = graphNodes(history, { keepId: nodeId });
  const branch = nodeId || (hasDraftNode ? "__draft__" : history.draftBaseId || history.headDecisionId) || null;
  const tree = rawNodes.map((node) => ({
    id: node.id,
    parentId: node.parentId,
    title: node.title,
    date: node.date,
    confirmedAt: node.confirmedAt,
    answer: distinguishingAnswer(node, history.decisionNodes || []) || (node.facts?.length ? node.facts.length + " 组问答" : undefined),
    draft: node.isActiveDraft ? "进行中" : node.isStashedDraft ? "待继续" : undefined,
  }));
  return structuredClone({
    ...view,
    workspaceId: history.id,
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    branch,
    branchTitle: tree.find((n) => n.id === branch)?.title || history.title,
    tree,
  });
}

// Include only information used by canvas planning. Chat-only revisions don't invalidate the analysis.
export function canvasInputKey({goal,title,candidates,criteria,cells,sources,attachments,decisionStage,nodes,background,memoryContext,stageGuide},branch) {
  const input=JSON.stringify([branch,goal,title,candidates,criteria,cells,sources,attachments,decisionStage?.answers,nodes,background?.findings,...(stageGuide ? [stageGuide] : []),...(memoryContext ? [memoryContext] : [])]);
  let hash=2166136261;
  for(let i=0;i<input.length;i++) hash=Math.imul(hash^input.charCodeAt(i),16777619);
  return "v2:"+input.length+":"+hash;
}

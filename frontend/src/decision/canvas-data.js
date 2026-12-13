import { publicSourceUrl } from "../lib/orchestrate.js";
import { evidenceFallback, templates } from "../../../shared/canvas.mjs";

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
  if (w.candidates?.length >= 2 && w.criteria?.length)
    return { version: 1, template: "matrix", title: w.visualization?.title || templates.matrix, items: [] };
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
  const consulted = new Set(canvas.consulted || []);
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
            return {
              label: c.name + " · " + r.name,
              status,
              text: cell.summary || cell.text || "",
              check: cell.nextCheck,
              selection: { candidateId: c.id, criterionId: r.id },
              refs,
              basis:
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
  const items = (canvas.items || []).map((i) => {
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
  const sources = [...ids].map((id) => pool.get(id)).sort((a, b) => Number(!!b.url) - Number(!!a.url));
  return {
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
    pending: claims.filter((i) => i.basis === "pending").length,
  };
}

export function galleryEntry(w, view, nodeId) {
  const branch = nodeId || w.draftBaseId || w.headDecisionId || null;
  return structuredClone({
    ...view,
    workspaceId: w.id,
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    branch,
    branchTitle: w.decisionNodes?.find((n) => n.id === branch)?.title || w.title,
  });
}

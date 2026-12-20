const shortLabel = (value) => value.length > 18 ? value.slice(0, 17) + "…" : value;

export function isFactNode(node) {
  const card = node?.questionBatch?.card;
  return !!card && !node.snapshot?.decision?.choiceId && !node.snapshot?.closure &&
    (card.kind === "cloze-set" || card.purpose === "fact");
}

// Only fold unambiguous chains. The replay tree and each fork retain their original IDs.
export function stageNodes(nodes, important = [], keepId, expanded = false) {
  const pinned = new Set(important);
  const children = new Map();
  for (const node of nodes) {
    const key = node.parentId ?? null;
    children.set(key, (children.get(key) || 0) + 1);
  }
  const folded = new Map();
  for (const node of nodes) {
    if (node.id !== keepId && isFactNode(node) && !pinned.has(node.id) &&
        children.get(node.id) === 1 && children.get(node.parentId ?? null) === 1)
      folded.set(node.id, node.parentId);
  }
  const rawNodes = nodes.filter(node => expanded || !folded.has(node.id)).map(node => {
    let parentId = node.parentId;
    const facts = [];
    while (!expanded && folded.has(parentId) && facts.length < folded.size) {
      facts.push(parentId);
      parentId = folded.get(parentId);
    }
    const label = node.questionBatch && (node.snapshot?.decision?.choiceName ||
      (pinned.has(node.id) && node.questionBatch.answers?.[0]?.value) ||
      node.questionBatch.card?.title || node.questionBatch.card?.questions?.[0]?.focus?.replace(/^decision-goal$/, "决策目标"));
    return { ...node, parentId, title: node.sampleLabel || (label ? shortLabel(label) : node.title), facts: facts.reverse() };
  });
  return { rawNodes, count: folded.size };
}

import { questionBatchTitle } from "../lib/decision-stage.js";
import { isLiveWorkspace } from "../state/index.js";
import { stageNodes } from "./stage-nodes.js";

function draftTitle(w) {
  return w.stageGuide?.current || questionBatchTitle(w.activeCard, w.activeStepLabel || w.question || "当前推进");
}

export function graphNodes(workspace, options = {}) {
  const confirmedNodes = workspace.decisionNodes || [];
  const live = isLiveWorkspace(workspace) || !!workspace.showcase;
  const activeParentKey = workspace.draftBaseId || workspace.headDecisionId || "__root__";
  const hasDraftNode =
    !workspace.decision &&
    (!workspace.closure || workspace.closure.status === "draft") &&
    (live
      ? !workspace.closure &&
        Boolean(
          workspace.activeCard ||
          workspace.pendingQuestions?.length ||
          (!workspace.awaitingNextCard && workspace.question && workspace.activeStepLabel),
        )
      : confirmedNodes.length > 0 || !!workspace.activeStepLabel);

  const activeDraftItem = hasDraftNode
    ? [
        {
          id: "__draft__",
          parentId: workspace.draftBaseId || workspace.headDecisionId || null,
          date: "当前",
          title: live
            ? draftTitle(workspace)
            : workspace.activeStepLabel || "当前推进",
          isDraft: true,
          isActiveDraft: true,
        },
      ]
    : [];

  const stashedDraftItems = Object.entries(workspace.branchDrafts || {})
    .filter(([baseId, snap]) => {
      if (!snap) return false;
      if (hasDraftNode && baseId === activeParentKey) return false;
      if (baseId !== "__root__" && !confirmedNodes.some((n) => n.id === baseId)) return false;
      return true;
    })
    .map(([baseId, snap]) => ({
      id: `__stashed__:${baseId}`,
      stashedBaseId: baseId,
      parentId: baseId === "__root__" ? null : baseId,
      date: "待继续",
      title: live
        ? draftTitle(snap)
        : snap.activeStepLabel || "待继续分支",
      isDraft: true,
      isStashedDraft: true,
    }));

  const rawNodes = [...confirmedNodes, ...activeDraftItem, ...stashedDraftItems];
  return { ...stageNodes(rawNodes, workspace.importantFacts, options.keepId, options.expanded), hasDraftNode };
}

export function distinguishingAnswer(node, confirmedNodes) {
  const siblings = node.questionBatch
    ? confirmedNodes.filter(
        (other) =>
          other.id !== node.id && other.parentId === node.parentId && other.title === node.title && other.questionBatch,
      )
    : [];
  return node.questionBatch?.answers?.find(({ value }, index) =>
    siblings.some((sibling) => sibling.questionBatch.answers?.[index]?.value !== value),
  )?.value;
}

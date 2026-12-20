import { useEffect, useRef, useState } from "react";
import { requestOrchestration, snapshotWorkspace } from "../lib/orchestrate.js";

export function useTradeoffCanvas(workspace, enabled) {
  const [completed, setCompleted] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const snapshot = snapshotWorkspace(workspace);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const key = JSON.stringify([
    workspace.id,
    snapshot.memoryContext,
    snapshot.title,
    snapshot.goal,
    snapshot.nodeTitle,
    snapshot.card,
    snapshot.decisionStage?.answers,
    snapshot.nodes.map(({ id }) => id),
    snapshot.candidates,
    snapshot.criteria,
    snapshot.cells,
    snapshot.background?.findings,
    attempt,
  ]);
  const ready = completed?.key === key;
  useEffect(() => {
    if (!enabled || ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await requestOrchestration(
          {
            revision: String(workspace.revision || 0),
            trigger: { type: "tradeoff-canvas" },
            workspace: snapshotRef.current,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const board = result.board;
        setCompleted({ key, board: board?.focus && board.steps?.length ? board : null });
      } catch {
        if (!controller.signal.aborted) setCompleted({ key, board: null });
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, key, ready]);
  return {
    board: ready ? completed.board : null,
    drawing: enabled && !ready,
    retry: ready && !completed.board && enabled ? () => setAttempt((value) => value + 1) : undefined,
  };
}

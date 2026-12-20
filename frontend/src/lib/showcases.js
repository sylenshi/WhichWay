import study from "./study-sample.json" with { type: "json" };
import career from "./career-sample.json" with { type: "json" };

// Read-only snapshots from fictional conversations. Navigation never triggers a model request.
export const conversationShowcase = {
  id: "ws-showcase-chat",
  title: "升学规划",
  showcase: "conversation",
  formed: false,
  sources: study.sources,
  chat: study.chat.map(message => message.insight
    ? { ...message, insight: { ...message.insight, status: "待确认" } }
    : message),
};

export function studyPanel() {
  return {
    ...structuredClone(study),
    id: conversationShowcase.id,
    title: study.chat.at(-1).insight.foundation.title,
    showcase: "decision",
  };
}

export const careerShowcase = {
  ...career,
  decisionNodes: career.decisionNodes.map(({ snapshot, ...node }) => ({
    ...node,
    snapshot: {
      title: "求职规划",
      candidates: career.candidates,
      criteria: career.criteria,
      cells: career.cells,
      ...snapshot,
      chat: career.chat.slice(0, snapshot.messageCount),
    },
  })),
  id: "ws-job",
  title: "求职规划",
  showcase: "decision",
};

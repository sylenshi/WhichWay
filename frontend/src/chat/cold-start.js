export const maxColdTurns = 5;

export function coldTurns(workspace) {
  return workspace.coldStartTurns ?? (workspace.chat || []).filter(({ who }) => who === "you").length;
}

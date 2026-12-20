import { conditionSlot } from "./decision-memory.js";
import { entryLimit, memoryLimit, memorySections } from "./memory-config.js";

// Similarity is advisory. Only an exact repeat can be skipped without reconciling its meaning.
function signature(text) {
  const compact = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s，。！、,.!?]/g, "")
    .replace(/(?:我|本人|希望|想要|倾向于|更喜欢|优先考虑|优先|比较喜欢|喜欢)/g, "")
    .replace(/上班|就业|求职/g, "工作")
    .replace(/不超过|不能超过|至多|上限为?|最多/g, "≤")
    .replace(/远程办公|居家办公|在家办公/g, "远程")
    .replace(/(?:工作地点|意向城市|求职城市)[：:]?/g, "");
  const pairs = new Set();
  for (let i = 1; i < compact.length; i++) pairs.add(compact.slice(i - 1, i + 1));
  return { compact, pairs, slot: conditionSlot(text) };
}

function similar(a, b) {
  if (a.compact && a.compact === b.compact) return true;
  const size = a.pairs.size + b.pairs.size;
  if (size < 6) return false;
  let common = 0;
  for (const pair of a.pairs) if (b.pairs.has(pair)) common++;
  return (2 * common) / size >= 0.7;
}

export function reviewRows(entries, changes) {
  const pool = entries.map((item) => ({ item, key: signature(item.text) }));
  return changes.map((change) => {
    const old = entries.find((item) => item.id === change.id);
    const row = {
      ...change,
      section: change.section || old?.section,
      selected: true,
      old,
      original: change.text,
      text: change.text || old?.text || "",
    };
    if (change.operation === "remove") return row;
    const key = signature(row.text);
    const others = pool.filter(({ item }) => !old || item.id !== old.id);
    const exact = others.find(({ item }) => item.text.trim() === row.text.trim() && item.section === row.section);
    const near = others.find((candidate) => similar(key, candidate.key));
    const sameSlot = key.slot && others.find((candidate) => candidate.key.slot === key.slot);
    const match = exact || near || sameSlot;
    if (match) {
      row.match = match.item;
      row.note = exact ? "内容重复" : near ? "表述相近，请核对" : "同一条件可能冲突";
      row.selected = false;
    } else if (row.section === "其他") row.note = "请核对分类";
    if (!exact) pool.push({ item: { text: row.text, section: row.section }, key });
    return row;
  });
}

export function reviewedChanges(entries, rows) {
  const edits = [];
  const targets = new Set();
  let count = entries.length;
  for (const row of rows.filter((r) => r.selected)) {
    const { operation, id, section, warning, checked, original, origin, evidence, date } = row;
    const text = row.text.trim();
    const old = entries.find((item) => item.id === id);
    if (operation !== "add" && (!old || targets.has(id))) return { error: "原记录不存在或被多次修改，请重新选择。" };
    if (operation !== "add") targets.add(id);
    if (operation === "remove") {
      edits.push({ operation, id });
      count--;
      continue;
    }
    if (!text || text.length > entryLimit || !memorySections.includes(section))
      return { error: "请检查分类和正文长度。" };
    if (warning && !checked) return { error: "请逐条核对有差异的原文。" };
    if (old && old.text === text && old.section === section) continue;
    if (operation === "add") count++;
    edits.push({
      operation,
      id,
      section,
      text,
      date,
      origin,
      evidence,
      modified: origin !== "manual" && text !== original,
    });
  }
  if (!count && entries.length > 1) return { error: "请使用重置清空全部记忆。" };
  if (count > memoryLimit)
    return { error: "最多保存 " + memoryLimit + " 条，请减少 " + (count - memoryLimit) + " 条。" };
  const key = ({ section, text }) => JSON.stringify([section, text.trim()]);
  const seen = new Set(entries.filter(({ id }) => !targets.has(id) || !edits.some((edit) => edit.id === id)).map(key));
  for (const change of edits) {
    if (change.operation === "remove") continue;
    if (seen.has(key(change))) return { error: "存在完全相同的记录，请修改或取消勾选。" };
    seen.add(key(change));
  }
  return { edits };
}

import { entryLimit, memoryLimit, memorySections } from "./memory-config.js";

export const emptyMemoryProfile = { entries: [], revision: 0 };
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const markers = new Set(memorySections);

export const origins = { resume: "简历", import: "外部导入", manual: "手动添加", assistant: "AI 编辑" };
function provenance(item) {
  if (!Object.hasOwn(origins, item.origin)) return {};
  return {
    origin: item.origin,
    ...(item.origin === "resume" && typeof item.evidence === "string" && { evidence: item.evidence.slice(0, 600) }),
    ...(item.modified && { modified: true }),
  };
}

export function memoryEditInput(entries) {
  return entries.map(({ id, section, text, date }) => ({ id, section, text, date }));
}

export function normalizeMemoryProfile(value) {
  const entries = Array.isArray(value?.entries)
    ? value.entries
        .filter(
          (item) =>
            typeof item?.id === "string" &&
            markers.has(item.section) &&
            typeof item.text === "string" &&
            item.text.trim() &&
            item.text.length <= entryLimit,
        )
        .slice(0, memoryLimit)
        .map(({ id, section, text, date, ...source }) => ({
          ...provenance(source),
          id,
          section,
          text,
          date: typeof date === "string" && datePattern.test(date) ? date : undefined,
        }))
    : [];
  return {
    entries,
    revision: Number.isSafeInteger(value?.revision) && value.revision >= 0 ? value.revision : 0,
  };
}

export function readMemoryImport(raw) {
  const fenced = raw.match(/```[^\n]*\n([\s\S]*?)```/);
  const lines = (fenced?.[1] ?? raw).split(/\r?\n/);
  const entries = [];
  let section = "其他";
  const aliases = { 个人偏好: "偏好", 个人信息: "身份", 教育背景: "身份", 工作经历: "职业", 项目经历: "项目" };
  for (const line of lines) {
    let clean = line.trim();
    const heading = clean
      .replace(/^#+\s*/, "")
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/[：:]$/, "")
      .trim();
    const [label, ...rest] = heading.split(/[：:]/);
    const category = Object.hasOwn(aliases, label) ? aliases[label] : label;
    if (markers.has(category)) {
      section = category;
      clean = rest.join("：").trim();
    } else if (/^#|[：:]$/.test(clean)) {
      section = "其他";
      if (!rest.length) continue;
    }
    if (!clean) continue;
    const dated = clean.match(/^\[(\d{4}-\d{2}-\d{2}|unknown)\]\s*[-–—]\s*(.+)$/i);
    const text = (dated ? dated[2] : clean.replace(/^[-*]\s+/, "")).trim();
    if (text) entries.push({ section, date: dated?.[1], text, origin: "import" });
  }
  return entries;
}

export function mergeMemoryEntries(current, incoming) {
  const next = [...current];
  for (const item of incoming) {
    const text = item.text?.trim();
    if (!markers.has(item.section) || !text || text.length > entryLimit || next.length >= memoryLimit) continue;
    if (next.some((entry) => entry.section === item.section && entry.text === text)) continue;
    next.push({
      ...provenance(item),
      id: crypto.randomUUID(),
      section: item.section,
      text,
      ...(typeof item.date === "string" && datePattern.test(item.date) && { date: item.date }),
    });
  }
  return next;
}

export function applyMemoryEdits(entries, edits) {
  const targets = new Set();
  const updated = new Map();
  const added = [];
  for (const change of edits) {
    const { id, operation } = change;
    const old = entries.find((item) => item.id === id);
    if (operation !== "add") {
      if (!old || targets.has(id)) return entries;
      targets.add(id);
    }
    if (operation === "remove") continue;
    const text = change.text?.trim();
    const section = change.section || old?.section;
    if (!markers.has(section) || !text || text.length > entryLimit) return entries;
    if (operation === "add") {
      added.push({ ...change, section, text });
    } else if (operation === "replace") {
      if (old.text === text && old.section === section) {
        updated.set(id, old);
        continue;
      }
      const source = ["resume", "import"].includes(change.origin) ? provenance(change) : provenance(old);
      updated.set(id, { id, section, text, ...source, modified: true, date: new Date().toISOString().slice(0, 10) });
    } else return entries;
  }
  const kept = entries
    .filter(({ id }) => !targets.has(id) || updated.has(id))
    .map((item) => updated.get(item.id) || item);
  for (const item of updated.values()) {
    if (kept.some((other) => other.id !== item.id && item.section === other.section && item.text === other.text))
      return entries;
  }
  const next = mergeMemoryEntries(kept, added);
  return next.length === kept.length + added.length ? next : entries;
}

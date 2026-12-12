import { contextLimit, entryLimit, memoryLimit, memorySections } from "../../../shared/memory.mjs";

export const emptyMemoryProfile = { entries: [], revision: 0 };
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const markers = new Set(memorySections);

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
        .map(({ id, section, text, date }) => ({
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
  for (const line of lines) {
    const clean = line.trim();
    const heading = clean
      .replace(/^#+\s*/, "")
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/[：:]$/, "")
      .trim();
    if (markers.has(heading)) {
      section = heading;
      continue;
    }
    if (!clean) continue;
    const dated = clean.match(/^\[(\d{4}-\d{2}-\d{2}|unknown)\]\s*[-–—]\s*(.+)$/i);
    const text = (dated ? dated[2] : clean.replace(/^[-*]\s+/, "")).trim();
    if (text) entries.push({ section, date: dated?.[1], text });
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
      id: crypto.randomUUID(),
      section: item.section,
      text,
      ...(typeof item.date === "string" && datePattern.test(item.date) && { date: item.date }),
    });
  }
  return next;
}

export function applyMemoryEdits(entries, edits) {
  let next = entries;
  for (const edit of edits) {
    if (edit.operation === "add") {
      next = mergeMemoryEntries(next, [edit]);
    } else if (edit.operation === "remove") {
      next = next.filter(({ id }) => id !== edit.id);
    } else if (edit.operation === "replace") {
      const text = edit.text?.trim();
      if (!text || text.length > entryLimit) continue;
      next = next.map((item) => (item.id === edit.id ? { ...item, text } : item));
    }
  }
  return next;
}

export function memoryForChat(profile = emptyMemoryProfile) {
  const sections = [];
  let remaining = contextLimit;
  for (const section of memorySections) {
    const rows = profile.entries.filter((item) => item.section === section);
    const lines = [];
    for (const { text } of rows) {
      if (text.length + 4 > remaining) continue;
      remaining -= text.length + 4;
      lines.push(`- ${text}`);
    }
    if (lines.length) sections.push(`${section}\n${lines.join("\n")}`);
  }
  return sections.join("\n\n").slice(0, contextLimit);
}

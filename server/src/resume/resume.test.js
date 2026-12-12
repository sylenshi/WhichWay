import assert from "node:assert/strict";
import { test } from "node:test";
import { resumeDocxType, resumePdfType, resumeTextLimit } from "../../../shared/resume.mjs";
import { extractResumeText, supportedResumeEntries } from "./parse.js";

const signal = new AbortController().signal;
const docx = Buffer.from(
  "UEsDBBQAAAAIAEFngV1rSEIhqQAAAOIAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK1GoyM3JK7Yqt1XKKCkpsNLXL07OSM1NLNbLL0jNA8ql5RflJpYAuUXp+uX5RSkFRfnJqcXFmXnpuTn6RgYGZvq5iZl5SnY25VZJ+SmVILoARBSBiBK7p7P3Pdm57OWyNgW1xNwCa4VnUzc86133cuHO57PX2eiDVIDIIjBZgK45KDWlNDk1RaE8MbNEIalSwchUFYsefZjN+ghf2QEAUEsBAhQDFAAAAAgAQWeBXWtIQiGpAAAA4gAAABEAAAAAAAAAAAAAAIABAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAANgAAAAAAA==",
  "base64",
);

function pdfWithText(text) {
  const content = `BT /F1 12 Tf 30 80 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += "xref\n0 6\n0000000000 65535 f \n";
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test("resume extraction preserves text and rejects documents with no readable text", async () => {
  assert.equal(
    await extractResumeText(pdfWithText("Reduced wait by 25%"), resumePdfType, signal),
    "Reduced wait by 25%",
  );
  await assert.rejects(extractResumeText(pdfWithText(""), resumePdfType, signal), { status: 422 });
  assert.equal(await extractResumeText(docx, resumeDocxType, signal), "图书馆 & 数据项目\nReduced wait by 25%");
  await assert.rejects(extractResumeText(Buffer.from("not a Word file"), resumeDocxType, signal), { status: 422 });
});

test("pasted resume text has a size limit and must be a JSON string field", async () => {
  assert.equal(await extractResumeText(Buffer.from('{"text":"  实习经历  "}'), "application/json", signal), "实习经历");
  await assert.rejects(extractResumeText(Buffer.from('{"text":42}'), "application/json", signal), { status: 400 });
  const oversized = Buffer.from(JSON.stringify({ text: "字".repeat(resumeTextLimit + 1) }));
  await assert.rejects(extractResumeText(oversized, "application/json", signal), { status: 413 });
});

test("resume proposals require a matching source quote and deduplicate repeated memories", () => {
  const entry = { section: "项目", text: "将等待时间缩短了 25%。", evidence: "Reduced wait by 25%" };
  const unsupported = { ...entry, text: "将等待时间缩短了 50%。", evidence: "Reduced wait by 50%" };
  assert.deepEqual(supportedResumeEntries("Alex Example\nReduced wait\nby 25%\n", [entry, entry, unsupported]), [
    entry,
  ]);
});

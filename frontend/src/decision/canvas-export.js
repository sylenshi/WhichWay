import { toCanvas } from "html-to-image";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";

function imageBlob(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error("image too large")))),
  );
}

// 按行和证据块分页，超长段落尽量从行间断开。
export function pageCuts(height, limit, boxes, lines) {
  const cuts = [0];
  while (cuts.at(-1) < height) {
    const start = cuts.at(-1);
    let end = Math.min(height, start + limit);
    for (const list of [boxes, lines]) {
      const crossing = list.find((b) => b.top > start && b.top < end && b.bottom > end);
      if (crossing) end = crossing.top;
    }
    cuts.push(end);
  }
  return cuts;
}
function measure(root) {
  const origin = root.getBoundingClientRect();
  const rect = (r) => ({
    left: r.left - origin.left,
    top: Math.floor(r.top - origin.top),
    bottom: Math.ceil(r.bottom - origin.top),
    width: r.width,
  });
  const boxes = [...root.querySelectorAll("[data-unit],footer")].map((el) => rect(el.getBoundingClientRect()));
  const lines = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    range.selectNodeContents(walker.currentNode);
    lines.push(...Array.from(range.getClientRects(), rect));
  }
  const links = [...root.querySelectorAll("a[href]")].flatMap((a) =>
    Array.from(a.getClientRects(), (r) => ({ ...rect(r), href: a.href })),
  );
  return { boxes, lines, links };
}
async function pdfBlob(root, width, height) {
  const pdf = await PDFDocument.create();
  const { boxes, lines, links } = measure(root);
  const pageWidth = Math.max(595, width * 0.65 + 48);
  const scale = (pageWidth - 48) / width;
  const cuts = pageCuts(height, Math.floor(794 / scale), boxes, lines);
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1],
      end = cuts[i];
    const page = pdf.addPage([pageWidth, 842]);
    const part = await toCanvas(root, {
      width,
      height: end - start,
      pixelRatio: 2,
      backgroundColor: "#fff",
      skipFonts: true,
      style: { height: height + "px", transform: "translateY(-" + start + "px)", transformOrigin: "top left" },
    });
    const img = await pdf.embedPng(await (await imageBlob(part)).arrayBuffer());
    page.drawImage(img, {
      x: 24,
      y: 818 - (end - start) * scale,
      width: pageWidth - 48,
      height: (end - start) * scale,
    });
    const annotations = links
      .filter((l) => l.top >= start && l.top < end)
      .map((l) =>
        pdf.context.register(
          pdf.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Border: [0, 0, 0],
            Rect: [
              24 + l.left * scale,
              818 - (l.bottom - start) * scale,
              24 + (l.left + l.width) * scale,
              818 - (l.top - start) * scale,
            ],
            A: { S: "URI", Type: "Action", URI: PDFString.of(l.href.replaceAll("(", "%28").replaceAll(")", "%29")) },
          }),
        ),
      );
    page.node.set(PDFName.of("Annots"), pdf.context.obj(annotations));
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}
export async function exportCanvas(root, title, format) {
  await document.fonts.ready;
  const width = root.scrollWidth,
    height = root.scrollHeight;
  const ratio = Math.min(2, 16000 / height, 16000 / width, Math.sqrt(48000000 / (height * width)));
  const blob =
    format === "PNG"
      ? await imageBlob(
          await toCanvas(root, { width, height, pixelRatio: ratio, backgroundColor: "#fff", skipFonts: true }),
        )
      : await pdfBlob(root, width, height);
  const a = document.createElement("a");
  a.download = title.replace(/[<>:"/\\|?*]/g, "_") + "." + format.toLowerCase();
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

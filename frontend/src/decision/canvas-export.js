import graphStyles from "./decision-graph.css?inline";
import canvasStyles from "./canvas.css?inline";

// 仅复制已渲染的只读快照。独立打印文档不受弹窗高度、滚动容器和工作区布局影响。
export function printCanvas(frame, preview, title) {
  const doc = frame.contentDocument;
  doc.documentElement.lang = "zh-CN";
  doc.title = title;
  const style = doc.createElement("style");
  style.textContent = graphStyles + canvasStyles + `
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    body, h2, h3, h4, blockquote, p { margin: 0; }
    body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; }
    body.cv-panel { padding: 0; margin: 0; border: 0; }
    .cv-print, .cv-sheet { width: 100%; min-width: 0 !important; }
    .cv-sheet .cv-view { border: 0; padding: 0; }
    .cv-sheet table { min-width: 0 !important; }
    .cv-sheet :is(td, th) { min-width: 0; padding: 8px; }
    .cv-sheet thead { display: table-header-group; }
    [data-unit], tr, .cv-refs { break-inside: avoid; }
    header, h3, h4 { break-after: avoid; }
    .cv-proof a { overflow-wrap: anywhere; }
  `;
  doc.head.querySelector("style")?.remove();
  doc.head.append(style);
  doc.body.className = "cv-panel";
  doc.body.replaceChildren(doc.importNode(preview, true));
  frame.contentWindow.print();
}

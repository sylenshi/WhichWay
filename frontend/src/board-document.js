const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:;">`;

const baseStyle = `<style>
html,body{margin:0;background:#fff;color:#242b36;}
body{padding:2px 2px 8px;font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;}
img,svg,canvas{max-width:100%;height:auto;}
</style>`;

const reporter = `<script>(function(){function send(){var h=Math.max(document.body?document.body.scrollHeight:0,document.documentElement.scrollHeight||0);parent.postMessage({type:"whichway-board-height",height:h},"*");}window.addEventListener("load",send);if(window.ResizeObserver&&document.body)new ResizeObserver(send).observe(document.body);setTimeout(send,40);setTimeout(send,320);})();</script>`;

export function wrapBoardDocument(raw) {
  const trimmed = String(raw || "").trim();
  const shell = (body) =>
    `<!doctype html><html><head><meta charset="utf-8">${csp}${baseStyle}</head><body>${body}${reporter}</body></html>`;
  if (!/<html[\s>]/i.test(trimmed)) return shell(trimmed);
  let html = trimmed;
  if (/<head[\s>]/i.test(html)) html = html.replace(/<head([^>]*)>/i, `<head$1>${csp}${baseStyle}`);
  else html = html.replace(/<html([^>]*)>/i, `<html$1><head>${csp}${baseStyle}</head>`);
  if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `${reporter}</body>`);
  else html += reporter;
  return html;
}

const htmlTags = new Set("section div p h3 h4 span strong small ol ul li".split(" "));

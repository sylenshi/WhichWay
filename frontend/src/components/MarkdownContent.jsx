import ReactMarkdown from "react-markdown";
import { publicSourceUrl } from "../lib/orchestrate.js";

export const markdownText = (value) => String(value || "").replace(/[\\`*_{}[\]<>#+!|~]/g, "\\$&");

export function sourceMarkdown(sources) {
  const seen = new Set();
  const rows = [];
  for (const source of sources) {
    const url = publicSourceUrl(source.url);
    const key = url?.href || source.id;
    if (seen.has(key)) continue;
    const name = markdownText(source.title?.trim() || url?.hostname || "");
    if (!name) continue;
    seen.add(key);
    const link = url ? `[${name}](<${url.href}>)` : name;
    const date = source.date || (source.retrievedAt ? `检索于 ${source.retrievedAt.slice(0, 10)}` : "");
    const metadata = [source.kind, url?.hostname, source.author, date].filter(Boolean).map(markdownText).join(" · ");
    const excerpt = !url && source.text?.trim() ? `\n  > ${markdownText(source.text.trim().replace(/\s+/g, " "))}` : "";
    rows.push(`- ${link}${metadata ? ` · ${metadata}` : ""}${excerpt}`);
  }
  return rows.join("\n");
}

export function MarkdownContent({ children, className = "", links = true }) {
  return (
    <div className={`markdown-content ${className}`}>
      <ReactMarkdown
        skipHtml
        disallowedElements={links ? ["img", "hr"] : ["a", "img", "hr"]}
        unwrapDisallowed
        urlTransform={(value) => publicSourceUrl(value)?.href || ""}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {children || ""}
      </ReactMarkdown>
    </div>
  );
}

import { useState } from "react";
import { Button, toast } from "@heroui/react";
import { MarkdownContent, sourceMarkdown } from "../components/MarkdownContent.jsx";
import { publicSourceUrl } from "../lib/orchestrate.js";

export function DecisionWrapUp({ workspace, send, readOnly, onResume, busy, preview = null, onClosePreview }) {
  const closure = preview || workspace.closure;
  const draft = closure.status === "draft" && !readOnly && !preview;
  const [markdown, setMarkdown] = useState(closure.markdown);
  const [state, setState] = useState(closure.state || "ready");
  const [reviewCondition, setReviewCondition] = useState(closure.reviewCondition || "");
  const [reviewDate, setReviewDate] = useState(closure.reviewDate || "");
  const [editing, setEditing] = useState(false);
  const sourceIds = new Set(
    Object.values(workspace.cells || {}).flatMap((row) =>
      Object.values(row).flatMap(({ sourceIds = [] }) => sourceIds),
    ),
  );
  const citations = sourceMarkdown(
    (workspace.sources || []).filter(({ id, url }) => sourceIds.has(id) && publicSourceUrl(url)),
  );
  const text = draft ? markdown : closure.markdown;
  const exported = [
    `# ${workspace.title} · 决策纪要`,
    text,
    reviewCondition && `回看条件：${reviewCondition}`,
    reviewDate && `回看日期：${reviewDate}`,
    citations && `## 引用来源\n\n${citations}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exported);
      toast.success("已复制 Markdown");
    } catch {
      toast.danger("无法访问剪贴板，可以下载 Markdown");
    }
  };
  const download = () => {
    const href = URL.createObjectURL(new Blob([exported], { type: "text/markdown;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `${workspace.title.replace(/[<>:"/\\|?*]/g, "_")}-决策纪要.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  return (
    <section className="single-card decision-wrap-up" aria-label={preview ? "导出决策纪要" : "决策纪要"}>
      <h2 className="single-card-question">
        {draft
          ? "确认本次决策纪要"
          : closure.final
            ? "最终决策纪要"
            : closure.status === "waiting"
              ? "待回看 · 决策纪要"
              : "决策纪要"}
      </h2>
      {closure.fallback && <p className="single-card-hint">这份纪要根据当前分支记录整理。</p>}
      {draft && editing ? (
        <textarea
          aria-label="编辑决策纪要 Markdown"
          maxLength={1800}
          value={markdown}
          onChange={(event) => setMarkdown(event.target.value)}
          rows={12}
        />
      ) : (
        <MarkdownContent links={false}>{text}</MarkdownContent>
      )}
      {!!citations && <MarkdownContent>{`### 引用来源\n\n${citations}`}</MarkdownContent>}
      {draft ? (
        <div className="wrap-up-settle">
          <div className="wrap-up-modes" role="radiogroup" aria-label="接下来怎么处理">
            <label className={state === "ready" ? "is-on" : ""}>
              <input
                type="radio"
                name="wrap-up-state"
                value="ready"
                checked={state === "ready"}
                onChange={() => setState("ready")}
              />
              <span>
                <strong>确认收尾</strong>
                <small>把这次决定先记下来</small>
              </span>
            </label>
            <label className={state === "waiting" ? "is-on" : ""}>
              <input
                type="radio"
                name="wrap-up-state"
                value="waiting"
                checked={state === "waiting"}
                onChange={() => setState("waiting")}
              />
              <span>
                <strong>等条件再回看</strong>
                <small>条件变了再沿着这条路继续</small>
              </span>
            </label>
          </div>
          {state === "waiting" && (
            <div className="wrap-up-review">
              <label>
                回看条件
                <input
                  maxLength={200}
                  placeholder="例如：拿到方向更匹配的 offer"
                  value={reviewCondition}
                  onChange={(event) => setReviewCondition(event.target.value)}
                />
              </label>
              <label>
                回看日期
                <input
                  type="date"
                  aria-label="回看日期"
                  value={reviewDate}
                  onChange={(event) => setReviewDate(event.target.value)}
                />
              </label>
            </div>
          )}
          <div className="wrap-up-actions">
            <Button
              size="sm"
              isDisabled={busy || !markdown.trim() || (state === "waiting" && !reviewCondition.trim() && !reviewDate)}
              onPress={() => send("CONFIRM_WRAP_UP", { state, markdown, reviewCondition, reviewDate })}
            >
              {state === "waiting" ? "设为待回看" : "确认收尾"}
            </Button>
            <div className="wrap-up-quiet">
              <Button size="sm" variant="ghost" onPress={() => setEditing(!editing)}>
                {editing ? "预览" : "编辑纪要"}
              </Button>
              <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => send("DISMISS_WRAP_UP")}>
                继续讨论
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {(reviewCondition || reviewDate) && (
            <p className="single-card-hint">{[reviewCondition, reviewDate].filter(Boolean).join(" · ")}</p>
          )}
          <div className="wrap-up-actions">
            <div className="wrap-up-quiet">
              <Button size="sm" variant="ghost" onPress={copy}>
                复制 Markdown
              </Button>
              <Button size="sm" variant="ghost" onPress={download}>
                下载 .md
              </Button>
            </div>
            {onClosePreview && (
              <Button size="sm" variant="secondary" onPress={onClosePreview}>
                {workspace.closure ? "返回当前纪要" : "返回当前问题"}
              </Button>
            )}
            {onResume && closure.status !== "draft" && (
              <Button size="sm" isDisabled={busy} onPress={onResume}>
                {closure.automatic ? "继续讨论" : "从纪要继续"}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

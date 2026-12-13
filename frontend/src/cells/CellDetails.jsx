import { useEffect, useState } from "react";
import { Button, toast } from "@heroui/react";
import { Pencil, X } from "lucide-react";
import { VerificationItem } from "../decision/DecisionChoice.jsx";
import { detailKey, publicSourceUrl, referenceDetailRequest, requestOrchestration } from "../lib/orchestrate.js";
import { MarkdownContent, markdownText } from "../components/MarkdownContent.jsx";
import { sourceMeta } from "../documents/SourceLibrary.jsx";

// 格点引用的一条来源：有公开链接的排前面，没有链接的个人记录只留原文。
const referenceEntry = (source) => {
  const url = publicSourceUrl(source.url);
  const entry = {
    ...source,
    title: source.title?.trim() || "",
    text: source.text?.trim() || "",
    url: url?.href,
    meta: sourceMeta(source, url),
  };
  return entry.title || entry.text || entry.url ? entry : null;
};

function ReferenceRow({ entry, action }) {
  const [open, setOpen] = useState(false);
  const excerpt = entry.text.replace(/\s+/g, " ");
  const name = entry.title || (entry.url ? new URL(entry.url).hostname : "");
  return (
    <li className="reference-source">
      <div className="reference-source-body">
        {entry.url ? (
          <a href={entry.url} target="_blank" rel="noopener noreferrer">
            {name}
          </a>
        ) : (
          name && <strong className="reference-source-title">{name}</strong>
        )}
        {entry.meta && <small>{entry.meta}</small>}
        {/* 公开资料的摘要默认收起；个人记录本来就只有原文，直接显示。 */}
        {entry.url && excerpt && (
          <button type="button" className="reference-source-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "收起摘要" : "查看摘要"}
          </button>
        )}
        {entry.excerpt && open && <small className="reference-source-excerpt">原文节选 · {entry.excerpt}</small>}
        {excerpt && (!entry.url || open) && <small className="reference-source-excerpt">{excerpt}</small>}
      </div>
      {action && (
        <button
          type="button"
          className={`reference-source-${action.kind}`}
          aria-label={`${action.label}：${name || "未命名资料"}`}
          onClick={action.run}
        >
          {action.kind === "remove" ? <X size={13} aria-hidden="true" /> : action.label}
        </button>
      )}
    </li>
  );
}

// 「添加引用」的选择列表：参考源和个人记录里还没挂到这格的那部分。
export function ReferencePicker({ entries, onPick, onCancel }) {
  return (
    <ul className="reference-source-picker" aria-label="可添加的引用">
      {entries.map((entry) => (
        <ReferenceRow
          key={entry.id}
          entry={entry}
          action={{ kind: "add", label: "添加", run: () => onPick(entry.id) }}
        />
      ))}
      <li>
        <button type="button" className="reference-source-toggle" onClick={onCancel}>
          取消
        </button>
      </li>
    </ul>
  );
}

export function CellDetails({ workspace, selection, readOnly = false, generateMarkdown = false, send }) {
  const [drafts, setDrafts] = useState({});
  const draftKey = JSON.stringify([workspace.id, selection?.candidateId || "", selection?.criterionId || ""]);
  const field = (name, fallback) => [
    drafts[draftKey]?.[name] ?? fallback,
    (value) =>
      setDrafts((all) => ({
        ...all,
        [draftKey]: { ...all[draftKey], [name]: value },
      })),
  ];
  const [addingCellAction, setAddingCellAction] = field("addingCellAction", false);
  const [cellActionDraft, setCellActionDraft] = field("cellActionDraft", "");
  const [assessment, setAssessment] = field("assessment", null);

  const candidate = (workspace.candidates || []).find((c) => c.id === selection?.candidateId);
  const criterion = (workspace.criteria || []).find((c) => c.id === selection?.criterionId);
  const cell = candidate && criterion ? workspace.cells?.[candidate.id]?.[criterion.id] || {} : null;
  const cellStatus = cell?.status || "待核实";
  const note = cell?.text?.trim() || cell?.summary?.trim() || "";
  const standard = criterion?.description?.trim();
  const cellSources = [...new Set([...(cell?.sourceIds || []), ...(cell?.consultedSourceIds || [])])]
    .map((id) => (workspace.sources || []).find((x) => x.id === id))
    .filter(Boolean)
    .map(referenceEntry)
    .filter(Boolean)
    .sort((a, b) => Number(Boolean(b.url)) - Number(Boolean(a.url)));
  const cellActions = (workspace.actions || []).filter(
    (a) =>
      a.status !== "已完成" &&
      candidate &&
      criterion &&
      a.candidateId === candidate.id &&
      a.criterionId === criterion.id,
  );
  const supportingIds = new Set(cell?.sourceIds || []);
  const body =
    generateMarkdown && selection ? JSON.stringify(referenceDetailRequest(workspace, selection, cellSources)) : null;
  // 解读存在工作区里：浮窗关掉再打开，或者请求被取消，都不用重新生成。
  const key = body && body !== "null" ? detailKey(body) : "";
  const cached = key && cell?.detail?.key === key ? cell.detail : null;
  useEffect(() => {
    if (!key || cached) return;
    const controller = new AbortController();
    requestOrchestration(JSON.parse(body), controller.signal)
      .then((result) => {
        if (controller.signal.aborted || !result.markdown) return;
        send("SET_CELL_DETAIL", {
          candidateId: selection.candidateId,
          criterionId: selection.criterionId,
          key,
          markdown: result.markdown,
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [key, Boolean(cached)]);
  const savedText = [note, standard && !note.includes(standard) ? standard : ""]
    .filter(Boolean)
    .map(markdownText)
    .join("\n\n");
  const markdown = cached ? cached.markdown || savedText : savedText;
  const supporting = cellSources.filter(({ id }) => supportingIds.has(id));
  const consulting = cellSources.filter(({ id }) => !supportingIds.has(id));
  // 可以补挂到这格的来源：参考源和个人记录里还没出现在这格的那部分。
  const linked = new Set(cellSources.map(({ id }) => id));
  const addable = (workspace.sources || [])
    .filter((source) => !linked.has(source.id))
    .map(referenceEntry)
    .filter(Boolean);
  const [picking, setPicking] = useState(false);

  const createCellAction = () => {
    if (!cellActionDraft.trim() || !candidate || !criterion) return;
    send("ADD_ACTION", {
      title: cellActionDraft.trim(),
      candidateId: candidate.id,
      criterionId: criterion.id,
      due: "近期",
    });
    toast.success("已添加待核实项");
    setCellActionDraft("");
    setAddingCellAction(false);
  };

  if (!candidate || !criterion) return null;
  return (
    <div className="cell-inspector editorial-inspector">
      <header className="reference-header">
        <div>
          <p>{candidate.name}</p>
          <h3>{criterion.name}</h3>
        </div>
        {!readOnly && !assessment && (
          <button
            type="button"
            className="reference-edit"
            onClick={() => setAssessment({ text: note, status: cellStatus })}
          >
            <Pencil size={13} aria-hidden="true" /> 编辑
          </button>
        )}
      </header>

      <div className="reference-reading">
        {!readOnly && assessment ? (
          <form
            className="reference-editor"
            onSubmit={(event) => {
              event.preventDefault();
              send("SAVE_CELL_ASSESSMENT", { candidateId: candidate.id, criterionId: criterion.id, ...assessment });
              setAssessment(null);
            }}
          >
            <label>
              说明
              <textarea
                autoFocus
                rows={3}
                value={assessment.text}
                onChange={(event) => setAssessment({ ...assessment, text: event.target.value })}
              />
            </label>
            {cellStatus !== "个人取舍" && (
              <label>
                对照表判定
                <select
                  value={assessment.status}
                  onChange={(event) => setAssessment({ ...assessment, status: event.target.value })}
                >
                  {["满足", "部分满足", "不满足", "待核实"].map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </label>
            )}
            <div className="reference-editor-actions">
              <Button size="sm" type="submit">
                保存
              </Button>
              <Button size="sm" variant="ghost" onPress={() => setAssessment(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : markdown ? (
          <MarkdownContent links={false}>{markdown}</MarkdownContent>
        ) : (
          <p className="reference-empty">还没有说明。</p>
        )}
      </div>

      {(supporting.length > 0 || consulting.length > 0 || (!readOnly && addable.length > 0)) && (
        <section className="reference-citations" aria-label="引用来源">
          {supporting.length > 0 && (
            <>
              <h3>引用来源</h3>
              <ul>
                {supporting.map((entry) => (
                  <ReferenceRow
                    key={entry.id}
                    entry={entry}
                    action={
                      !readOnly && {
                        kind: "remove",
                        label: "移除引用",
                        run: () =>
                          send("DETACH_CELL_SOURCE", {
                            candidateId: candidate.id,
                            criterionId: criterion.id,
                            sourceId: entry.id,
                          }),
                      }
                    }
                  />
                ))}
              </ul>
            </>
          )}
          {consulting.length > 0 && (
            <>
              <h3>同次检索的其他来源</h3>
              <ul>
                {consulting.map((entry) => (
                  <ReferenceRow
                    key={entry.id}
                    entry={entry}
                    action={
                      !readOnly && {
                        kind: "remove",
                        label: "移除引用",
                        run: () =>
                          send("DETACH_CELL_SOURCE", {
                            candidateId: candidate.id,
                            criterionId: criterion.id,
                            sourceId: entry.id,
                          }),
                      }
                    }
                  />
                ))}
              </ul>
            </>
          )}
          {!readOnly &&
            (picking ? (
              <ReferencePicker
                entries={addable}
                onPick={(sourceId) => {
                  send("ATTACH_CELL_SOURCE", { candidateId: candidate.id, criterionId: criterion.id, sourceId });
                  setPicking(false);
                }}
                onCancel={() => setPicking(false)}
              />
            ) : (
              addable.length > 0 && (
                <button type="button" className="cell-todo-add" onClick={() => setPicking(true)}>
                  + 添加引用
                </button>
              )
            ))}
        </section>
      )}

      {(cellActions.length > 0 || (!readOnly && assessment)) && (
        <section className="reference-actions">
          {cellActions.length > 0 && (
            <>
              <h4 className="insp-label">待核实事项</h4>
              <div className="insp-todo-list">
                {cellActions.map((act) => {
                  const [draft, setDraft] = field(`action:${act.id}`, {});
                  return (
                    <VerificationItem
                      readOnly={readOnly}
                      key={act.id}
                      action={act}
                      send={send}
                      draft={draft}
                      onDraftChange={setDraft}
                    />
                  );
                })}
              </div>
            </>
          )}
          {!readOnly &&
            assessment &&
            (addingCellAction ? (
              <div className="cell-todo-reply">
                <input
                  value={cellActionDraft}
                  placeholder="输入要问清的问题…"
                  onChange={(e) => setCellActionDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) createCellAction();
                  }}
                />
                <Button size="sm" isDisabled={!cellActionDraft.trim()} onPress={createCellAction}>
                  添加
                </Button>
                <Button size="sm" variant="ghost" onPress={() => setAddingCellAction(false)}>
                  取消
                </Button>
              </div>
            ) : (
              <button type="button" className="cell-todo-add" onClick={() => setAddingCellAction(true)}>
                + 新增待核实事项
              </button>
            ))}
        </section>
      )}
    </div>
  );
}

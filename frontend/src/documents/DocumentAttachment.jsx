import { authenticatedFetch } from "../lib/authenticated-fetch.js";
import { useEffect, useRef, useState } from "react";
import { FileText, Plus, X } from "lucide-react";
import {
  documentEndpoint,
  documentFileLimit,
  documentNameLimit,
  documentTooLargeMessage,
  documentType,
  documentTypes,
  documentUnsupportedTypeMessage,
} from "../../../shared/document.mjs";
import "./document-attachment.css";

export const documentOnlyMessage = "请读一下这份资料，帮我梳理其中与决策有关的信息。";

export function useDocumentAttachment() {
  const input = useRef(null);
  const request = useRef(null);
  const [draft, setDraft] = useState(null);
  useEffect(() => () => request.current?.abort(), []);

  const clear = () => {
    request.current?.abort();
    request.current = null;
    setDraft(null);
  };
  const select = (file) => {
    if (!file) return;
    request.current?.abort();
    request.current = null;
    const type = documentType(file.name);
    const error = !type
      ? documentUnsupportedTypeMessage
      : file.size > documentFileLimit
        ? documentTooLargeMessage
        : !file.size
          ? "文档为空。"
          : "";
    setDraft({ file, type, error });
  };
  const parse = async () => {
    if (!draft?.type || draft.file.size > documentFileLimit || !draft.file.size || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDraft({ ...draft, pending: true, error: "" });
    try {
      const response = await authenticatedFetch(documentEndpoint, {
        method: "POST",
        headers: { "Content-Type": draft.type },
        body: draft.file,
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "文档解析失败，请重试。");
      if (!controller.signal.aborted) setDraft({ ...draft, pending: false, result });
    } catch (error) {
      if (!controller.signal.aborted) {
        setDraft({
          ...draft,
          pending: false,
          error:
            error instanceof SyntaxError || error instanceof TypeError
              ? "文档解析服务暂不可用，请重试。"
              : error.message,
        });
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  };
  const attachment = draft?.result?.text
    ? {
        name: draft.file.name.slice(0, documentNameLimit),
        text: draft.result.text,
        truncated: draft.result.truncated,
      }
    : undefined;
  return { input, draft, ready: !draft || Boolean(attachment), attachment, select, parse, clear };
}

export function DocumentUploadButton({ document, disabled }) {
  return (
    <>
      <input
        ref={document.input}
        type="file"
        hidden
        accept={Object.keys(documentTypes)
          .map((ext) => `.${ext}`)
          .join(",")}
        onChange={(event) => {
          document.select(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        className="cabin-plus document-upload"
        disabled={disabled}
        aria-label="上传文档"
        title="上传 PDF、DOCX 或文本（最多 10 MB）"
        onClick={() => document.input.current?.click()}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </>
  );
}

export function DocumentDraft({ document }) {
  const { draft } = document;
  if (!draft) return null;
  const { file, type, result, pending, error } = draft;
  return (
    <div className="document-draft">
      <div className="document-heading">
        <FileText size={15} aria-hidden="true" />
        <strong title={file.name}>{file.name}</strong>
        {!result && type && file.size > 0 && file.size <= documentFileLimit && !pending && (
          <button type="button" onClick={document.parse}>
            {error ? "重试解析" : "解析文档"}
          </button>
        )}
        <button type="button" aria-label={pending ? "取消解析并移除文档" : "移除文档"} onClick={document.clear}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      {pending && <p role="status">正在解析文档…</p>}
      {error && <p role="alert">{error}</p>}
      {!pending && !result && type === documentTypes.pdf && <p>点击解析后，PDF 将发送给知乎处理。</p>}
      {result && (
        <details className="document-preview">
          <summary>查看解析内容</summary>
          {result.text && <pre>{result.text}</pre>}
          {result.truncated && <p>预览保留前 60,000 字符。发送后，小径会在对话上下文中读取节选。</p>}
          {result.figures?.map(({ page, mediaType, data }, index) => (
            <img key={index} src={`data:${mediaType};base64,${data}`} alt={`第 ${page} 页的提取图片`} loading="lazy" />
          ))}
          {result.figureCount > (result.figures?.length || 0) && <p>部分图片超过预览范围。</p>}
        </details>
      )}
      {result?.text && <p role="status">解析完成。发送后，小径可参考文档文字节选。</p>}
      {result && !result.text && <p role="status">只提取到图片。可以查看预览。请移除文档后，将关键信息写进消息。</p>}
    </div>
  );
}

export function SentDocument({ attachment }) {
  if (!attachment?.text) return null;
  return (
    <details className="document-preview document-sent">
      <summary>{attachment.name}</summary>
      <pre>{attachment.text}</pre>
      {attachment.truncated && <small>已保留文档的前 60,000 字符。</small>}
    </details>
  );
}

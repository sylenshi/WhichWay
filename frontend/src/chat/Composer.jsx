import { LockKeyhole } from "lucide-react";
import { useEffect, useRef } from "react";
import { DocumentDraft, DocumentUploadButton, useDocumentAttachment } from "../documents/DocumentAttachment.jsx";

export function LockedComposer({ children }) {
  return (
    <div className="cabin-composer is-locked" role="note">
      <LockKeyhole size={15} aria-hidden="true" />
      {children}
    </div>
  );
}

export function ComposerSendButton({ disabled, onClick }) {
  return (
    <button type="button" className="cabin-send" aria-label="发送" disabled={disabled} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
        <path d="M8.08 3.21a1.04 1.04 0 0 1 1.84 0l5.48 10.12a.87.87 0 0 1-1.14 1.2l-4.9-2.24a.86.86 0 0 0-.72 0l-4.9 2.24a.87.87 0 0 1-1.14-1.2Z" />
      </svg>
    </button>
  );
}

export function SideComposer({ locked = false, placeholder, label, value = "", onChange, onSend, disabled = false }) {
  const fieldRef = useRef(null);
  const document = useDocumentAttachment();
  const canSend = !locked && !disabled && document.ready && Boolean(value.trim() || document.attachment);
  const submit = () => {
    if (!canSend) return;
    onSend?.(document.attachment);
    document.clear();
  };
  useEffect(() => {
    const el = fieldRef.current;
    if (!el || locked) return;
    if (!value) {
      el.style.height = "44px";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 120)}px`;
  }, [value, locked]);
  if (locked) return <LockedComposer>{label}</LockedComposer>;
  return (
    <>
      <DocumentDraft document={document} />
      <div className="cabin-composer">
        <DocumentUploadButton document={document} disabled={disabled} />
        <textarea
          ref={fieldRef}
          rows={2}
          disabled={disabled}
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          onKeyDown={(event) => {
            if (!canSend) return;
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <ComposerSendButton disabled={!canSend} onClick={submit} />
      </div>
    </>
  );
}

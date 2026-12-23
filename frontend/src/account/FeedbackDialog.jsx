import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

const maxDescription = 10000;

export function FeedbackDialog({ onClose, onSubmitFeedback }) {
  const ref = useRef(null);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    ref.current.showModal();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    const text = description.trim();
    if (!text || saving) return;
    setError("");
    setSaving(true);
    try {
      await onSubmitFeedback(text);
      onClose();
    } catch (failure) {
      setError(failure.status ? failure.message : "反馈提交失败，请检查网络后重试。");
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="feedback-dialog"
      aria-labelledby="feedback-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form onSubmit={submit}>
        <header className="feedback-header">
          <h1 id="feedback-title">意见反馈</h1>
          <button type="button" className="account-bell" aria-label="关闭意见反馈" onClick={onClose} disabled={saving}>
            <X size={18} />
          </button>
        </header>
        <div className="feedback-editor">
          <textarea
            aria-label="反馈内容"
            placeholder="说说你遇到的问题，或希望问径改进的地方"
            maxLength={maxDescription}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            readOnly={saving}
            autoFocus
          />
        </div>
        {error && <p className="feedback-error" role="alert">{error}</p>}
        <footer className="feedback-footer">
          <span>{description.length}/{maxDescription}</span>
          <button type="submit" className="feedback-button feedback-submit" disabled={!description.trim() || saving}>
            {saving ? "提交中…" : "提交反馈"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

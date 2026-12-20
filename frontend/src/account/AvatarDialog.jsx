import { useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { AccountAvatar } from "../app/dialogs.jsx";
import { accountAvatar, avatarChoices, avatarId, defaultAvatarId } from "../lib/account-avatar.js";

const columns = 8;
const focusOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };

export function AvatarDialog({ avatar, onChange, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const selected = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = avatarId(accountAvatar(avatar));
  const preset = defaultAvatarId;

  useEffect(() => {
    dialogRef.current.showModal();
    selected.current?.focus({ preventScroll: true });
  }, []);

  const close = () => {
    if (!saving) onClose();
  };

  const save = async (choice) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onChange(choice);
      onSaved(choice);
    } catch (failure) {
      const message = failure?.message === "Failed to fetch" ? "连接失败，请稍后重试。" : failure?.message;
      setError(message || "头像保存失败，请稍后重试。");
      setSaving(false);
    }
  };

  const choose = (id) => {
    // 默认头像不单独保存；选它即恢复默认。
    if (id === current) return close();
    return save(id === preset ? null : id);
  };

  const moveFocus = (event, index) => {
    const offset = focusOffsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const total = avatarChoices.length;
    event.currentTarget.parentElement.children[(index + offset + total) % total].focus();
  };

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog avatar-dialog"
      aria-labelledby="avatar-title"
      aria-busy={saving}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="avatar-dialog-header">
        <h1 id="avatar-title">切换头像</h1>
        <button type="button" className="account-bell" aria-label="关闭头像选择" onClick={close} disabled={saving}>
          <X size={16} />
        </button>
      </header>
      <div className="avatar-grid">
        {avatarChoices.map(({ id, tone, path }, index) => (
          <button
            key={id}
            ref={id === current ? selected : undefined}
            type="button"
            className="avatar-choice"
            aria-label={`${tone.label}色${path.label}${id === preset ? "（默认）" : ""}`}
            aria-pressed={id === current}
            onClick={() => choose(id)}
            onKeyDown={(event) => moveFocus(event, index)}
          >
            <AccountAvatar avatar={id} />
          </button>
        ))}
      </div>
      {error && (
        <p className="avatar-dialog-error" role="alert">
          {error}
        </p>
      )}
      <footer className="confirmation-actions avatar-dialog-footer">
        <span>点击即可更换，设置随账号保存。</span>
        {avatar && (
          <button type="button" onClick={() => save(null)}>
            <RotateCcw size={14} aria-hidden="true" />
            恢复默认
          </button>
        )}
      </footer>
    </dialog>
  );
}

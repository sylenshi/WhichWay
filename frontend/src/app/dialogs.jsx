import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { accountAvatar } from "../lib/account-avatar.js";

export function AccountAvatar({ avatar }) {
  const { tone, path } = accountAvatar(avatar);
  const gradientId = `account-avatar-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg
      className="account-avatar"
      viewBox="0 0 64 64"
      aria-hidden="true"
      style={{ "--avatar-from": tone.from, "--avatar-to": tone.to }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor={tone.stroke[0]} />
          <stop offset="1" stopColor={tone.stroke[1]} />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${gradientId})`} strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round">
        {path.d.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}

export function LogoutDialog({ onClose, onConfirm, guest = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    dialogRef.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog logout-dialog"
      aria-labelledby="logout-title"
      aria-describedby="logout-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="logout-header">
        <h1 id="logout-title">{guest ? "返回登录入口？" : "确认退出登录？"}</h1>
        <button type="button" className="account-bell" aria-label="关闭退出确认" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <p id="logout-description">
        {guest
          ? "返回入口会停止正在执行的任务，游客资料仍保存在当前浏览器。"
          : "退出登录会停止所有执行中的任务，请谨慎操作。"}
      </p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onClose}>
          取消
        </button>
        <button type="button" className="confirmation-danger" onClick={onConfirm}>
          {guest ? "返回登录入口" : "退出登录"}
        </button>
      </footer>
    </dialog>
  );
}


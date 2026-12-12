import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import accountAvatar from "../assets/account-avatar.jpg";

export function AccountAvatar() {
  return <img src={accountAvatar} alt="" />;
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

export function ConsultationConfirmDialog({ onClose, onConfirm }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog consultation-dialog"
      aria-labelledby="consultation-dialog-title"
      aria-describedby="consultation-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="logout-header">
        <h1 id="consultation-dialog-title">开启专家会诊？</h1>
        <button type="button" className="account-bell" aria-label="关闭专家会诊提示" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <p id="consultation-dialog-description">
        开启后，小径会在当前决策中按需调度专家团，汇总不同视角的意见。你可以随时关闭。
      </p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onClose}>
          取消
        </button>
        <button type="button" className="confirmation-primary" onClick={onConfirm}>
          确认开启
        </button>
      </footer>
    </dialog>
  );
}

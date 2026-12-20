import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import "../pages/memory-evolution.css";

export function MemoryDialog({ title, onClose, className = "", children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`confirmation-dialog memory-dialog ${className}`}
      aria-labelledby="memory-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="memory-dialog-header">
        <h2 id="memory-dialog-title">{title}</h2>
        <button type="button" className="account-bell" aria-label="关闭弹窗" onClick={onClose}>
          <X size={17} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

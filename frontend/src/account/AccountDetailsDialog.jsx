import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

export function AccountDetailsDialog({ title, onClose, closeButtonRef, className = "feedback-dialog", children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="feedback-header">
        <h1 id={titleId}>{title}</h1>
        <button
          type="button"
          ref={closeButtonRef}
          className="account-bell"
          aria-label={`关闭${title}`}
          onClick={onClose}
          autoFocus
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

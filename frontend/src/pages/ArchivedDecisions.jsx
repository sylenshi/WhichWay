import { useEffect, useRef, useState } from "react";
import { FolderUp, Trash2 } from "lucide-react";
import { AccountDetailsDialog } from "../account/AccountDetailsDialog.jsx";

const archiveDateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function DeleteTaskDialog({ task, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog delete-task-dialog"
      aria-labelledby="delete-task-title"
      aria-describedby="delete-task-description"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <h2 id="delete-task-title">删除决策</h2>
      <p id="delete-task-description">「{task.title}」及其项目资料将从你的账号中删除，无法恢复。管理员仍可只读查看决策记录。确认删除吗？</p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onCancel}>
          取消
        </button>
        <button type="button" className="confirmation-danger" onClick={onConfirm}>
          确认删除
        </button>
      </footer>
    </dialog>
  );
}

function ClearAllDialog({ count, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog delete-task-dialog"
      aria-labelledby="clear-all-title"
      aria-describedby="clear-all-description"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <h2 id="clear-all-title">清理归档</h2>
      <p id="clear-all-description">全部 {count} 项已归档决策及其项目资料将从你的账号中删除，无法恢复。管理员仍可只读查看决策记录。确认清理吗？</p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onCancel}>
          取消
        </button>
        <button type="button" className="confirmation-danger" onClick={onConfirm}>
          确认清理
        </button>
      </footer>
    </dialog>
  );
}

export function ArchivedDecisions({ tasks, onOpen, onDelete, onRestore, onClose }) {
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [clearAll, setClearAll] = useState(false);
  const [notice, setNotice] = useState("");
  const closeButtonRef = useRef(null);
  const deleteButtonRef = useRef(null);

  const restore = (task) => {
    onRestore(task.id);
    setNotice(`已恢复「${task.title}」`);
    closeButtonRef.current?.focus({ preventScroll: true });
  };

  const cancelDelete = () => {
    setDeleteTarget(null);
    requestAnimationFrame(() => deleteButtonRef.current?.focus());
  };

  const confirmDelete = () => {
    onDelete(deleteTarget.id);
    setNotice(`已删除「${deleteTarget.title}」`);
    setDeleteTarget(null);
    requestAnimationFrame(() => closeButtonRef.current?.focus({ preventScroll: true }));
  };

  const confirmClearAll = () => {
    const count = tasks.length;
    for (const task of tasks) onDelete(task.id);
    setNotice(`已清理 ${count} 项归档决策`);
    setClearAll(false);
    requestAnimationFrame(() => closeButtonRef.current?.focus({ preventScroll: true }));
  };

  return (
    <AccountDetailsDialog title="归档决策" closeButtonRef={closeButtonRef} onClose={onClose}>
      <div className="archived-decision-bar">
        <p className="archived-decision-status" role="status">
          {notice}
        </p>
        {tasks.length > 0 && (
          <button type="button" className="archived-clear-all" onClick={() => setClearAll(true)}>
            <Trash2 size={14} aria-hidden="true" />
            <span>一键清理</span>
          </button>
        )}
      </div>
      {tasks.length ? (
        <ul className="archived-task-list" aria-label="已归档决策">
          {tasks.map((task) => {
            const archivedAt = Date.parse(task.archivedAt);
            return (
              <li key={task.id} className="archived-task">
                <div>
                  <button type="button" className="archived-task-title" onClick={() => onOpen(task.id)}>
                    {task.title}
                  </button>
                  {Number.isFinite(archivedAt) && (
                    <time dateTime={task.archivedAt}>{archiveDateFormat.format(archivedAt)}</time>
                  )}
                </div>
                <div className="archived-task-actions">
                  <button
                    type="button"
                    className="account-bell"
                    aria-label={`恢复决策 ${task.title}`}
                    title="恢复决策"
                    onClick={() => restore(task)}
                  >
                    <FolderUp size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="account-bell"
                    aria-label={`删除决策 ${task.title}`}
                    title="删除决策"
                    onClick={(event) => {
                      deleteButtonRef.current = event.currentTarget;
                      setDeleteTarget(task);
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="archived-task-empty">暂无归档内容</p>
      )}
      {deleteTarget && <DeleteTaskDialog task={deleteTarget} onCancel={cancelDelete} onConfirm={confirmDelete} />}
      {clearAll && <ClearAllDialog count={tasks.length} onCancel={() => setClearAll(false)} onConfirm={confirmClearAll} />}
    </AccountDetailsDialog>
  );
}

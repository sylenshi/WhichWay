import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";

const maxImages = 6;
const maxDescription = 10000;
const maxImageBytes = 10 * 1024 * 1024;

function saveFeedback(record) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("whichway-feedback", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("reports", { autoIncrement: true });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("reports", "readwrite");
      transaction.oncomplete = () => {
        db.close();
        resolve();
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
      transaction.objectStore("reports").add(record);
    };
  });
}

async function collectDiagnostics() {
  let connection = "当前无法连接编排服务。";
  try {
    const response = await fetch("/orchestrate/health", { signal: AbortSignal.timeout(4000) });
    const result = response.ok ? await response.json() : null;
    if (result?.status === "ok") connection = "编排服务连接正常。";
  } catch {
    /* 无法连接时仍可提交。 */
  }
  return {
    language: navigator.language,
    viewport: { width: innerWidth, height: innerHeight },
    connection,
  };
}

function FeedbackImage({ image, onRemove }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.file]);
  return (
    <div className="feedback-image">
      {url && <img src={url} alt={image.file.name} />}
      <button type="button" aria-label={`移除 ${image.file.name}`} title="移除图片" onClick={onRemove}>
        <X size={12} />
      </button>
    </div>
  );
}

export function FeedbackDialog({ onClose, onSaved }) {
  const ref = useRef(null);
  const fileInput = useRef(null);
  const [description, setDescription] = useState("");
  const [images, setImages] = useState([]);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    ref.current.showModal();
  }, []);

  const addImages = (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    const valid = files.filter((file) => file.type.startsWith("image/") && file.size <= maxImageBytes);
    const remaining = maxImages - images.length;
    if (files.length !== valid.length) setError("请选择图片文件，每张图片不超过 10 MB。");
    else if (valid.length > remaining) setError("最多可以添加 6 张图片。");
    else setError("");
    const added = valid.slice(0, remaining).map((file) => ({ id: crypto.randomUUID(), file }));
    setImages((current) => [...current, ...added].slice(0, maxImages));
  };

  const submit = async (event) => {
    event.preventDefault();
    const text = description.trim();
    if (!text || saving) return;
    setError("");
    setSaving(true);
    try {
      await saveFeedback({
        description: text,
        images: images.map(({ file }) => file),
        createdAt: new Date().toISOString(),
        ...(includeDiagnostics && { diagnostics: await collectDiagnostics() }),
      });
      onSaved();
    } catch {
      setError("反馈保存失败，请检查浏览器存储后重试。");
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
            placeholder="描述你遇到的问题"
            maxLength={maxDescription}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            autoFocus
          />
          {!!images.length && (
            <div className="feedback-images">
              {images.map((image) => (
                <FeedbackImage
                  key={image.id}
                  image={image}
                  onRemove={() => {
                    setImages((current) => current.filter(({ id }) => id !== image.id));
                    setError("");
                  }}
                />
              ))}
            </div>
          )}
          <div className="feedback-editor-tools">
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={addImages} />
            <button
              type="button"
              className="feedback-button"
              onClick={() => fileInput.current?.click()}
              disabled={images.length >= maxImages}
            >
              <ImagePlus size={15} /> 添加图片 ({images.length}/{maxImages})
            </button>
            <span>
              {description.length}/{maxDescription}
            </span>
          </div>
        </div>
        <label className="feedback-diagnostics">
          <input
            type="checkbox"
            checked={includeDiagnostics}
            onChange={(event) => setIncludeDiagnostics(event.target.checked)}
          />
          上传日志，仅用于排查问题，可能包含对话记录、设备信息等数据。
        </label>
        {error && (
          <p className="feedback-error" role="alert">
            {error}
          </p>
        )}
        <footer className="feedback-footer">
          <div>
            <button type="submit" className="feedback-button feedback-submit" disabled={!description.trim() || saving}>
              {saving ? "保存中…" : "提交反馈"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

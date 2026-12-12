import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import brandLockup from "../assets/whichway-brand.png";

export function LoginPreview({
  onBack,
  onBrowseAsGuest,
  error,
  onSubmit,
  pending = false,
  onDemoLogin,
  demoPending = false,
  preview = false,
}) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState("");
  const shownError = localError || error;
  const description = preview
    ? "登录后可跨设备同步决策、记忆和专家团。"
    : onDemoLogin
      ? "使用账号密码登录，可在不同设备同步决策、记忆和专家团。"
      : "使用账号密码登录。决策、记忆和专家团保存在服务端。";

  function choose(next) {
    setMode(next);
    setLocalError("");
  }

  function submit(event) {
    event.preventDefault();
    if (preview || pending || !onSubmit) return;
    if (mode === "register" && password !== confirm) {
      setLocalError("两次输入的密码不一致。");
      return;
    }
    setLocalError("");
    onSubmit({ username, password, mode });
  }

  return (
    <main className="login-preview">
      {onBack && (
        <button type="button" className="login-preview-back" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" /> 返回
        </button>
      )}
      <section className="login-preview-card" aria-labelledby="login-preview-title">
        <div className="login-preview-brand">
          <img className="brand-lockup" src={brandLockup} width="1766" height="786" alt="问径 WhichWay" />
        </div>
        <h1 id="login-preview-title">登录问径</h1>
        <p>{description}</p>
        <div className="login-auth-switch" role="tablist" aria-label="登录或注册">
          <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => choose("login")}>
            登录
          </button>
          <button type="button" role="tab" aria-selected={mode === "register"} onClick={() => choose("register")}>
            注册
          </button>
        </div>
        <form className="login-auth-form" onSubmit={submit}>
          <label>
            账号
            <input
              name="username"
              autoComplete="username"
              value={username}
              disabled={preview || pending}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label>
            密码
            <input
              name="password"
              type="password"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              value={password}
              disabled={preview || pending}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {mode === "register" && (
            <label>
              确认密码
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                disabled={preview || pending}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </label>
          )}
          {shownError && (
            <p className="login-error" role="alert">
              {shownError}
            </p>
          )}
          <button type="submit" className="login-auth-submit" disabled={preview || pending}>
            {pending ? "正在提交…" : mode === "register" ? "注册并进入" : "登录"}
          </button>
        </form>
        {preview && <p className="login-preview-note">当前未启用账号服务，这是登录界面预览。</p>}
        {onDemoLogin && (
          <button type="button" className="login-preview-guest" disabled={demoPending || pending} onClick={onDemoLogin}>
            {demoPending ? "正在进入体验…" : "体验账号登录"}
          </button>
        )}
        {onBrowseAsGuest && (
          <button type="button" className="login-preview-guest" onClick={onBrowseAsGuest}>
            以游客身份浏览
          </button>
        )}
      </section>
    </main>
  );
}

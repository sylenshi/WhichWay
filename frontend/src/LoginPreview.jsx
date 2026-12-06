import React from "react";
import { ArrowLeft, Mail, Smartphone } from "lucide-react";
import brandLockup from "./assets/whichway-brand.png";
import previewCode from "./assets/login-preview-qr.png";

export function LoginPreview({ onBack, onBrowseAsGuest, loginUrl, error, onDemoLogin, demoPending }) {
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
        <h1 id="login-preview-title">{onDemoLogin ? "登录问径" : "知乎扫码登录"}</h1>
        {error && <p className="login-error" role="alert">{error}</p>}
        {loginUrl ? (
          <>
            <p>在知乎扫码并确认授权，可跨设备同步问径的决策、记忆和专家团。</p>
            <a className="login-zhihu-button" href={loginUrl}>前往知乎扫码登录</a>
          </>
        ) : (
          <>
            <figure className="login-preview-code">
              <img src={previewCode} width="176" height="176" alt="" />
              <figcaption>登录界面预览</figcaption>
            </figure>
            <div className="login-preview-divider">其他登录方式</div>
            <div className="login-preview-methods">
              <button type="button" disabled>
                <span><Smartphone size={18} aria-hidden="true" /></span>手机号
              </button>
              <button type="button" disabled>
                <span><Mail size={18} aria-hidden="true" /></span>邮箱
              </button>
            </div>
          </>
        )}
        {onDemoLogin && (
          <button type="button" className="login-preview-guest" disabled={demoPending} onClick={onDemoLogin}>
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

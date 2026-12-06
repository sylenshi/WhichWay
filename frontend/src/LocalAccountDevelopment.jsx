import React, { useCallback, useEffect, useRef, useState } from "react";
import App from "./App.jsx";
import { LoginPreview } from "./LoginPreview.jsx";
import { sessionExpiredEvent } from "./authenticated-fetch.js";
import "./local-account-development.css";

async function api(basePath, action, { method = "GET", body, accountId } = {}) {
  const response = await fetch(`${basePath}/${action}`, {
    method,
    credentials: "same-origin",
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(accountId && { "X-Whichway-Account": accountId }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (response.status === 401 && method === "GET") return null;
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || "本地账号服务暂时不可用。"), { status: response.status });
  return result;
}

const guestKey = "whichway-dev-guest";
const callbackMessages = {
  unavailable: "知乎登录暂不可用，请稍后重试。",
  state: "知乎授权回调未通过验证，请重新发起登录。",
  cancelled: "未完成知乎授权，可以再试一次。",
  failed: "暂时无法核实知乎身份，请重试。",
};

export function LocalAccountDevelopment({ cloud = false }) {
  const basePath = cloud ? "/orchestrate/account" : "/orchestrate/local";
  const [data, setData] = useState(undefined);
  const [error, setError] = useState(() => {
    const code = new URLSearchParams(location.search).get("login");
    return Object.hasOwn(callbackMessages, code) ? callbackMessages[code] : "";
  });
  const [guest, setGuest] = useState(() => {
    try { return sessionStorage.getItem(guestKey) === "yes"; }
    catch { return false; }
  });
  const [saveError, setSaveError] = useState(null);
  const [demoPending, setDemoPending] = useState(false);
  const saveState = useRef({ version: 0, pending: null, request: null, failed: false });

  async function load() {
    const result = await api(basePath, "data");
    saveState.current = { version: result?.version || 0, pending: null, request: null, failed: false };
    setData(result);
  }

  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has("login")) {
      url.searchParams.delete("login");
      history.replaceState(null, "", url);
    }
    void load().catch(() => {
      setData(null);
      setError(cloud ? "无法连接账号服务，请稍后重试。" : "无法连接账号服务，可先以游客身份浏览。");
    });
  }, []);

  useEffect(() => {
    const checkPending = (event) => {
      const { pending, request } = saveState.current;
      if (pending || request) event.preventDefault();
    };
    window.addEventListener("beforeunload", checkPending);
    return () => window.removeEventListener("beforeunload", checkPending);
  }, []);

  const accountId = data?.account.id;
  const endSession = useCallback(() => {
    saveState.current = { version: 0, pending: null, request: null, failed: false };
    setSaveError(null);
    setError("当前登录已失效，请重新使用知乎扫码。");
    setData(null);
  }, []);

  useEffect(() => {
    if (!cloud || !accountId) return;
    const controller = new AbortController();
    const checkSession = async () => {
      try {
        const response = await fetch(basePath + "/session", {
          credentials: "same-origin", cache: "no-store", signal: controller.signal,
        });
        if (!controller.signal.aborted && (response.status === 401 ||
          (response.status === 204 && response.headers.get("x-whichway-account") !== accountId))) {
          endSession();
        }
      } catch { /* 网络暂不可用时，以业务请求的校验结果为准。 */ }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void checkSession(); };
    const onPageShow = (event) => { if (event.persisted) void checkSession(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener(sessionExpiredEvent, endSession);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener(sessionExpiredEvent, endSession);
    };
  }, [cloud, accountId, basePath, endSession]);
  const save = useCallback((snapshot) => {
    const queue = saveState.current;
    queue.pending = snapshot;
    if (queue.request || queue.failed) return;
    queue.request = (async () => {
      try {
        while (queue.pending) {
          const latest = queue.pending;
          queue.pending = null;
          try {
            const { version } = await api(basePath, "data", {
              method: "PUT", body: { version: queue.version, snapshot: latest }, accountId,
            });
            queue.version = version;
          } catch (failure) {
            if (cloud && failure.status === 401) {
              endSession();
              break;
            }
            queue.pending ??= latest;
            queue.failed = true;
            const message = failure.message === "Failed to fetch" ? "连接失败，请重试保存。" : failure.message;
            setSaveError({ message, canRetry: ![401, 409].includes(failure.status) });
          }
          if (queue.failed) break;
        }
      } finally {
        queue.request = null;
      }
    })();
  }, [basePath, accountId, cloud, endSession]);

  function changeGuest(active) {
    setGuest(active);
    setError("");
    try {
      if (active) sessionStorage.setItem(guestKey, "yes");
      else sessionStorage.removeItem(guestKey);
    } catch {
      // 游客可以继续使用当前页面。
    }
  }

  async function logout() {
    try {
      const queue = saveState.current;
      await queue.request;
      if (queue.failed) return;
      await api(basePath, "logout", { method: "POST", body: {}, accountId });
      if (cloud) history.replaceState(null, "", "/login");
      setData(null);
      changeGuest(false);
    } catch (failure) {
      if (cloud && failure.status === 401) endSession();
      else setError(failure.message);
    }
  }

  async function startDemo() {
    if (demoPending) return;
    setDemoPending(true);
    setError("");
    try {
      await api(basePath, "demo", { method: "POST", body: {} });
      location.replace("/home");
    } catch {
      setError("暂时无法进入体验账号，请稍后重试。");
      setDemoPending(false);
    }
  }

  const showingLogin = data === null && (cloud || !guest);
  useEffect(() => {
    if (!showingLogin) return;
    const showLogin = () => {
      if (location.pathname !== "/login") history.replaceState(null, "", "/login");
    };
    showLogin();
    window.addEventListener("popstate", showLogin);
    return () => window.removeEventListener("popstate", showLogin);
  }, [showingLogin]);

  if (data) {
    return (
      <>
        <App key={accountId} account={data.account} initialSnapshot={data.snapshot} onAccountSave={save} onAccountLogout={logout} />
        {(saveError || error) && (
          <div className="local-account-error" role="alert">
            <span>{saveError?.message || error}</span>
            {saveError?.canRetry && <button type="button" onClick={() => {
              const queue = saveState.current;
              queue.failed = false;
              setSaveError(null);
              save(queue.pending);
            }}>重试保存</button>}
            <button type="button" onClick={() => location.reload()}>重新加载</button>
          </div>
        )}
      </>
    );
  }

  if (cloud && data !== undefined) {
    return <LoginPreview loginUrl="/orchestrate/account/zhihu/start" error={error}
      onDemoLogin={startDemo} demoPending={demoPending} />;
  }

  if (guest && data !== undefined) {
    return <App key="guest" guest onAccountLogout={() => changeGuest(false)} />;
  }

  return (
    <main className="local-account-screen">
      <section className="local-account-panel">
        <h1>进入问径</h1>
        {!cloud && <p>用知乎账号登录可同步决策和记忆。游客记录保存在当前浏览器。</p>}
        {error && <p role="alert">{error}</p>}
        {data === undefined && !error ? <p role="status">正在检查会话…</p> : (
          <div className="local-account-actions">
            <a className="local-account-primary" href="/orchestrate/local/zhihu/start">使用知乎登录</a>
            <button type="button" onClick={() => {
              if (data === undefined) setData(null);
              changeGuest(true);
            }}>以游客身份浏览</button>
          </div>
        )}
      </section>
    </main>
  );
}

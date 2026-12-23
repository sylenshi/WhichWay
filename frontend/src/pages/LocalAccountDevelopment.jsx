import { useCallback, useEffect, useRef, useState } from "react";
import App from "../app/App.jsx";
import { LoginPreview } from "./LoginPreview.jsx";
import { sessionExpiredEvent } from "../lib/authenticated-fetch.js";
import { createSaveQueue, enqueueSnapshot, requeueFailedSnapshot } from "../account/snapshot-queue.js";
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
  if (!response.ok)
    throw Object.assign(new Error(result.error || "本地账号服务暂时不可用。"), { status: response.status });
  return result;
}

export function LocalAccountDevelopment() {
  const basePath = "/orchestrate/account";
  const [data, setData] = useState(undefined);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState(null);
  const [authPending, setAuthPending] = useState(false);
  const saveState = useRef(createSaveQueue());

  async function load() {
    const result = await api(basePath, "data");
    saveState.current = createSaveQueue(result?.version);
    setData(result);
  }

  useEffect(() => {
    void load().catch(() => {
      setData(null);
      setError("无法连接账号服务，请稍后重试。");
    });
  }, []);

  useEffect(() => {
    const checkPending = (event) => {
      const { pending, request } = saveState.current;
      if (pending.length || request) event.preventDefault();
    };
    window.addEventListener("beforeunload", checkPending);
    return () => window.removeEventListener("beforeunload", checkPending);
  }, []);

  const accountId = data?.account.id;
  const endSession = useCallback(() => {
    saveState.current = createSaveQueue();
    setSaveError(null);
    setError("当前登录已失效，请重新登录。");
    setData(null);
  }, []);

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    const checkSession = async () => {
      try {
        const response = await fetch(basePath + "/session", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (
          !controller.signal.aborted &&
          (response.status === 401 ||
            (response.status === 204 && response.headers.get("x-whichway-account") !== accountId))
        ) {
          endSession();
        }
      } catch {
        /* 网络暂不可用时，以业务请求的校验结果为准。 */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkSession();
    };
    const onPageShow = (event) => {
      if (event.persisted) void checkSession();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener(sessionExpiredEvent, endSession);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener(sessionExpiredEvent, endSession);
    };
  }, [accountId, basePath, endSession]);
  const save = useCallback(
    (snapshot) => {
      const queue = saveState.current;
      if (snapshot) enqueueSnapshot(queue.pending, snapshot);
      if (queue.failed) return false;
      if (queue.request) return queue.request;
      queue.request = (async () => {
        try {
          while (queue.pending.length) {
            const latest = queue.pending.shift();
            try {
              const { version } = await api(basePath, "data", {
                method: "PUT",
                body: { version: queue.version, snapshot: latest },
                accountId,
              });
              queue.version = version;
            } catch (failure) {
              if (failure.status === 401) {
                endSession();
                break;
              }
              requeueFailedSnapshot(queue.pending, latest);
              queue.failed = true;
              const message = failure.message === "Failed to fetch" ? "连接失败，请重试保存。" : failure.message;
              setSaveError({ message, canRetry: ![401, 409].includes(failure.status) });
            }
            if (queue.failed) break;
          }
          return !queue.failed && queue === saveState.current;
        } finally {
          queue.request = null;
        }
      })();
      return queue.request;
    },
    [basePath, accountId, endSession],
  );

  // A run appends a new decision. Rebase that addition only, never a normal edit.
  async function latestForRun() {
    const queue = saveState.current;
    while (queue.request) await queue.request;
    if (queue.failed || queue !== saveState.current) throw new Error("请先处理账号保存提示。");
    const version = queue.version;
    const latest = await api(basePath, "data");
    if (latest?.account?.id !== accountId || latest.account.role !== "admin" || queue !== saveState.current)
      throw new Error("管理员会话已切换，请刷新。");
    if (queue.request || queue.failed || queue.version !== version) throw new Error("本窗口正在保存修改，跑测已停止。");
    if (latest.version === version) return null;
    return {
      workspace: latest.snapshot?.workspace,
      accept: () => { queue.version = latest.version; },
    };
  }

  async function submitFeedback(message) {
    try {
      await api(basePath, "feedback", { method: "POST", body: { message }, accountId });
    } catch (failure) {
      if (failure.status === 401) endSession();
      throw failure;
    }
  }

  async function logout() {
    try {
      const queue = saveState.current;
      await queue.request;
      if (queue.failed) return;
      await api(basePath, "logout", { method: "POST", body: {}, accountId });
      history.replaceState(null, "", "/login");
      setData(null);
    } catch (failure) {
      if (failure.status === 401) endSession();
      else setError(failure.message);
    }
  }

  async function authenticate({ username, password, mode }) {
    if (authPending) return;
    setAuthPending(true);
    setError("");
    try {
      await api(basePath, mode === "register" ? "register" : "login", {
        method: "POST",
        body: { username, password },
      });
      location.replace("/home");
    } catch (failure) {
      setError(failure.message);
      setAuthPending(false);
    }
  }

  // 自选头像属于账号资料，直接保存，不经过工作区快照的保存队列。
  const changeAvatar = useCallback(
    async (avatar) => {
      try {
        const result = await api(basePath, "avatar", { method: "PUT", body: { avatar }, accountId });
        setData((current) =>
          current?.account?.id === result.account.id ? { ...current, account: result.account } : current,
        );
      } catch (failure) {
        if (failure.status === 401) endSession();
        throw failure;
      }
    },
    [basePath, accountId, endSession],
  );

  // 每轮编排后刷新积分余额等信息；失败时静默，会话失效交给现有校验。
  const refreshAccount = useCallback(async () => {
    try {
      const result = await api(basePath, "summary");
      if (result?.account) {
        setData((current) =>
          current?.account?.id === result.account.id ? { ...current, account: result.account } : current,
        );
      }
    } catch {
      /* 刷新失败不影响使用。 */
    }
  }, [basePath]);

  const showingLogin = data === null;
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
        <App
          key={accountId}
          account={data.account}
          initialSnapshot={data.snapshot}
          onAccountSave={save}
          latestForRun={latestForRun}
          onAccountLogout={logout}
          onAccountRefresh={refreshAccount}
          onAccountAvatarChange={changeAvatar}
          onFeedback={submitFeedback}
        />
        {(saveError || error) && (
          <div className="local-account-error" role="alert">
            <span>{saveError?.message || error}</span>
            {saveError?.canRetry && (
              <button
                type="button"
                onClick={() => {
                  const queue = saveState.current;
                  queue.failed = false;
                  setSaveError(null);
                  save();
                }}
              >
                重试保存
              </button>
            )}
            <button type="button" onClick={() => location.reload()}>
              重新加载
            </button>
          </div>
        )}
      </>
    );
  }

  if (data === undefined && !error) {
    return (
      <main className="login-preview">
        <p role="status">正在检查会话…</p>
      </main>
    );
  }

  return (
    <LoginPreview error={error} pending={authPending} onSubmit={authenticate} />
  );
}

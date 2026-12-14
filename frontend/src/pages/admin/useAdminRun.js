import { useEffect, useRef, useState } from "react";
import { newBatch, runScenario } from "./runScenarios.js";
import { scenarios } from "./scenarios.js";

export function useAdminRun(enabled, commit) {
  const controller = useRef(null);
  const [live, setLive] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    const warn = (event) => {
      if (controller.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      controller.current?.abort();
      window.removeEventListener("beforeunload", warn);
    };
  }, [enabled]);

  async function start() {
    if (!enabled || controller.current) return;
    const job = new AbortController();
    controller.current = job;
    const batch = newBatch();
    const progress = () => setLive(structuredClone(batch));
    setError("");
    progress();
    try {
      for (const [index, scenario] of scenarios.entries()) {
        job.signal.throwIfAborted();
        const workspace = await runScenario(scenario, batch.rows[index], job.signal, progress);
        job.signal.throwIfAborted();
        batch.elapsed = Date.now() - batch.started;
        if (!(await commit(batch, workspace, job.signal))) throw new Error("账号保存失败，跑测已停止。请检查保存提示。");
        progress();
      }
    } catch (failure) {
      if (!job.signal.aborted) setError(failure.message);
    } finally {
      controller.current = null;
      setLive(null);
    }
  }
  return { start, running: Boolean(live), live, error };
}

import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage();

// 把当前请求的账号放进异步上下文，让深层模型调用不用逐层传账号 ID。
export function runWithAccount(account, run) {
  return storage.run(account || null, run);
}

export function currentAccount() {
  return storage.getStore() ?? null;
}

import test from "node:test";
import assert from "node:assert/strict";
import { claimRecovery, hasInterruptedCard, requestNextCard } from "./card-recovery.js";

const workspace = {
  id: "test-card",
  revision: 4,
  formed: true,
  headDecisionId: "b",
  decision: { choiceId: "keep" },
  pendingNodeTitle: true,
};
const lost = Object.assign(new Error("disconnected"), { code: "connection-lost" });

function setup(t) {
  const data = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete globalThis.sessionStorage;
  });
  return { workspace, signal: new AbortController().signal, stillCurrent: () => true, onReconnect: () => {} };
}

test("a disconnected card is retried only once, even across a reload", async (t) => {
  const options = setup(t);
  let calls = 0;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = requestNextCard(
    async () => {
      if (++calls === 1) throw lost;
      return { card: { kind: "choice" } };
    },
    { ...options, onReconnect: () => queueMicrotask(() => t.mock.timers.tick(2500)) },
  );
  assert.equal((await result).card.kind, "choice");
  assert.equal(calls, 2);
  assert.equal(claimRecovery({ ...workspace }), false);
  await assert.rejects(
    requestNextCard(async () => {
      throw lost;
    }, options),
    lost,
  );
  assert.equal(claimRecovery({ ...workspace, revision: 5 }), true);
});

test("cancelled, stale, rejected and empty responses never cause a second model request", async (t) => {
  const options = setup(t);
  const fail = () => {
    throw lost;
  };
  await assert.rejects(requestNextCard(fail, { ...options, signal: AbortSignal.abort() }), lost);
  await assert.rejects(requestNextCard(fail, { ...options, stillCurrent: () => false }), lost);
  await assert.rejects(
    requestNextCard(() => {
      throw new Error("credits");
    }, options),
    /credits/,
  );
  await assert.rejects(
    requestNextCard(() => ({}), options),
    /未收到/,
  );
  assert.equal(claimRecovery(workspace), true);
  for (const state of [
    { archived: true },
    { showcase: "decision" },
    { closure: {} },
    { activeCard: {} },
    { pendingQuestions: [{}] },
  ])
    assert.equal(hasInterruptedCard({ ...workspace, ...state }), false);
});

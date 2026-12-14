import assert from "node:assert/strict";
import test from "node:test";
import { pagePath, pageRoute } from "./page-routes.js";

test("admin sections map to /admin sub-routes and fall back to overview", () => {
  assert.equal(pagePath({ type: "admin" }), "/admin/overview");
  assert.equal(pagePath({ type: "admin", section: "logs" }), "/admin/logs");
  assert.equal(pagePath({ type: "admin", section: "nonsense" }), "/admin/overview");
  assert.deepEqual(pageRoute("/admin"), { type: "admin", section: "overview" });
  assert.deepEqual(pageRoute("/admin/"), { type: "admin", section: "overview" });
  assert.deepEqual(pageRoute("/admin/users"), { type: "admin", section: "users" });
  assert.deepEqual(pageRoute("/admin/logs/"), { type: "admin", section: "logs" });
  assert.deepEqual(pageRoute("/admin/unknown"), { type: "admin", section: "overview" });
});

test("non-admin routes keep their behavior", () => {
  assert.deepEqual(pageRoute("/", []), { type: "home" });
  assert.deepEqual(pageRoute("/login", []), { type: "login" });
  assert.deepEqual(pageRoute("/adminx", []), { type: "home" });
  assert.equal(pagePath({ type: "home" }), "/home");
  assert.equal(pagePath({ type: "memory" }), "/memory");
  assert.equal(pagePath({ type: "workspace", workspaceId: "w1", preview: true }), "/chat/w1/preview");
});

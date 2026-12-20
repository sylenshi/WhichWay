import test from "node:test";
import assert from "node:assert/strict";
import { accountAvatar, avatarChoices, avatarId, defaultAvatarId } from "./account-avatar.js";

test("accounts without a choice share one complete default avatar", () => {
  const { tone, path } = accountAvatar();
  for (const color of [tone.from, tone.to, ...tone.stroke]) {
    assert.match(color, /^#[0-9a-f]{6}$/);
  }
  assert.ok(path.d.length > 0);
  for (const d of path.d) {
    assert.match(d, /^M\d+ \d+/);
  }
  assert.equal(avatarId({ tone, path }), defaultAvatarId);
});

test("a chosen avatar wins over the default and an unknown one falls back", () => {
  const fallback = accountAvatar(null);
  const other = avatarChoices.find(({ id }) => id !== defaultAvatarId);
  assert.equal(avatarId(accountAvatar(other.id)), other.id);
  for (const avatar of [undefined, null, "", "amber", "amber-nope", "rose-wave-extra", 7]) {
    assert.deepEqual(accountAvatar(avatar), fallback);
  }
});

test("every tone pairs with every path once, a path per row and a tone per column", () => {
  assert.equal(avatarChoices.length, 64);
  assert.equal(new Set(avatarChoices.map(({ id }) => id)).size, 64);
  for (let row = 0; row < 8; row++) {
    const cells = avatarChoices.slice(row * 8, row * 8 + 8);
    assert.equal(new Set(cells.map(({ path }) => path.id)).size, 1);
    assert.equal(new Set(cells.map(({ tone }) => tone.id)).size, 8);
  }
  assert.equal(new Set(avatarChoices.map(({ tone }) => tone.id)).size, 8);
});

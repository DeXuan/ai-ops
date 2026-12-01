import test from "node:test";
import assert from "node:assert/strict";
import { esc } from "../ui-kit.mjs";

test("esc escapes HTML", () => {
  assert.equal(esc('<img src=x onerror="x">'), "&lt;img src=x onerror=&quot;x&quot;&gt;");
  assert.equal(esc("a&b"), "a&amp;b");
  assert.equal(esc(null), "");
});

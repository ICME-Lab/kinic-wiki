import assert from "node:assert/strict";
import test from "node:test";
import { resolveFillToastMessage } from "../popup/fill-feedback.ts";

test("Fill copies returned TOTP code to clipboard and reports 2FA toast on success", async () => {
  const copied = [];
  const toast = await resolveFillToastMessage(
    { filled: true, totp: { code: "123456" } },
    async (text) => {
      copied.push(text);
    }
  );

  assert.deepEqual(copied, ["123456"]);
  assert.equal(toast, "Login filled • 2FA code copied");
});

test("Fill falls back to plain login toast when TOTP clipboard write fails", async () => {
  const toast = await resolveFillToastMessage(
    { filled: true, totp: { code: "654321" } },
    async () => {
      throw new Error("Clipboard permission denied");
    }
  );

  assert.equal(toast, "Login filled");
});

test("Fill skips clipboard write when fill-active-tab returns no TOTP code", async () => {
  let called = false;
  const writeClipboard = async () => {
    called = true;
  };

  assert.equal(
    await resolveFillToastMessage({ filled: true, totp: null }, writeClipboard),
    "Login filled"
  );
  assert.equal(
    await resolveFillToastMessage({ filled: true }, writeClipboard),
    "Login filled"
  );
  assert.equal(called, false);
});

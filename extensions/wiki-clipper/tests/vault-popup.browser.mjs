import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { handleAutoLockAlarm, handleMessage, setServiceWorkerDepsForTest } from "../src/vault/service-worker.ts";

test("Vault popup starts and keeps account selection, generator, and editor connected", async () => {
  const html = await readFile(new URL("../popup/action-popup.html", import.meta.url), "utf8");
  const { outputFiles } = await build({
    entryPoints: [new URL("../popup/action-popup.ts", import.meta.url).pathname],
    bundle: true,
    format: "esm",
    write: false,
  });
  const content = await build({
    entryPoints: [new URL("../src/vault/content-autofill.ts", import.meta.url).pathname],
    bundle: true,
    format: "esm",
    write: false,
  });
  const css = await readFile(new URL("../popup/action-popup.css", import.meta.url), "utf8");
  const browser = await chromium.launch({ executablePath: chromium.executablePath() });
  try {
    const form = await browser.newPage();
    const loginUrl = "https://example.com/login";
    await form.route("https://example.com/**", (route) => {
      if (route.request().url().endsWith("/content.js")) {
        return route.fulfill({ contentType: "text/javascript", body: content.outputFiles[0].text });
      }
      return route.fulfill({ contentType: "text/html", body: `
        <form>
          <label>Username <input name="username" autocomplete="username"></label>
          <label>Password <input name="password" type="password" autocomplete="current-password"></label>
          <label>Verification code <input name="otp" autocomplete="one-time-code" value="existing-code"></label>
        </form>
        <form>
          <label>Masked verification code <input type="password" autocomplete="one-time-code"></label>
        </form>
        <form>
          <label>OTP passcode <input type="password" name="otp"></label>
        </form>
      ` });
    });
    await form.goto(loginUrl);

    const accounts = [
      { username: "primary", password: "primary-test-password" },
      { username: "secondary", password: "secondary-test-password" },
    ];
    const autoLockNotifications = [];
    setServiceWorkerDepsForTest({
      extensionId: () => "kinic-test",
      queryActiveTab: async () => ({ id: 1, url: loginUrl }),
      offscreenBridge: async ({ type, loginTarget, target, url }) => {
        if (type === "lock-vault") return { ok: true, result: { locked: true } };
        assert.equal(type, "read-login-for-url");
        assert.equal(url, loginUrl);
        const selected = loginTarget ?? target;
        const account = accounts[selected.loginIndex];
        assert.ok(account);
        return { ok: true, result: { ...account, totp: { code: "123456" } } };
      },
      hasExistingOffscreen: async () => true,
      storage: {
        getLocal: async () => ({}),
        setLocal: async () => {},
        getSession: async () => ({}),
        setSession: async () => {},
      },
      setBadge: async () => {},
      scheduleAutoLock: async () => {},
      notifyPopups: async (message) => {
        autoLockNotifications.push(message);
      },
      sendToTab: (_tabId, message) => {
        assert.ok(!("totp" in message));
        return form.evaluate(async (payload) => {
          const { handleContentFillMessage } = await import("/content.js");
          return handleContentFillMessage({ ...payload, totp: "123456" });
        }, message);
      },
    });

    const page = await browser.newPage();
    await page.exposeFunction("fillTestLogin", async (message) => {
      const response = await handleMessage(message, { id: "kinic-test" });
      assert.deepEqual(response.result, { filled: true });
      return response;
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Keep the real HTML and popup code, replacing the Chrome messaging boundary.
    await page.route("http://127.0.0.1:8123/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/dist/action-popup.js") {
        return route.fulfill({ contentType: "text/javascript", body: outputFiles[0].text });
      }
      if (path === "/popup/action-popup.css") {
        return route.fulfill({ contentType: "text/css", body: css });
      }
      if (path === "/popup/action-popup.html") {
        return route.fulfill({ contentType: "text/html", body: html });
      }
      return route.fulfill({ status: 404 });
    });
    await page.addInitScript(() => {
      const item = {
        objectIdHex: "abcd", vaultIdHex: "cafe", title: "Test login", username: "primary",
        revision: "2", kind: "credential", domains: ["example.com"],
        favorite: false, tags: [], updatedAtMs: 0,
      };
      const vault = { idHex: "cafe", name: "Test Vault", isOwned: true, role: "Owner", canWrite: true };
      const messageListeners = [];
      let unlocked = true;
      window.testMessages = [];
      window.testCreatedTabs = [];
      window.testClipboardWrites = [];
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (value) => window.testClipboardWrites.push(value) },
      });
      window.emitRuntimeMessage = (message) => {
        if (message?.type === "vault-locked") unlocked = false;
        for (const listener of messageListeners) listener(message);
      };
      window.close = () => {};
      window.chrome = {
        permissions: { contains: async () => true },
        tabs: {
          query: async () => [{ url: "https://example.com/login", title: "Test site" }],
          create: async (opts) => {
            window.testCreatedTabs.push(opts);
          },
        },
        runtime: {
          onMessage: {
            addListener: (fn) => messageListeners.push(fn),
          },
          sendMessage: async (message) => {
            window.testMessages.push(message);
            switch (message.type) {
              case "get-state":
                return { ok: true, result: {
                  isAuthenticated: true, principal: "test-principal-id", isUnlocked: unlocked, activeVaultIdHex: "cafe",
                  activeVaultName: "Test Vault", activeVaultCanWrite: true, vaults: [vault],
                  itemCount: 1, unlockedAtMs: 0,
                } };
              case "load-settings":
                return { ok: true, result: { selectedVaultIdHex: "cafe", autoLockMinutes: 30, inlineTriggerEnabled: true, saveBannerEnabled: true } };
              case "list-items":
                return { ok: true, result: {
                  domain: "example.com", items: [item],
                  matches: [{ ...item, loginIndex: 0 }, { ...item, username: "secondary", loginIndex: 1 }],
                } };
              case "fill-active-tab": {
                const response = await window.fillTestLogin(message);
                return { ...response, result: { ...response.result, totp: { code: "123456" } } };
              }
              case "save-credential":
                return { ok: true, result: item };
              case "read-item":
                return { ok: true, result: {
                  summary: item, label: item.title, username: item.username, password: "primary-password",
                  url: "https://example.com/login", urls: ["https://example.com/login", "https://extra.test"],
                  additionalLogins: [{ username: "secondary", password: "secondary-password", URL: "" }],
                  notes: "", customFields: [{ label: "PIN", value: "1234", hidden: true }],
                  favorite: false, tags: ["work"],
                } };
              default:
                return { ok: false, error: message.type };
            }
          },
        },
      };
    });
    await page.goto("http://127.0.0.1:8123/popup/action-popup.html");
    await page.getByRole("tab", { name: "Vault" }).click();
    assert.deepEqual(errors, [], "opening the popup must not throw");
    const suggestions = page.locator("#matches-list .item-card");
    await expect(suggestions).toHaveCount(2);

    for (const { username, password } of accounts) {
      await suggestions.filter({ hasText: username }).getByRole("button", { name: "Fill", exact: true }).click();
      await expect(form.getByLabel("Username")).toHaveValue(username);
      await expect(form.getByLabel("Password")).toHaveValue(password);
      await expect(form.getByLabel("Verification code", { exact: true })).toHaveValue("existing-code");
      await expect(page.locator("#toast")).toHaveText("Login filled");
    }
    assert.deepEqual(await page.evaluate(() => window.testClipboardWrites), []);
    await form.getByLabel("Masked verification code").focus();
    assert.deepEqual(await form.evaluate(async () => {
      const { handleContentFillMessage } = await import("/content.js");
      return handleContentFillMessage({
        type: "fill-credentials", expectedOrigin: location.origin,
        username: "unused", password: "unused", totp: "123456",
      }).result;
    }), { filledUsername: false, filledPassword: false });
    await expect(form.getByLabel("Masked verification code")).toHaveValue("");
    await form.getByLabel("OTP passcode").focus();
    assert.deepEqual(await form.evaluate(async () => {
      const { handleContentFillMessage } = await import("/content.js");
      return handleContentFillMessage({
        type: "fill-credentials", expectedOrigin: location.origin,
        username: "unused", password: "unused", totp: "123456",
      }).result;
    }), { filledUsername: false, filledPassword: false });
    await expect(form.getByLabel("OTP passcode")).toHaveValue("");
    await form.getByLabel("Username").focus();
    assert.deepEqual(await page.evaluate(() => window.testMessages
      .filter(({ type }) => type === "fill-active-tab")
      .map(({ loginIndex, revision, expectedOrigin, objectIdHex }) => ({ loginIndex, revision, expectedOrigin, objectIdHex }))), [
      { loginIndex: 0, revision: "2", expectedOrigin: "https://example.com", objectIdHex: "abcd" },
      { loginIndex: 1, revision: "2", expectedOrigin: "https://example.com", objectIdHex: "abcd" },
    ]);

    // Clicking additional login card opens detail view preserving loginIndex & revision, and allows Edit.
    await suggestions.filter({ hasText: "secondary" }).click();
    await expect(page.locator("#vault-detail-screen")).toBeVisible();
    await expect(page.locator("#btn-detail-edit")).toBeVisible();
    await expect(page.locator("#detail-content")).toContainText("secondary");
    await page.getByRole("button", { name: "Fill on this page" }).click();
    await expect(form.getByLabel("Username")).toHaveValue("secondary");
    await expect(form.getByLabel("Password")).toHaveValue("secondary-test-password");

    // Switching away from Vault resets armed delete confirmation so returning does not delete on first click.
    await page.locator("#btn-detail-delete").click();
    const nav = page.locator(".nav-btn");
    await nav.filter({ hasText: "Settings" }).click();
    await expect(page.locator("#settings-principal")).toHaveText("test-principal-id");
    await expect(page.getByRole("button", { name: "Sync Vault Now" })).toBeVisible();
    await page.locator("#btn-settings-open-web").click();
    assert.equal(await page.evaluate(() => window.testCreatedTabs.length), 1);

    await nav.filter({ hasText: "Vault" }).click();
    await page.locator("#btn-detail-delete").click();
    assert.equal(await page.evaluate(() => window.testMessages.filter(({ type }) => type === "delete-item").length), 0);
    await page.locator("#btn-detail-back").click();

    await page.locator("#btn-new-login").click();
    await expect(page.getByLabel("Login 1 URL")).toHaveValue("https://example.com/login");
    const websites = page.getByLabel("Website URLs (one per line)");
    await expect(websites).toHaveValue("");
    await page.getByLabel("Title", { exact: true }).fill("Test login");
    await websites.fill("https://other.example/login");
    await page.locator("#btn-editor-save").click();
    await expect(page.locator("#toast")).toHaveText("Login saved");
    const saved = await page.evaluate(() => window.testMessages.filter(({ type }) => type === "save-credential").at(-1).input);
    assert.equal(saved.url, "https://example.com/login");
    assert.deepEqual(saved.urls, ["https://example.com/login", "https://other.example/login"]);
    assert.ok(!("totp" in saved));

    // Detail view is open after save; verify multi-login editing preserves focus, hides legacy tags/customFields UI, drops deleted primary URL, and keeps legacy fields.
    await expect(page.locator("#btn-detail-edit")).toBeVisible();
    await expect(page.locator("#detail-content")).not.toContainText("PIN");
    await page.locator("#btn-detail-edit").click();
    await expect(page.locator("#ed-tags")).toHaveCount(0);
    await expect(websites).toHaveValue("https://extra.test");
    const toggleBtn = page.getByRole("button", { name: "Show password for login 1" });
    await toggleBtn.focus();
    await toggleBtn.click();
    await expect(page.getByRole("button", { name: "Hide password for login 1" })).toBeFocused();
    await page.getByRole("button", { name: "Remove login 1" }).click();
    await page.locator("#btn-editor-save").click();
    await expect(page.locator("#toast")).toHaveText("Login updated");
    const afterRemovePrimary = await page.evaluate(() => window.testMessages.filter(({ type }) => type === "save-credential").at(-1).input);
    assert.equal(afterRemovePrimary.username, "secondary");
    assert.equal(afterRemovePrimary.password, "secondary-password");
    assert.equal(afterRemovePrimary.url, "");
    assert.deepEqual(afterRemovePrimary.urls, ["https://extra.test"]);
    assert.deepEqual(afterRemovePrimary.additionalLogins, []);
    assert.ok(!("totp" in afterRemovePrimary));
    assert.deepEqual(afterRemovePrimary.customFields, [{ label: "PIN", value: "1234", hidden: true }]);
    assert.deepEqual(afterRemovePrimary.tags, ["work"]);

    // Removing the additional login keeps the primary login and legacy fields intact.
    await page.locator("#btn-detail-edit").click();
    await page.getByRole("button", { name: "Remove login 2" }).click();
    await page.locator("#btn-editor-save").click();
    await expect(page.locator("#toast")).toHaveText("Login updated");
    const afterRemoveSecondary = await page.evaluate(() => window.testMessages.filter(({ type }) => type === "save-credential").at(-1).input);
    assert.equal(afterRemoveSecondary.username, "primary");
    assert.equal(afterRemoveSecondary.password, "primary-password");
    assert.equal(afterRemoveSecondary.url, "https://example.com/login");
    assert.deepEqual(afterRemoveSecondary.urls, ["https://example.com/login", "https://extra.test"]);
    assert.deepEqual(afterRemoveSecondary.additionalLogins, []);
    assert.ok(!("totp" in afterRemoveSecondary));
    assert.deepEqual(afterRemoveSecondary.customFields, [{ label: "PIN", value: "1234", hidden: true }]);
    assert.deepEqual(afterRemoveSecondary.tags, ["work"]);

    // Auto-lock alarm notifies popups and clears decrypted detail DOM & hides create-first-vault.
    await handleAutoLockAlarm();
    assert.deepEqual(autoLockNotifications, [{ type: "vault-locked", reason: "auto-lock" }]);
    await page.evaluate((msg) => window.emitRuntimeMessage(msg), autoLockNotifications[0]);
    await expect(page.locator("#view-locked")).toBeVisible();
    await expect(page.locator("#btn-create-first-vault")).toBeHidden();
    assert.equal(await page.locator("#detail-content").innerHTML(), "");
    assert.deepEqual(errors, []);
  } finally {
    setServiceWorkerDepsForTest({});
    await browser.close();
  }
});

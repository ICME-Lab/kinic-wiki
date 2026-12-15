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

test("Inline autofill picker and post-navigation save banner preserve fixed placement in top layer", async () => {
  const content = await build({
    entryPoints: [new URL("../src/vault/content-autofill.ts", import.meta.url).pathname],
    bundle: true,
    format: "iife",
    write: false,
  });
  const browser = await chromium.launch({ executablePath: chromium.executablePath() });
  try {
    let sessionStore = {};
    let activeVault = { idHex: "cafe01", name: "Personal Vault" };
    setServiceWorkerDepsForTest({
      extensionId: () => "kinic-test",
      hasExistingOffscreen: async () => true,
      storage: {
        getLocal: async () => ({}),
        setLocal: async () => {},
        getSession: async (key) => ({ [key]: sessionStore[key] }),
        setSession: async (obj) => Object.assign(sessionStore, obj),
      },
      setBadge: async () => {},
      scheduleAutoLock: async () => {},
      schedulePendingSaveExpiry: async () => {},
      notifyPopups: async () => {},
      offscreenBridge: async (msg) => {
        if (msg.type === "get-login-matches-for-url") {
          const origin = new URL(msg.url).origin;
          return {
            ok: true,
            result: {
              unlocked: true,
              domain: "example.com",
              matches:
                origin === "https://example.com"
                  ? [
                      {
                        objectIdHex: "abcd",
                        vaultIdHex: "cafe01",
                        title: "Example Login",
                        username: "alice@example.com",
                        revision: "1",
                        loginIndex: 0,
                        kind: "credential",
                        domains: ["example.com"],
                        favorite: false,
                        tags: [],
                        updatedAtMs: 0,
                      },
                    ]
                  : [],
            },
          };
        }
        if (msg.type === "evaluate-submitted-login") {
          return {
            ok: true,
            result: {
              action: "create",
              domain: "example.com",
              title: "example.com",
              vaultIdHex: activeVault.idHex,
              vaultName: activeVault.name,
            },
          };
        }
        return { ok: true, result: {} };
      },
    });

    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    let lastBannerPrompt = null;
    let inlineMatchesChecks = 0;
    await page.exposeFunction("__swBridge", async (msg, tabUrl) => {
      const res = await handleMessage(msg, {
        id: "kinic-test",
        tab: { id: 42, url: tabUrl },
        frameId: 0,
        url: tabUrl,
      });
      if (msg?.type === "get-inline-matches") {
        inlineMatchesChecks += 1;
      }
      if (msg?.type === "check-pending-save-banner") {
        lastBannerPrompt = res?.result?.prompt ?? null;
      }
      return res;
    });
    await page.addInitScript(() => {
      window.chrome = {
        runtime: {
          lastError: null,
          onMessage: { addListener: () => {} },
          sendMessage: (message, cb) => {
            window.__swBridge(message, location.href).then((res) => {
              if (cb) cb(res);
            });
          },
        },
      };
    });
    await page.addInitScript({ content: content.outputFiles[0].text });
    const hostilePageCss = `<style>
      [popover], #kinic-vault-inline-picker-host, #kinic-vault-save-banner-host, div {
        /* Hostile page !important rules attempting to move or hide the Vault overlays */
      }
      [popover], #kinic-vault-inline-picker-host, #kinic-vault-save-banner-host {
        inset: 0 !important;
        top: 0 !important;
        left: 0 !important;
        right: auto !important;
        opacity: 0.02 !important;
        transform: translateX(-999px) !important;
        filter: blur(12px) !important;
      }
    </style>`;
    await page.route("https://*.example.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `${hostilePageCss}<form style="margin:120px 240px"><input id="u" autocomplete="username"><input id="p" type="password"></form>`,
      })
    );
    await page.route("https://example.com/**", (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === "/home") {
        return route.fulfill({ contentType: "text/html", body: `${hostilePageCss}<main>Signed in</main>` });
      }
      return route.fulfill({
        contentType: "text/html",
        body: `${hostilePageCss}<form action="https://example.com/home" method="get" style="margin:120px 240px">
          <input id="u" name="u" autocomplete="username">
          <input id="p" name="p" type="password" autocomplete="current-password">
          <button type="submit">Sign in</button>
        </form>`,
      });
    });

    await page.goto("https://sub.example.com/login");
    const checksBeforeSubdomainFocus = inlineMatchesChecks;
    await page.locator("#u").click();
    await expect.poll(() => inlineMatchesChecks).toBeGreaterThan(checksBeforeSubdomainFocus);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
    assert.equal(await page.locator("#kinic-vault-inline-picker-host").count(), 0);

    await page.goto("https://example.com/login");
    await page.locator("#u").click();
    await page.locator("#kinic-vault-inline-picker-host").waitFor({ state: "attached" });
    const pickerState = await page.evaluate(() => {
      const input = document.getElementById("u").getBoundingClientRect();
      const host = document.getElementById("kinic-vault-inline-picker-host");
      const picker = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      return {
        dx: Math.abs(picker.left - input.left),
        dy: Math.abs(picker.top - (input.bottom + 6)),
        opacity: cs.opacity,
        transform: cs.transform,
        filter: cs.filter,
      };
    });
    assert.ok(pickerState.dx <= 2 && pickerState.dy <= 2, `Picker drifted: ${JSON.stringify(pickerState)}`);
    assert.equal(pickerState.opacity, "1");
    assert.equal(pickerState.transform, "none");
    assert.equal(pickerState.filter, "none");

    // Typing manually auto-dismisses the inline picker without requiring Escape so Sign in is unobstructed.
    await page.locator("#u").fill("bob@example.com");
    await expect(page.locator("#kinic-vault-inline-picker-host")).toHaveCount(0);
    await page.locator("#p").fill("secret-pass-123");
    await expect(page.locator("#kinic-vault-inline-picker-host")).toHaveCount(0);
    await Promise.all([
      page.waitForURL("https://example.com/home**"),
      page.locator('button[type="submit"]').click(),
    ]);
    activeVault = { idHex: "cafe02", name: "Other Vault" };
    await page.reload();
    await page.locator("#kinic-vault-save-banner-host").waitFor({ state: "attached" });
    const bannerState = await page.evaluate(() => {
      const host = document.getElementById("kinic-vault-save-banner-host");
      const rect = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      return {
        top: rect.top,
        rightGap: window.innerWidth - rect.right,
        width: rect.width,
        opacity: cs.opacity,
        transform: cs.transform,
        filter: cs.filter,
      };
    });
    assert.ok(
      Math.abs(bannerState.top - 16) <= 2 &&
        Math.abs(bannerState.rightGap - 16) <= 2 &&
        bannerState.width >= 300,
      `Save banner drifted: ${JSON.stringify(bannerState)}`
    );
    assert.equal(bannerState.opacity, "1");
    assert.equal(bannerState.transform, "none");
    assert.equal(bannerState.filter, "none");
    assert.equal(lastBannerPrompt?.vaultName, "Personal Vault");
  } finally {
    setServiceWorkerDepsForTest({});
    await browser.close();
  }
});

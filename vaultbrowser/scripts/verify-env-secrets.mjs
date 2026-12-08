// Synthetic UI + real document encryption E2E test for Env / Secrets, Secrets filter, and Cmd+K search.
import assert from "node:assert/strict";
import { chromium, expect } from "../../wikibrowser/node_modules/@playwright/test/index.mjs";

const baseUrl = process.env.VAULT_FIXTURE_URL ?? "http://127.0.0.1:3023";
const browser = await chromium.launch({ headless: true });

try {
  for (const width of [1280, 375]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const errors = [];
    const external = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1" && url.protocol !== "blob:") {
        external.push(url.origin);
        return route.abort();
      }
      return route.continue();
    });

    await page.goto(`${baseUrl}/?state=opened`);
    const title = page.getByLabel("Document title");
    await title.waitFor();
    assert.equal(await page.evaluate(() => !!window.syntheticNetwork), true, "Synthetic fixture required");

    // 1. Round-trip Note <-> Env conversion & parse-error preservation
    const kindSelect = page.getByLabel("Document type");
    const cmEditor = page.locator('.cm-content[contenteditable="true"]');
    await cmEditor.click();
    await page.keyboard.insertText("TOKEN=old");
    await kindSelect.selectOption("env");
    await expect(page.getByLabel("Variable key 1")).toHaveValue("TOKEN");
    await expect(page.getByLabel("Variable value 1")).toHaveValue("old");

    await page.getByLabel("Variable value 1").fill("updated");
    await kindSelect.selectOption("note");
    await expect(cmEditor).toContainText("TOKEN=updated");

    // Empty Env -> Note must clear body instead of resurrecting stale values
    await kindSelect.selectOption("env");
    await page.getByLabel("Variable key 1").fill("");
    await page.getByLabel("Variable value 1").fill("");
    await kindSelect.selectOption("note");
    assert.equal((await cmEditor.innerText()).trim(), "");

    // Unterminated quote in Note blocks switching to Env and preserves Note text
    await cmEditor.click();
    await page.keyboard.insertText('BROKEN="unterminated');
    await kindSelect.selectOption("env");
    await expect(kindSelect).toHaveValue("note");
    await expect(cmEditor).toContainText('BROKEN="unterminated');

    // Clear Note and switch cleanly to Env / Secrets
    await cmEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");
    await kindSelect.selectOption("env");
    await expect(kindSelect).toHaveValue("env");

    // 2. Paste .env error rejection + BOM/export/comment/multiline PEM import via Cmd+Enter
    await title.fill(".env.production");
    const pasteBtn = page.getByRole("button", { name: "Paste .env", exact: true });
    await pasteBtn.click();
    const pasteArea = page.locator("#vault-env-paste");
    await expect(pasteArea).toBeFocused();

    await pasteArea.fill('BROKEN="no close');
    await page.getByRole("button", { name: "Import variables", exact: true }).click();
    await expect(page.getByText(/Unterminated double-quoted/i)).toBeVisible();

    const pem = "-----BEGIN KEY-----\nLINE_ONE\nLINE_TWO\n-----END KEY-----";
    await pasteArea.fill(
      [
        "\uFEFF# Production secrets",
        "export OPENAI_API_KEY=sk-live-secret-999 # main key",
        "DOCS_URL=https://example.com#anchor",
        `PEM_KEY="${pem}"`,
      ].join("\n"),
    );
    await pasteArea.press("ControlOrMeta+Enter");
    await expect(page.getByText("Imported 3 variables (3 added).")).toBeVisible();
    await expect(pasteBtn).toBeFocused();

    // Verify default masking and multiline reveal/edit
    const val1 = page.getByLabel("Variable value 1");
    await expect(val1).toHaveAttribute("type", "password");
    const val3 = page.getByLabel("Variable value 3");
    await expect(val3).toHaveAttribute("readonly", "");

    await page.getByRole("button", { name: "Show PEM_KEY", exact: true }).click();
    const pemTextarea = page.getByLabel("Variable value 3");
    assert.equal(await pemTextarea.evaluate((el) => el.tagName), "TEXTAREA");
    await expect(pemTextarea).toHaveValue(pem);
    const updatedPem = `${pem}\nLINE_THREE`;
    await pemTextarea.fill(updatedPem);

    // 3. Add variable focus + Remove neighbor focus + Load .env file merge
    await page.getByRole("button", { name: "Add variable", exact: true }).click();
    const key4 = page.getByLabel("Variable key 4");
    await expect(key4).toBeFocused();
    await key4.fill("TEMP_VAR");
    await page.getByRole("button", { name: "Remove TEMP_VAR", exact: true }).click();
    await expect(page.getByLabel("Variable key 3")).toBeFocused();

    await page.getByLabel("Load .env file").setInputFiles({
      name: "extra.env",
      mimeType: "text/plain",
      buffer: Buffer.from("OPENAI_API_KEY=sk-live-secret-v2\nEXTRA_FLAG=true\n"),
    });
    await expect(page.getByText("Imported 2 variables (1 updated, 1 added).")).toBeVisible();
    await expect(page.getByText("4 variables")).toBeVisible();

    // 4. Tags + Favorite + Encrypted Save + Reopen + Version History + .env Download
    await page.getByLabel("Tags (comma separated)").fill("production, api");
    await page.getByRole("button", { name: "Favorite", exact: true }).click();
    const saveBtn = page.getByRole("button", { name: "Save document", exact: true });
    await saveBtn.click();
    await expect(saveBtn).toBeDisabled();
    await expect(page.locator(".vault-document-list").getByRole("button", { name: ".env.production", exact: true })).toBeVisible();

    // Switch to Welcome note and reopen .env.production to verify encrypted persistence
    await page.getByRole("button", { name: "Welcome note", exact: true }).click();
    await expect(title).toHaveValue("Welcome note");
    await page.getByRole("button", { name: ".env.production", exact: true }).click();
    await expect(title).toHaveValue(".env.production");
    await expect(page.getByLabel("Variable key 1")).toHaveValue("OPENAI_API_KEY");
    await expect(page.getByLabel("Variable value 1")).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show OPENAI_API_KEY", exact: true }).click();
    await expect(page.getByLabel("Variable value 1")).toHaveValue("sk-live-secret-v2");
    await page.getByRole("button", { name: "Show PEM_KEY", exact: true }).click();
    await expect(page.getByLabel("Variable value 3")).toHaveValue(updatedPem);
    await expect(page.getByLabel("Tags (comma separated)")).toHaveValue("production, api");
    await expect(page.getByRole("button", { name: "Favorited", exact: true })).toHaveAttribute("aria-pressed", "true");

    // Save Revision 2 and inspect Revision 1 in history
    await page.getByLabel("Variable value 1").fill("sk-live-secret-v3");
    await saveBtn.click();
    await expect(saveBtn).toBeDisabled();

    await page.getByRole("button", { name: "Show version history", exact: true }).click();
    await page.getByRole("button", { name: "View revision 1", exact: true }).click();
    await expect(page.getByLabel("Variable value 1")).toBeDisabled();
    await page.getByRole("button", { name: "Show OPENAI_API_KEY", exact: true }).click();
    await expect(page.getByLabel("Variable value 1")).toHaveValue("sk-live-secret-v2");
    await page.getByRole("button", { name: "View revision 2", exact: true }).click();
    await expect(page.getByLabel("Variable value 1")).toBeEnabled();

    // Download .env file and inspect its contents
    const [envDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download document", exact: true }).click(),
    ]);
    assert.ok(envDownload.suggestedFilename().endsWith(".env"), `Expected .env filename, got ${envDownload.suggestedFilename()}`);
    const envStream = await envDownload.createReadStream();
    const envChunks = [];
    for await (const chunk of envStream) envChunks.push(chunk);
    const downloadedEnv = Buffer.concat(envChunks).toString("utf8");
    assert.match(downloadedEnv, /OPENAI_API_KEY=sk-live-secret-v3/);
    assert.match(downloadedEnv, /DOCS_URL="https:\/\/example\.com#anchor"/);
    assert.match(downloadedEnv, /LINE_THREE/);

    // 5. JSON backup export preserves mime: text/x-dotenv and restores as Env / Secrets
    await page.getByRole("button", { name: "Import / Export", exact: true }).click();
    await page.getByRole("button", { name: "Export all", exact: true }).click();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export all (JSON)", exact: true }).click(),
    ]);
    const jsonStream = await jsonDownload.createReadStream();
    const jsonChunks = [];
    for await (const chunk of jsonStream) jsonChunks.push(chunk);
    const exportedJson = Buffer.concat(jsonChunks).toString("utf8");
    const parsedExport = JSON.parse(exportedJson);
    const exportedEnvItem = parsedExport.items.find((item) => item.title === ".env.production");
    assert.equal(exportedEnvItem?.mime, "text/x-dotenv");

    // Re-import the exported JSON under a renamed title and verify it opens as Env / Secrets
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const reimportPayload = JSON.stringify({
      ...parsedExport,
      items: [{ ...exportedEnvItem, title: ".env.restored" }],
    });
    await page.getByLabel("Select CSV or JSON file").setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(reimportPayload),
    });
    await page.getByRole("button", { name: "Import 1 item(s)" }).click();
    await expect(page.getByText(/Imported 1 item/)).toBeVisible();
    await page.getByRole("button", { name: "Import / Export", exact: true }).click();

    await page.getByRole("button", { name: ".env.restored", exact: true }).click();
    await expect(page.locator(".vault-editor-kind-badge")).toHaveText("Env / Secrets");
    await expect(page.getByLabel("Variable value 1")).toHaveAttribute("type", "password");

    // 6. Cmd+K search, Secrets/Notes/Favorites filters, Escape close, and mobile layout non-overlap
    await page.locator(".vault-editor-kind-badge").click();
    await page.keyboard.press("ControlOrMeta+K");
    const searchBox = page.getByRole("searchbox", { name: "Search this Vault locally" });
    await expect(searchBox).toBeFocused();

    await page.getByRole("button", { name: "Secrets", exact: true }).click();
    await expect(page.locator(".vault-document-list").getByRole("button", { name: ".env.production", exact: true })).toBeVisible();
    await expect(page.locator(".vault-document-list").getByRole("button", { name: "Welcome note", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await expect(page.locator(".vault-document-list").getByRole("button", { name: "Welcome note", exact: true })).toBeVisible();
    await expect(page.locator(".vault-document-list").getByRole("button", { name: ".env.production", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "All", exact: true }).click();

    // Verify no horizontal overflow and filter chips do not overlap editor header
    const layout = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const filters = document.querySelector(".vault-category-filters")?.getBoundingClientRect();
      const editorHeader = document.querySelector(".vault-editor-head")?.getBoundingClientRect();
      return { overflow, filtersBottom: filters?.bottom ?? 0, editorTop: editorHeader?.top ?? 0 };
    });
    assert.ok(layout.overflow <= 1, `Horizontal overflow at ${width}px: ${layout.overflow}`);
    if (width <= 600) {
      assert.ok(
        layout.filtersBottom <= layout.editorTop + 1,
        `Category filters (${layout.filtersBottom}) overlap editor header (${layout.editorTop}) at ${width}px`,
      );
    }

    await searchBox.fill("production");
    await searchBox.press("Escape");
    await expect(searchBox).toHaveValue("");
    await searchBox.press("Escape");
    await expect(searchBox).toHaveCount(0);

    // 7. Close Vault wipes secrets from DOM
    await page.getByRole("button", { name: "Close Vault", exact: true }).click();
    await expect(page.getByLabel("Document title")).toHaveCount(0);
    const lockedText = await page.evaluate(() => document.body.innerText);
    assert.ok(!lockedText.includes("sk-live-secret-v3"), "Secret leaked in DOM after Close Vault");
    assert.ok(!lockedText.includes("LINE_THREE"), "Multiline secret leaked in DOM after Close Vault");

    assert.deepEqual(errors, [], `Page errors at ${width}px: ${errors.join("; ")}`);
    assert.deepEqual(external, [], `External requests at ${width}px: ${external.join(", ")}`);
    console.log(`PASS ${width}px: full Env/Secrets E2E (round-trip, paste/load, multiline, encrypted save/history/.env download, JSON backup restore, Cmd+K/Secrets filter, lock wipe)`);
    await context.close();
  }
} finally {
  await browser.close();
}

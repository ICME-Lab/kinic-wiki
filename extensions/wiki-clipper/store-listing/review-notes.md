# Review Notes

## Test account and access

The extension requires Internet Identity and writer access to a Kinic Wiki database. For review, provide a test Internet Identity flow or a reviewer database with writer access before submission.

## Primary flows

1. Open extension options.
2. Login with Internet Identity.
3. Select a writable Kinic Wiki database.
4. Open any `http` or `https` page, click the `Kinic Wiki & Vault` toolbar icon, and click **Save current page** on the **Wiki** tab.
5. Confirm that a web snapshot is saved under `/Sources/web/...` in the selected database.
6. Switch to the **Vault** tab in the toolbar popup, sign in with Internet Identity (separate from Wiki sign-in), unlock a Vault, and optionally enable autofill in Vault settings to test login autofill and save/update prompts.
7. Open `https://chatgpt.com`, click the Kinic Wiki Clipper page control, and start export.
8. Open `https://claude.ai`, click the Kinic Wiki Clipper page control, and start export.
9. Open `https://gemini.google.com`, open a conversation, click `Save to Kinic`, and start export.
10. Select a writable database in extension options, open a ChatGPT conversation, send a test question, and confirm that related previews appear only when the selected database contains matching content.
11. Review the store listing and public privacy policy for the TypeSafe, DeepSeek, and Kinic Vault disclosures.

## Notes for reviewers

- The extension injects export UI only on ChatGPT, Claude, and Gemini pages.
- The extension rejects non-web pages such as `chrome://extensions`.
- ChatGPT/Claude/Gemini export uses the user's existing browser session and starts only after user action. Gemini capture reads the rendered current conversation DOM and does not call a Gemini history API.
- Source generation uses a short-lived session nonce returned by the Kinic Wiki canister.
- Source generation sends a source excerpt and candidate Wiki paths/previews to TypeSafe for relevance ranking, then sends selected context to DeepSeek. This occurs only after an explicit save action; no separate blocking consent gate is used.
- Recall is read-only, runs after a database is selected, does not save the submitted question, and never auto-sends inserted context.

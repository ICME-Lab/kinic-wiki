# Permission Justifications

## storage

Stores the selected database id and short-lived export or ingest status. It does not store ChatGPT, Claude, or Gemini conversation bodies after export completes.

## activeTab

Reads the URL and title of the active tab only after the user clicks the extension action. This is required to queue the current page for wiki ingest.

## scripting

Captures visible active page content when the user triggers Wiki capture, and — only after the user explicitly enables Kinic Vault autofill and grants optional site access — runs the autofill content script on matching pages to detect login forms, fill selected credentials, and offer to save or update submitted logins.

## offscreen

Runs Internet Identity and authenticated canister reads/writes in a DOM-capable extension context.

## contextMenus

Adds an extension settings shortcut.

## alarms

Schedules automatic lock timers for unlocked Kinic Vault sessions after inactivity.

## Host permissions

- `https://wiki.kinic.xyz/*`: opens and coordinates Kinic Wiki web app flows.
- `https://vault.kinic.xyz/*`: opens the Kinic Vault web workspace and coordinates isolated Vault authentication.
- `https://id.ai/*`: authenticates with Internet Identity.
- `https://chatgpt.com/*` and `https://chat.openai.com/*`: shows the ChatGPT export UI and, after a Wiki database is selected, reads submitted questions to perform read-only Kinic Recall searches. Conversation export still reads conversations only when the user starts export.
- `https://claude.ai/*`: shows the Claude export UI and reads conversations only when the user starts export.
- `https://gemini.google.com/*`: shows the Gemini export UI and reads the current rendered conversation only when the user starts export.
- `https://icp0.io/*`: communicates with the Kinic Wiki and Kinic Vault canisters on the Internet Computer.
- `https://6emaw-iyaaa-aaaay-aacka-cai.icp0.io/*`: fixed Internet Identity derivation origin for Kinic Wiki.
- `https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io/*`: fixed Internet Identity derivation origin for Kinic Vault.

## Optional host permissions

- `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`: requested together only when the user explicitly enables Kinic Vault autofill in extension settings, so the extension can detect login forms, fill selected credentials, and prompt to save or update submitted logins across websites.

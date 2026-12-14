# Kinic Wiki Clipper Privacy Policy

Public URL: `https://wiki.kinic.xyz/privacy-policy`

Before Chrome Web Store submission, verify that the public URL contains the Wiki Clipper-specific behavior described below. The generic Kinic privacy policy is not enough for this extension listing unless it explicitly covers ChatGPT/Claude/Gemini export, active-tab source capture, Internet Identity auth, and selected database storage.

Kinic Wiki Clipper saves user-selected web page URLs and ChatGPT, Claude, and Gemini conversations into a Kinic Wiki database. The extension requires the user to authenticate with Internet Identity and choose or explicitly create a writable database before writing data.

## Data processed

- Active tab URL and page title when the user clicks the extension action.
- ChatGPT/Claude/Gemini conversation titles, URLs, message roles, and message content when the user starts export.
- The current ChatGPT question transiently after a Wiki database is selected; up to 20 candidate Wiki paths and short previews may be sent to TypeSafe through Kinic Wiki for relevance ranking. Matching previews and a bounded node excerpt are returned only for the active Recall interaction.
- Internet Identity principal and delegation material needed for authenticated canister writes.
- Selected Kinic Wiki database id and temporary extension status values.
- Before a generated Wiki page is created, an excerpt of the captured source and candidate Wiki paths and previews are processed for relevance ranking.
- Kinic Vault logins and metadata when the user explicitly signs in to the separate Vault tab in the toolbar popup. When autofill is enabled and the user submits a login form, the submitted credential may be held temporarily in `chrome.storage.session` solely to display the save/update confirmation banner, then cleared once dismissed or saved. Vault contents are encrypted and decrypted locally in the browser and are never sent to AI services.

## Data use

The extension uses export data to create evidence source files in the selected Kinic Wiki database. Recall data is used only for a read-only search and explicit context insertion; Recall questions and returned previews are not persisted by the extension. Kinic Vault data is used solely to unlock, view, and autofill the user's own encrypted credentials.

## Data sharing

Data is sent to:

- the Kinic Wiki and Kinic Vault canisters through `https://icp0.io`;
- `https://wiki.kinic.xyz` and `https://vault.kinic.xyz` for web app coordination;
- Internet Identity at `https://id.ai` for authentication.
- TypeSafe's United States service for Jev relevance ranking of the source excerpt and candidate paths/previews, and of the current ChatGPT question and candidate paths/previews when Recall ranking is available. TypeSafe states that Input is not used for training or fine-tuning, but the service is not Zero Data Retention and may retain Input for the period needed to provide and protect the service.
- DeepSeek for generation using the source material and only the context selected after ranking.

The extension does not sell user data, use user data for advertising, or transfer user data for unrelated purposes. The use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## User control

Users choose the destination database and initiate each source capture or ChatGPT/Claude/Gemini export. Selecting a Wiki database enables read-only Recall searches after ChatGPT questions are sent. Signing out clears the database selection and stops Recall searches. There is no separate Recall switch. Data written to Kinic Wiki is managed through Kinic Wiki access controls and database operations.

## Contact

Use the support contact listed in the Chrome Web Store listing.

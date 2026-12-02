# KinicWiki App Store Metadata

## App

- Name: KinicWiki: AI Memory
- Subtitle: AI memory & encrypted Vault
- Bundle ID: xyz.kinic.ios.KinicWiki
- Share Extension Bundle ID: xyz.kinic.ios.KinicWiki.ShareExtension
- Widget Bundle ID: xyz.kinic.ios.KinicWiki.WorkItemsWidget
- Vault AutoFill Extension Bundle ID: xyz.kinic.ios.KinicWiki.VaultAutoFill
- Team ID: AKN976G7AK
- App Group: group.xyz.kinic.ios.KinicWiki
- Keychain Access Groups: `AKN976G7AK.xyz.kinic.ios.KinicWiki` (Wiki), `AKN976G7AK.xyz.kinic.ios.KinicWiki.vault` (Vault)
- Primary category: Productivity
- Privacy Policy URL: https://wiki.kinic.xyz/privacy-policy

## Promotional Text

Capture links from Safari, organize them alongside knowledge, memory, sessions, and skills, and find them again when you or your AI needs them.

## Description

KinicWiki is a personal knowledge base for you and your AI.

Save web pages from Safari, organize knowledge into clear folders, and search everything from your iPhone or iPad. Keep sources, memory, sessions, and reusable skills together in one place.

With KinicWiki, you can:

- Capture links from the iOS share sheet
- Browse Knowledge, Memory, Sessions, Skills, and Sources
- Search across your wiki
- Ask questions using evidence from one selected database
- See which documents were searched and used for an answer
- Read Markdown documents, and edit existing notes outside Sources when you are an Owner or Writer
- Choose and manage multiple databases
- Control who can read or write each database
- Store logins and secure notes in Kinic Vault with end-to-end encryption, Face ID unlock, password generation, and iOS AutoFill

Sign in with Internet Identity and keep your wiki and encrypted Vault on the Internet Computer.

Create your first database at no cost. An initial usage grant is included so you can start building your AI memory right away. Additional databases or usage may require payment.

## Keywords

wiki, knowledge, capture, links, notes, Internet Computer

## What's New in 1.0.8

- Added Kinic Vault: an end-to-end encrypted password manager and secure notes workspace isolated from your Wiki databases.
- Added iOS AutoFill Credential Provider extension with Face ID / passcode unlock and offline encrypted caching.
- Added built-in strong password generator, multi-login support, and 5-minute background lock grace window.
- Added dedicated "Delete Vault Data" deletion flow under Settings → Kinic Vault AutoFill.

## Screenshot Story

1. Your AI memory, organized
2. Save any web page from Safari
3. Turn links into lasting knowledge
4. Ask your memory, with sources
5. Keep your memory under your control

## Privacy Notes

- Uses Internet Identity for sign-in.
- Stores pending shared URLs and selected database ID in the app group container.
- Stores Ask AI conversation history on the device.
- When a user submits a question, sends Ask AI questions, the selected target, and up to six recent conversation messages totaling up to 4,000 characters to TypeSafe in the United States for intent classification, and sends candidate paths and previews for focused search ranking.
- When a user submits a question, sends typed questions, bounded conversation context, and relevant Wiki excerpts to DeepSeek for answers. DeepSeek processes and stores data in China. Active encrypted Worker state is retained only for bounded recovery; completed history remains on the device. Provider retention and deletion follow the published privacy policy; immediate provider erasure is not promised.
- Does not include questions, Wiki text, paths, previews, routing probabilities, or API keys in operational logs.
- Wiki citations are checked against documents read for the current question. Ordinary conversation does not require Wiki retrieval.
- Does not declare tracking.
- Does not collect analytics in the native app.

## App Privacy Review

- User ID: Internet Identity principal used for authentication and database access.
- Other User Content: URLs, notes, wiki documents, sources, and database metadata stored in canister state.
- Purchase History: Database funding and purchase records when those features are used.
- Purpose: App Functionality.
- Tracking: No.
- Ask AI uses third-party processing and bounded encrypted recovery state as disclosed in the privacy policy.

## Review Notes

On the KinicWiki sign-in sheet, choose "Continue with Internet Identity", "Continue with Apple", or "Continue with Google". Internet Identity appears first and supports passkey-based access. KinicWiki does not use a separate username/password account; reviewers can create or access an account with the Apple Account already configured on the review device.

After signing in, open Browse and select an accessible database to inspect its folders and documents. In Ask AI, select that database, submit a question about a document to see the cited sources. Questions, the selected target, and bounded recent conversation context are sent to TypeSafe in the United States for intent classification; focused-search candidates are reranked there. Typed questions, bounded recent context, and relevant excerpts are sent to DeepSeek, which processes and stores data in China. Active recovery state is encrypted and bounded, and completed conversation history is stored on the device.

Submission preparation: verify that the review account has access to a populated database, Ask AI is available throughout review, and the current App Privacy answers match the deployed processing. These checks must be completed before copying these notes to App Store Connect.

To test writable features, create a database using the initial free database grant. Select that database, then share an HTTP or HTTPS URL into "Save to KinicWiki" to test capture.

To test Kinic Vault and AutoFill, open the Vault tab and sign in with Internet Identity. Create a Vault, add a login (you can tap the password generator button in the Password field) or a secure note, and verify Face ID / passcode lock and unlock. To test AutoFill, enable KinicWiki in iOS Settings → General → AutoFill & Passwords, sync the Vault, and select a matching saved login in Safari or an app login form.

To test Wiki account deletion, sign in to Wiki, open Settings, and choose "Delete Account" under Account Deletion. The confirmation explains that sole-owned Wiki databases are deleted, shared databases remain while the current user's access is removed, purchased access is revoked, and local account history is erased. To test Vault data deletion, sign in to Kinic Vault, open Settings → Kinic Vault AutoFill, and choose "Delete Vault Data" (note: deleting the Wiki account signs out of Vault as well, so test Vault data deletion before Wiki account deletion or sign back into Vault afterward). The confirmation identifies the signed-in Vault principal and explains that all Vaults owned by that principal (including owned Vaults shared with other members) and local offline AutoFill data are removed, while Wiki databases and Internet Identity are not deleted. Internet Identity itself and transaction records required for settlement and duplicate-grant prevention are not deleted. After successful deletion, the corresponding session signs out automatically.

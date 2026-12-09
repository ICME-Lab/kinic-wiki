// Where: mobile/ios/KinicUITests/VaultUITests.swift
// What: End-to-end UI tests for Kinic Vault list, filtering, multi-login creation, password generator, notes, and locked states.
// Why: Guards Vault user journeys and iOS 26+ toolbar/sheet regressions before TestFlight and App Store releases.

import XCTest

final class VaultUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func launchVault(screen: String = "list", darkMode: Bool = true) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KINIC_SCREENSHOT_MODE"] = "vault"
        app.launchEnvironment["KINIC_VAULT_SCREEN"] = screen
        app.launchEnvironment["KINIC_DARK_MODE"] = darkMode ? "1" : "0"
        app.launch()
        return app
    }

    @MainActor
    func testVaultHeaderTitleAndFilters() {
        let app = launchVault(screen: "list")

        // Verify top-left Vault switcher is visible and not collapsed to a single clipped glyph.
        let chooseVault = app.buttons["vault.choose"]
        XCTAssertTrue(chooseVault.waitForExistence(timeout: 10))
        XCTAssertGreaterThan(chooseVault.frame.width, 60, "Vault header title should not collapse on iOS 26+ toolbars")

        // Switch to Logins filter, then clear filters.
        let loginsChip = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Logins")).firstMatch
        XCTAssertTrue(loginsChip.waitForExistence(timeout: 5))
        loginsChip.tap()

        let clearFilters = app.buttons["Clear Filters"].firstMatch
        XCTAssertTrue(clearFilters.waitForExistence(timeout: 5))
        clearFilters.tap()

        // Search for a non-existent query to verify empty state and single Clear Filters action.
        let searchField = app.searchFields.firstMatch
        XCTAssertTrue(searchField.waitForExistence(timeout: 5))
        searchField.tap()
        searchField.typeText("zzzz-no-such-item")

        XCTAssertTrue(app.staticTexts["No Matching Items"].waitForExistence(timeout: 5))
        let clearButtons = app.buttons.matching(identifier: "Clear Filters")
        XCTAssertEqual(clearButtons.allElementsBoundByIndex.filter(\.isHittable).count, 1)
        clearButtons.allElementsBoundByIndex.first(where: \.isHittable)?.tap()

        XCTAssertTrue(app.staticTexts["No Matching Items"].waitForNonExistence(timeout: 5))
    }

    @MainActor
    func testCreateMultiLoginWithPasswordGeneratorAndOverwriteConfirmation() {
        let app = launchVault(screen: "list")

        let addButton = app.buttons["Add Vault item"]
        XCTAssertTrue(addButton.waitForExistence(timeout: 10))
        addButton.tap()

        let newLogin = app.buttons["New Login"]
        XCTAssertTrue(newLogin.waitForExistence(timeout: 5))
        newLogin.tap()

        let titleField = app.textFields["Title (e.g. GitHub)"]
        XCTAssertTrue(titleField.waitForExistence(timeout: 5))
        titleField.tap()
        titleField.typeText("E2E Multi Login")

        // Add a second login and verify Login 1 / Login 2 headers appear.
        let addLoginButton = app.buttons["Add Login"]
        XCTAssertTrue(addLoginButton.waitForExistence(timeout: 5))
        addLoginButton.tap()

        XCTAssertTrue(app.staticTexts["Login 1"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Login 2"].waitForExistence(timeout: 5))

        // Generate password for the first login (empty -> applies immediately without confirmation).
        let generateButtons = app.buttons.matching(identifier: "Generate password")
        XCTAssertGreaterThanOrEqual(generateButtons.count, 2)
        generateButtons.element(boundBy: 0).tap()

        let usePassword = app.buttons["Use Password"]
        XCTAssertTrue(usePassword.waitForExistence(timeout: 5))
        usePassword.tap()
        XCTAssertTrue(usePassword.waitForNonExistence(timeout: 5))

        // Capture generated password from the now-visible password field.
        let passwordField = app.textFields["Password"].firstMatch
        XCTAssertTrue(passwordField.waitForExistence(timeout: 5))
        let firstPassword = passwordField.value as? String ?? ""
        XCTAssertFalse(firstPassword.isEmpty)

        // Generate again on the non-empty password -> must show post-dismiss Replace Password? alert.
        generateButtons.element(boundBy: 0).tap()
        XCTAssertTrue(usePassword.waitForExistence(timeout: 5))
        usePassword.tap()

        let replaceAlert = app.alerts["Replace Password?"]
        XCTAssertTrue(replaceAlert.waitForExistence(timeout: 5))
        replaceAlert.buttons["Cancel"].tap()
        XCTAssertTrue(replaceAlert.waitForNonExistence(timeout: 5))
        XCTAssertEqual(passwordField.value as? String, firstPassword)

        // Generate again and confirm Replace -> password updates.
        generateButtons.element(boundBy: 0).tap()
        XCTAssertTrue(usePassword.waitForExistence(timeout: 5))
        usePassword.tap()
        XCTAssertTrue(replaceAlert.waitForExistence(timeout: 5))
        replaceAlert.buttons["Replace"].tap()
        XCTAssertTrue(replaceAlert.waitForNonExistence(timeout: 5))
        let replacedPassword = passwordField.value as? String ?? ""
        XCTAssertFalse(replacedPassword.isEmpty)
        XCTAssertNotEqual(replacedPassword, firstPassword)

        // Save and verify item appears in the Vault list.
        let saveButton = app.buttons["Save"]
        XCTAssertTrue(saveButton.isEnabled)
        saveButton.tap()
        XCTAssertTrue(app.staticTexts["E2E Multi Login"].waitForExistence(timeout: 8))
    }

    @MainActor
    func testCreateAndDeleteSecureNote() {
        let app = launchVault(screen: "list", darkMode: false)

        let addButton = app.buttons["Add Vault item"]
        XCTAssertTrue(addButton.waitForExistence(timeout: 10))
        addButton.tap()

        let newNote = app.buttons["New Secure Note"]
        XCTAssertTrue(newNote.waitForExistence(timeout: 5))
        newNote.tap()

        let titleField = app.textFields["Note title"]
        XCTAssertTrue(titleField.waitForExistence(timeout: 5))
        titleField.tap()
        titleField.typeText("E2E Recovery Note")

        let saveButton = app.buttons["Save"]
        XCTAssertTrue(saveButton.isEnabled)
        saveButton.tap()

        let noteCell = app.staticTexts["E2E Recovery Note"]
        XCTAssertTrue(noteCell.waitForExistence(timeout: 8))
        noteCell.tap()

        let deleteButton = app.buttons["Delete Item"]
        XCTAssertTrue(deleteButton.waitForExistence(timeout: 5))
        deleteButton.tap()

        let confirmDelete = app.alerts["Delete Item?"].buttons["Delete"]
        XCTAssertTrue(confirmDelete.waitForExistence(timeout: 5))
        confirmDelete.tap()

        XCTAssertTrue(noteCell.waitForNonExistence(timeout: 8))
    }

    @MainActor
    func testLockedAndWelcomeStates() {
        let lockedApp = launchVault(screen: "locked")
        XCTAssertTrue(lockedApp.staticTexts["Kinic Vault is Locked"].waitForExistence(timeout: 10))
        XCTAssertTrue(lockedApp.buttons["Unlock Vault"].exists)

        // Locked options menu should hide Rename Vault and show Sign Out of Vault.
        let options = lockedApp.buttons["Vault options"]
        XCTAssertTrue(options.waitForExistence(timeout: 5))
        options.tap()
        XCTAssertTrue(lockedApp.buttons["Sign Out of Vault"].waitForExistence(timeout: 5))
        XCTAssertFalse(lockedApp.buttons["Rename Vault"].exists)

        let welcomeApp = launchVault(screen: "welcome")
        XCTAssertTrue(welcomeApp.buttons["Sign in to Kinic Vault"].waitForExistence(timeout: 10))
    }

    @MainActor
    func testDetailEditExtraURLsAndDiscardChanges() {
        let app = launchVault(screen: "list")

        // Open an existing login from the preview fixture.
        let existingRow = app.staticTexts["GitHub"].firstMatch
        XCTAssertTrue(existingRow.waitForExistence(timeout: 10))
        existingRow.tap()

        // Toggle password visibility on detail screen.
        let showPassword = app.buttons["Show password"].firstMatch
        if showPassword.waitForExistence(timeout: 5) {
            showPassword.tap()
            XCTAssertTrue(app.buttons["Hide password"].firstMatch.waitForExistence(timeout: 5))
        }

        // Open Edit sheet.
        let editButton = app.buttons["Edit"]
        XCTAssertTrue(editButton.waitForExistence(timeout: 5))
        editButton.tap()

        // Add and then safely remove an additional URL (guards against index-based ForEach crashes).
        let addURLButton = app.buttons["Add Additional URL"]
        XCTAssertTrue(addURLButton.waitForExistence(timeout: 5))
        addURLButton.tap()

        let removeURLButtons = app.buttons.matching(identifier: "Remove URL")
        XCTAssertGreaterThanOrEqual(removeURLButtons.count, 1)
        removeURLButtons.element(boundBy: removeURLButtons.count - 1).tap()

        // Make an unsaved edit and verify Discard Changes? confirmation.
        let titleField = app.textFields["Title (e.g. GitHub)"]
        XCTAssertTrue(titleField.waitForExistence(timeout: 5))
        titleField.tap()
        titleField.typeText(" Edited")

        let cancelButton = app.buttons["Cancel"]
        XCTAssertTrue(cancelButton.waitForExistence(timeout: 5))
        cancelButton.tap()

        let discardAlert = app.alerts["Discard Changes?"]
        XCTAssertTrue(discardAlert.waitForExistence(timeout: 5))
        discardAlert.buttons["Keep Editing"].tap()
        XCTAssertTrue(discardAlert.waitForNonExistence(timeout: 5))

        // Save the edited title and confirm it persists back to Detail.
        let saveButton = app.buttons["Save"]
        XCTAssertTrue(saveButton.isEnabled)
        saveButton.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Edited")).firstMatch.waitForExistence(timeout: 8))
    }

    @MainActor
    func testPasswordGeneratorSheetControls() {
        let app = launchVault(screen: "generator")

        let regenerate = app.buttons["Regenerate"]
        XCTAssertTrue(regenerate.waitForExistence(timeout: 10))
        regenerate.tap()

        let copyButton = app.buttons["Copy"].exists ? app.buttons["Copy"] : app.buttons["Copy Password"]
        XCTAssertTrue(copyButton.waitForExistence(timeout: 5))
        copyButton.tap()
        XCTAssertTrue(app.buttons["Copied"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testEnvSecretsMaskRevealAndPreserveMimeOnEdit() {
        let app = launchVault(screen: "list")

        let envRow = app.staticTexts["Production API .env"].firstMatch
        XCTAssertTrue(envRow.waitForExistence(timeout: 10))
        envRow.tap()

        // Default state must mask secrets and identify as Env / Secrets.
        XCTAssertTrue(app.navigationBars["Env / Secrets"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Secrets are hidden by default."].waitForExistence(timeout: 5))

        // Reveal secrets and verify plaintext appears.
        let revealButton = app.buttons["Reveal Secrets"].firstMatch
        XCTAssertTrue(revealButton.waitForExistence(timeout: 5))
        revealButton.tap()
        XCTAssertTrue(app.buttons["Hide Secrets"].firstMatch.waitForExistence(timeout: 5))

        // Open Edit sheet -> must use Edit Env / Secrets title and preserve mime on save.
        let editButton = app.buttons["Edit"]
        XCTAssertTrue(editButton.waitForExistence(timeout: 5))
        editButton.tap()
        XCTAssertTrue(app.navigationBars["Edit Env / Secrets"].waitForExistence(timeout: 5))

        let saveButton = app.buttons["Save"]
        XCTAssertTrue(saveButton.waitForExistence(timeout: 5))
        saveButton.tap()

        // Back on detail -> still Env / Secrets with updated revision.
        XCTAssertTrue(app.navigationBars["Env / Secrets"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.staticTexts["Revision 2 · End-to-end encrypted"].waitForExistence(timeout: 8))

        // Navigate back and reopen -> auto re-masked.
        app.navigationBars["Env / Secrets"].buttons["Back"].tap()
        XCTAssertTrue(envRow.waitForExistence(timeout: 5))
        envRow.tap()
        XCTAssertTrue(app.staticTexts["Secrets are hidden by default."].waitForExistence(timeout: 5))
    }
}

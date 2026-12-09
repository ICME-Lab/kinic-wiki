// Where: mobile/ios/KinicTests/VaultWorkspaceModelTests.swift
// What: Unit tests for VaultWorkspaceModel connection isolation, filtering, CRUD, and locking.
// Why: Verifies the iOS Vault tab obeys Wiki/Vault origin separation and preserves credential fields.

import CryptoKit
import Foundation
import KinicVaultCore
import KinicVaultNative
import Testing
@testable import Kinic

struct VaultWorkspaceModelTests {
    @MainActor
    @Test func browsingAnotherVaultKeepsOfflineAutoFill() throws {
        let model = VaultWorkspaceModel.preview(includesSecondVault: true)
        let personalVault = try #require(model.selectedVault)
        let otherVault = try #require(model.vaults.last?.id)
        model.selectVault(otherVault)
        #expect(model.selectedVault == otherVault)
        #expect(!model.isUnlocked)
        #expect(model.items.isEmpty)
        #expect(model.hasOfflineSnapshot)
        #expect(model.offlineAutoFillVault == personalVault)
        #expect(!model.hasOfflineSnapshotForSelectedVault)

        model.selectVault(personalVault)
        #expect(model.hasOfflineSnapshotForSelectedVault)
    }

    @MainActor
    @Test func resolvesRemoteProductionAndRejectsWikiOriginOverlap() throws {
        let vaultCanister = "mcx4q-2qaaa-aaaao-qqn3a-cai"
        let validConfig = AppConfiguration(
            canisterId: AppConfiguration.preview.canisterId,
            apiBaseURL: AppConfiguration.preview.apiBaseURL,
            identityProvider: AppConfiguration.preview.identityProvider,
            derivationOrigin: AppConfiguration.preview.derivationOrigin,
            authOrigin: AppConfiguration.preview.authOrigin,
            paymentBaseURL: AppConfiguration.preview.paymentBaseURL,
            callbackDomain: AppConfiguration.preview.callbackDomain,
            appGroupId: nil,
            keychainAccessGroup: nil,
            iapProductIds: [],
            askAIURL: AppConfiguration.preview.askAIURL,
            deploymentEnvironment: .production,
            vault: VaultBundleConfiguration(
                environment: "production",
                canisterId: vaultCanister,
                apiBaseURL: URL(string: "https://icp0.io")!,
                identityProvider: URL(string: "https://id.ai/authorize")!,
                derivationOrigin: "https://\(vaultCanister).icp0.io",
                callbackDomain: "vault.kinic.xyz"
            )
        )
        let resolved = try VaultWorkspaceModel.resolveConnection(from: validConfig).get()
        #expect(resolved?.environment == .production)
        #expect(resolved?.canisterId == vaultCanister)
        #expect(resolved?.client.derivationOrigin == "https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io")
        #expect(resolved?.callbackURL.absoluteString == "https://vault.kinic.xyz/ios-vault-auth-callback")

        // Must reject reusing Wiki's canister ID.
        let overlappingCanister = AppConfiguration(
            canisterId: AppConfiguration.preview.canisterId,
            apiBaseURL: AppConfiguration.preview.apiBaseURL,
            identityProvider: AppConfiguration.preview.identityProvider,
            derivationOrigin: AppConfiguration.preview.derivationOrigin,
            authOrigin: AppConfiguration.preview.authOrigin,
            paymentBaseURL: AppConfiguration.preview.paymentBaseURL,
            callbackDomain: AppConfiguration.preview.callbackDomain,
            appGroupId: nil,
            keychainAccessGroup: nil,
            iapProductIds: [],
            askAIURL: AppConfiguration.preview.askAIURL,
            deploymentEnvironment: .production,
            vault: VaultBundleConfiguration(
                environment: "production",
                canisterId: AppConfiguration.preview.canisterId,
                apiBaseURL: URL(string: "https://icp0.io")!,
                identityProvider: URL(string: "https://id.ai/authorize")!,
                derivationOrigin: nil,
                callbackDomain: "vault.kinic.xyz"
            )
        )
        #expect(throws: VaultConnectionConfigurationError.sharedWithWikiOrigin) {
            _ = try VaultWorkspaceModel.resolveConnection(from: overlappingCanister).get()
        }
    }

    @MainActor
    @Test func lockRejectsRefreshAndLateSyncResults() throws {
        let model = VaultWorkspaceModel.preview()
        let previousUnlock = model.unlockRevision
        let items = model.items
        let payload = try emptyPersonalVault()
        model.lock()
        model.showWorkspace(payload, items: items, unlockTicket: nil)
        #expect(!model.isUnlocked)
        model.showWorkspace(payload, items: items, unlockTicket: previousUnlock)
        #expect(!model.isUnlocked)
        #expect(model.items.isEmpty)
        model.showWorkspace(payload, items: items, unlockTicket: model.unlockRevision)
        #expect(model.isUnlocked)
    }

    @MainActor
    @Test func editorDraftResumesOnlyAfterFreshUnlockAndClearsOnSave() async throws {
        let model = VaultWorkspaceModel.preview()
        model.beginCreatingItem(.credential)
        let presentation = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: presentation))
        let fields = VaultItemEditorDraft.Fields(
            title: "Example", username: "alice", password: "draft-password",
            primaryURL: "https://example.com", extraURLs: ["https://extra.example.com", ""],
            notes: "draft notes", favorite: true
        )
        draft.fields = fields

        let payload = try emptyPersonalVault()
        model.lock()
        #expect(model.editorPresentation == nil)
        #expect(model.editorDraft(for: presentation) == nil)
        await #expect(throws: VaultWorkspaceError.locked) { try await model.saveEditorDraft(presentation) }

        model.showWorkspace(payload, items: [], unlockTicket: presentation.unlockRevision)
        #expect(model.editorPresentation == nil)
        model.showWorkspace(payload, items: [], unlockTicket: model.unlockRevision)
        let resumed = try #require(model.editorPresentation)
        #expect(resumed.draftID == presentation.draftID)
        #expect(resumed != presentation)
        model.discardEditorDraft(presentation)
        #expect(model.editorDraft(for: resumed)?.fields == fields)
        #expect(model.editorDraft(for: resumed)?.hasUnsavedChanges == true)

        try await model.saveEditorDraft(resumed)
        #expect(model.editorPresentation == nil)
        let summary = try #require(model.items.first)
        let saved = try #require(try model.decryptItem(objectId: summary.objectIdBase64URL))
        #expect(saved.credential?.password == fields.password)
        #expect(saved.credential?.urls == ["https://example.com", "https://extra.example.com"])
        #expect(saved.credential?.notes == fields.notes)
    }

    @MainActor
    @Test func switchingVaultsAndCancellingDiscardEditorDraft() throws {
        let model = VaultWorkspaceModel.preview(includesSecondVault: true)
        let personalVault = try #require(model.selectedVault)
        let otherVault = try #require(model.vaults.last?.id)
        model.beginCreatingItem(.note)
        let original = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: original))
        draft.fields.notes = "Unsaved secure note"

        model.selectVault(otherVault)
        model.selectVault(personalVault)
        model.showWorkspace(try emptyPersonalVault(), items: [], unlockTicket: model.unlockRevision)
        #expect(model.editorPresentation == nil)

        model.beginCreatingItem(.note)
        let replacement = try #require(model.editorPresentation)
        #expect(model.editorDraft(for: replacement)?.fields.notes == "")
        model.discardEditorDraft(replacement)
        #expect(model.editorPresentation == nil)
    }

    @MainActor
    @Test func unmodifiedEditDraftAndWrongKeyDoNotResumeAfterLock() throws {
        let model = VaultWorkspaceModel.preview()
        let firstItem = try #require(model.items.first)
        try model.beginEditingItem(objectId: firstItem.objectIdBase64URL)
        #expect(model.editorPresentation != nil)

        // Locking without editing drops the draft completely so no secrets are retained while locked.
        model.lock()
        model.showWorkspace(try emptyPersonalVault(), items: [], unlockTicket: model.unlockRevision)
        #expect(model.editorPresentation == nil)

        // A modified draft cannot be restored if unlocked with a different root key.
        model.beginCreatingItem(.credential)
        let presentation = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: presentation))
        draft.fields.password = "unsaved-secret"
        model.lock()
        model.showWorkspace(
            try emptyPersonalVault(rootKey: SymmetricKey(size: .bits256)),
            items: [],
            unlockTicket: model.unlockRevision
        )
        #expect(model.editorPresentation == nil)
    }

    private func emptyPersonalVault(
        rootKey: SymmetricKey = SymmetricKey(data: Data(repeating: 9, count: 32))
    ) throws -> VaultAutoFillSyncPayload {
        let context = try VaultContext(
            canister: "rrkah-fqaaa-aaaaa-aaaaq-cai", owner: "rrkah-fqaaa-aaaaa-aaaaq-cai",
            vault: Data(repeating: 1, count: 16), nonce: Data(repeating: 2, count: 32), keyName: "test_key_1"
        )
        return VaultAutoFillSyncPayload(
            snapshot: VaultAutoFillSnapshot(context: context, records: []), rootKey: rootKey
        )
    }

    @MainActor
    @Test func vaultContextRevocationClearsTheEditorDraft() async throws {
        let model = VaultWorkspaceModel.preview()
        model.beginCreatingItem(.note)
        let original = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: original))
        draft.fields.notes = "Unsaved note before revocation"

        await #expect(throws: VaultNativeError.changedDuringSync) {
            try await model.refreshAfterMutation(ticket: 0, load: {
                throw VaultNativeError.changedDuringSync
            }, fallback: {
                Issue.record("A revoked Vault must not reuse the old snapshot")
                throw VaultNativeError.invalidResponse
            })
        }
        #expect(!model.isUnlocked)
        model.showWorkspace(try emptyPersonalVault(), items: [], unlockTicket: model.unlockRevision)
        #expect(model.editorPresentation == nil)
    }

    @MainActor
    @Test func signOutFencesInFlightMutationRefresh() async {
        let model = VaultWorkspaceModel.preview()
        let started = AsyncStream.makeStream(of: Void.self)
        let result = AsyncStream.makeStream(of: Void.self)
        let refresh = Task {
            try await model.refreshAfterMutation(ticket: 0, load: {
                started.continuation.yield()
                for await _ in result.stream { break }
                throw VaultNativeError.invalidResponse
            }, fallback: {
                Issue.record("Stale refresh tried to republish the old snapshot")
                throw VaultNativeError.invalidResponse
            })
        }
        for await _ in started.stream { break }
        model.signOut()
        result.continuation.yield()
        await #expect(throws: CancellationError.self) { try await refresh.value }
        #expect(!model.hasOfflineSnapshot)
        #expect(model.items.isEmpty)
    }

    @MainActor
    @Test func filtersByCategoryTagAndDomainAndSupportsCRUDAndLock() async throws {
        let model = VaultWorkspaceModel.preview()
        #expect(model.isUnlocked)
        #expect(model.items.count == 4)
        #expect(model.itemCount(for: .logins) == 2)
        #expect(VaultCategoryFilter.allCases.map(\.displayName) == ["All", "Favorites", "Logins", "Notes"])
        #expect(model.itemCount(for: .notes) == 2)
        #expect(model.itemCount(for: .favorites) == 3)

        model.selectedCategory = .logins
        #expect(Set(model.filteredItems.map(\.title)) == ["GitHub", "Linear"])

        model.selectedCategory = .all
        model.searchQuery = "gist.github.com"
        #expect(model.filteredItems.map(\.title) == ["GitHub"])

        model.searchQuery = ""

        // Create a new login with custom fields and TOTP.
        let newID = try await model.saveCredential(
            existing: nil,
            title: "Cloudflare",
            record: VaultCredentialRecord(
                label: "Cloudflare",
                username: "ops@kinic.xyz",
                password: "Strong-Password-123!",
                url: "https://dash.cloudflare.com",
                urls: ["https://dash.cloudflare.com"],
                totp: "JBSWY3DPEHPK3PXP",
                notes: "DNS admin",
                customFields: [VaultCustomField(label: "Account ID", value: "acc-123", hidden: false)],
                favorite: true,
                tags: ["infra"]
            )
        )
        #expect(model.items.count == 5)
        let decrypted = try #require(try model.decryptItem(objectId: newID))
        #expect(decrypted.credential?.customFields.first?.value == "acc-123")
        #expect(decrypted.summary.domains == ["dash.cloudflare.com"])

        // Delete it and verify count drops.
        try await model.deleteItem(decrypted.summary)
        #expect(model.items.count == 4)

        // Lock clears in-memory items and blocks decryption.
        model.lock()
        #expect(!model.isUnlocked)
        #expect(model.items.isEmpty)
        #expect(throws: VaultWorkspaceError.locked) {
            _ = try model.decryptItem(objectId: newID)
        }
    }

    @MainActor
    @Test func editorAllowsSavingAndPreservesUnparseableTotp() async throws {
        let model = VaultWorkspaceModel.preview()
        let unparseableTotp = "not-a-valid-base32-or-otpauth!!!"
        #expect(throws: Error.self) {
            _ = try VaultTOTP.parse(unparseableTotp)
        }

        let itemID = try await model.saveCredential(
            existing: nil,
            title: "Legacy Service",
            record: VaultCredentialRecord(
                label: "Legacy Service",
                username: "user@example.com",
                password: "old-password",
                url: "https://legacy.example.com",
                urls: ["https://legacy.example.com"],
                totp: unparseableTotp,
                notes: "Existing notes",
                customFields: [],
                favorite: false,
                tags: ["legacy"]
            )
        )

        let existing = try #require(try model.decryptItem(objectId: itemID))
        #expect(existing.credential?.totp == unparseableTotp)

        // Editor save eligibility and validation hint must not be blocked by unparseable stored TOTP.
        #expect(VaultItemEditorView.canSubmit(isUnlocked: model.isUnlocked, isSaving: false, title: existing.summary.title))
        #expect(VaultItemEditorView.validationHint(title: existing.summary.title) == nil)

        try model.beginEditingItem(objectId: itemID)
        let presentation = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: presentation))
        draft.fields.password = "new-password-456!"
        try await model.saveEditorDraft(presentation)
        let updated = try #require(try model.decryptItem(objectId: itemID))
        #expect(updated.credential?.password == "new-password-456!")
        #expect(updated.credential?.totp == unparseableTotp)
    }

    @Test func backgroundLockGraceDurationLocksAtFiveMinutes() {
        let start = ContinuousClock.now
        #expect(!VaultWorkspaceModel.shouldLockAfterBackground(since: start, at: start))
        #expect(!VaultWorkspaceModel.shouldLockAfterBackground(since: start, at: start.advanced(by: .seconds(299))))
        #expect(VaultWorkspaceModel.shouldLockAfterBackground(since: start, at: start.advanced(by: .seconds(300))))
        #expect(VaultWorkspaceModel.shouldLockAfterBackground(since: start, at: start.advanced(by: .seconds(600))))
        #expect(VaultWorkspaceModel.shouldLockAfterBackground(since: start, at: start.advanced(by: .seconds(-1))))
    }

    @MainActor
    @Test func backgroundGraceStateTransitionsAndDeviceLock() throws {
        let t0 = ContinuousClock.now

        // Under 5 minutes: stays unlocked and preserves active editor draft.
        let model = VaultWorkspaceModel.preview()
        #expect(model.isUnlocked)
        model.beginCreatingItem(.credential)
        let presentation = try #require(model.editorPresentation)
        let draft = try #require(model.editorDraft(for: presentation))
        draft.fields.title = "In-progress login"

        model.appDidEnterBackground(now: t0)
        model.appDidBecomeActive(now: t0.advanced(by: .seconds(299)))
        #expect(model.isUnlocked)
        #expect(model.editorPresentation == presentation)

        // At 5 minutes: locks and seals the active editor draft.
        model.appDidEnterBackground(now: t0.advanced(by: .seconds(300)))
        model.appDidBecomeActive(now: t0.advanced(by: .seconds(600)))
        #expect(!model.isUnlocked)
        #expect(model.editorPresentation == nil)

        // Backgrounding while already locked does not interfere with later state.
        model.appDidEnterBackground(now: t0.advanced(by: .seconds(610)))
        model.appDidBecomeActive(now: t0.advanced(by: .seconds(620)))
        #expect(!model.isUnlocked)

        // Device lock notification locks immediately even within the 5-minute window.
        let deviceLockModel = VaultWorkspaceModel.preview()
        deviceLockModel.appDidEnterBackground(now: t0)
        deviceLockModel.deviceWillLock()
        #expect(!deviceLockModel.isUnlocked)

        // Protected data becoming available after backgrounding (missed willBecomeUnavailable while suspended) fails closed.
        let suspendedLockModel = VaultWorkspaceModel.preview()
        suspendedLockModel.appDidEnterBackground(now: t0)
        suspendedLockModel.deviceProtectedDataDidBecomeAvailable()
        #expect(!suspendedLockModel.isUnlocked)

        // Even if `.active` arrives before `protectedDataDidBecomeAvailable` (clearing backgroundedAt),
        // the late protected-data unlock notification still locks.
        let reorderedNotificationModel = VaultWorkspaceModel.preview()
        reorderedNotificationModel.appDidEnterBackground(now: t0)
        reorderedNotificationModel.appDidBecomeActive(now: t0.advanced(by: .seconds(10)), isProtectedDataAvailable: true)
        #expect(reorderedNotificationModel.isUnlocked)
        reorderedNotificationModel.deviceProtectedDataDidBecomeAvailable()
        #expect(!reorderedNotificationModel.isUnlocked)

        // Returning active while protected data is unavailable fails closed immediately.
        let unavailableDataModel = VaultWorkspaceModel.preview()
        unavailableDataModel.appDidEnterBackground(now: t0)
        unavailableDataModel.appDidBecomeActive(now: t0.advanced(by: .seconds(5)), isProtectedDataAvailable: false)
        #expect(!unavailableDataModel.isUnlocked)

        // Late sync completion while backgrounded must not unlock the workspace.
        let backgroundSyncModel = VaultWorkspaceModel.preview()
        backgroundSyncModel.lock()
        let ticket = backgroundSyncModel.unlockRevision
        backgroundSyncModel.appDidEnterBackground(now: t0)
        let didUnlockWhileBackgrounded = backgroundSyncModel.showWorkspace(
            try emptyPersonalVault(), items: [], unlockTicket: ticket
        )
        #expect(!didUnlockWhileBackgrounded)
        #expect(!backgroundSyncModel.isUnlocked)
    }
}

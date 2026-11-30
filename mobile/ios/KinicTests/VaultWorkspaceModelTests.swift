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
        let context = try VaultContext(
            canister: "rrkah-fqaaa-aaaaa-aaaaq-cai", owner: "rrkah-fqaaa-aaaaa-aaaaq-cai",
            vault: Data(repeating: 1, count: 16), nonce: Data(repeating: 2, count: 32), keyName: "test_key_1"
        )
        let payload = VaultAutoFillSyncPayload(
            snapshot: VaultAutoFillSnapshot(context: context, records: []), rootKey: SymmetricKey(size: .bits256)
        )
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
        #expect(model.items.count == 3)
        #expect(model.itemCount(for: .logins) == 2)
        #expect(model.itemCount(for: .twoFactor) == 1)
        #expect(model.itemCount(for: .notes) == 1)
        #expect(model.itemCount(for: .favorites) == 2)

        model.selectedCategory = .twoFactor
        #expect(model.filteredItems.map(\.title) == ["GitHub"])

        model.selectedCategory = .all
        model.searchQuery = "gist.github.com"
        #expect(model.filteredItems.map(\.title) == ["GitHub"])

        model.searchQuery = ""
        model.selectedTag = "ops"
        #expect(model.filteredItems.map(\.title) == ["SSH & Recovery Checklist"])
        model.selectedTag = nil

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
        #expect(model.items.count == 4)
        let decrypted = try #require(try model.decryptItem(objectId: newID))
        #expect(decrypted.credential?.customFields.first?.value == "acc-123")
        #expect(decrypted.summary.domains == ["dash.cloudflare.com"])

        // Delete it and verify count drops.
        try await model.deleteItem(decrypted.summary)
        #expect(model.items.count == 3)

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

        // Updating the password via the editor's record builder preserves the original TOTP untouched.
        let updatedRecord = VaultItemEditorView.makeCredentialRecord(
            mode: .edit(existing),
            title: existing.summary.title,
            username: existing.credential?.username ?? "",
            password: "new-password-456!",
            primaryURL: existing.credential?.url ?? "",
            extraURLs: [],
            notes: existing.credential?.notes ?? "",
            customFields: existing.credential?.customFields ?? [],
            favorite: existing.summary.favorite,
            tags: existing.summary.tags
        )
        #expect(updatedRecord.password == "new-password-456!")
        #expect(updatedRecord.totp == unparseableTotp)

        let savedID = try await model.saveCredential(
            existing: existing.summary,
            title: existing.summary.title,
            record: updatedRecord
        )
        let updated = try #require(try model.decryptItem(objectId: savedID))
        #expect(updated.credential?.password == "new-password-456!")
        #expect(updated.credential?.totp == unparseableTotp)
    }
}

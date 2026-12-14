// Where: mobile/ios/KinicApp/ViewModels/VaultWorkspaceModel.swift
// What: Unified main-actor state and operations for the Kinic Vault tab and AutoFill sync.
// Why: Vault keeps its own canister, derivation origin, II session, and Keychain store separate from Wiki.

import AuthenticationServices
import CryptoKit
import Foundation
import ICNativeClient
import KinicVaultCore
import KinicVaultNative
import LocalAuthentication
import Observation

enum VaultCategoryFilter: String, CaseIterable, Identifiable, Sendable {
    case all
    case favorites
    case logins
    case notes

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .all: "All"
        case .favorites: "Favorites"
        case .logins: "Logins"
        case .notes: "Notes"
        }
    }

    var systemImage: String {
        switch self {
        case .all: "square.grid.2x2"
        case .favorites: "star.fill"
        case .logins: "key.fill"
        case .notes: "doc.text.fill"
        }
    }

    func matches(_ item: VaultItemSummary) -> Bool {
        switch self {
        case .all: true
        case .favorites: item.favorite
        case .logins: item.kind == .credential
        case .notes: item.kind == .note
        }
    }
}

enum VaultAutoFillStatus: Equatable, Sendable {
    case notSynced
    case syncing
    case onlineOnly
    case ready(credentialCount: Int, syncedAt: Date)
    case providerDisabled(cachedCount: Int, syncedAt: Date)
    case error(String)
}

enum VaultWorkspaceError: Error, LocalizedError, Equatable {
    case notSignedIn
    case noSelectedVault
    case locked
    case invalidInput(String)
    case unavailableOffline

    var errorDescription: String? {
        switch self {
        case .notSignedIn: "Sign in to your Vault to save changes."
        case .noSelectedVault: "Select or create a Vault first."
        case .locked: "Unlock your Vault before opening or editing items."
        case .invalidInput(let message): message
        case .unavailableOffline: "Editing requires an active Vault sign-in."
        }
    }
}

/// Vault has its own derivation origin, II session, and Keychain scope; never reuse the Wiki session.
@MainActor @Observable
final class VaultWorkspaceModel {
    private(set) var available = false
    private(set) var busy = false
    private(set) var isAuthenticating = false
    private(set) var isSaving = false
    private(set) var isDeletingVaultData = false
    private(set) var vaultDeletionError: String?
    private(set) var hasPendingLocalCleanup = false
    private(set) var connectionMode: VaultEnvironment?
    private(set) var configurationError: String?
    private(set) var principal: String? {
        didSet { if oldValue != principal { clearEditorDrafts() } }
    }
    private(set) var vaults: [VaultNativeHeader] = []
    private(set) var selectedVault: Data? {
        didSet { if oldValue != selectedVault { clearEditorDrafts() } }
    }
    private(set) var offlineAutoFillVault: Data?
    private(set) var vaultListError: String?
    private(set) var status = ""
    private(set) var autoFillStatus: VaultAutoFillStatus = .notSynced
    private(set) var isUnlocked = false
    private(set) var hasOfflineSnapshot = false
    private(set) var lastSyncedAt: Date?
    private(set) var items: [VaultItemSummary] = []

    private struct SealedEditorDraftPayload: Codable {
        enum Target: Codable {
            case create(VaultDocumentKind)
            case edit(objectId: String)
        }
        let id: UUID
        let target: Target
        let fields: VaultItemEditorDraft.Fields
    }

    private struct SealedEditorDraft {
        let context: VaultContext
        let draftID: UUID
        let sealedData: Data
    }

    // Active plaintext draft exists only while unlocked; on lock, unsaved edits are AES-GCM sealed under activeRootKey.
    private var storedEditorDraft: (context: VaultContext, draft: VaultItemEditorDraft)?
    @ObservationIgnored private var sealedEditorDraft: SealedEditorDraft?
    @ObservationIgnored private var backgroundedAt: ContinuousClock.Instant?
    @ObservationIgnored private var isInBackground = false

    nonisolated static let backgroundLockGraceDuration: Duration = .seconds(5 * 60)

    nonisolated static func shouldLockAfterBackground(
        since backgroundedAt: ContinuousClock.Instant,
        at now: ContinuousClock.Instant
    ) -> Bool {
        let elapsed = backgroundedAt.duration(to: now)
        return elapsed < .zero || elapsed >= backgroundLockGraceDuration
    }

    private func clearEditorDrafts() {
        storedEditorDraft = nil
        sealedEditorDraft = nil
    }

    var searchQuery = ""
    var selectedCategory: VaultCategoryFilter = .all

    var canConnect: Bool { native != nil && authenticator != nil && cache != nil }
    var isSignedIn: Bool { isPreviewFixture ? principal != nil : (principal != nil && session != nil) }
    var canWrite: Bool { isUnlocked && isSignedIn && selectedVaultHeader != nil && !busy && !isSaving }
    var selectedVaultHeader: VaultNativeHeader? {
        vaults.first(where: { $0.id == selectedVault })
    }
    var hasOfflineSnapshotForSelectedVault: Bool {
        hasOfflineSnapshot && (selectedVault == nil || selectedVault == offlineAutoFillVault)
    }
    var vaultCanisterId: String? { connection?.canisterId }
    var webOriginURL: URL? { connection?.webOrigin }

    var filteredItems: [VaultItemSummary] {
        items
            .filter { item in
                guard selectedCategory.matches(item) else { return false }
                return item.matches(query: searchQuery)
            }
            .sorted { lhs, rhs in
                if lhs.favorite != rhs.favorite {
                    return lhs.favorite && !rhs.favorite
                }
                let cmp = lhs.title.localizedCaseInsensitiveCompare(rhs.title)
                if cmp != .orderedSame { return cmp == .orderedAscending }
                return lhs.username.localizedCaseInsensitiveCompare(rhs.username) == .orderedAscending
            }
    }

    func itemCount(for category: VaultCategoryFilter) -> Int {
        items.count(where: category.matches)
    }

    @ObservationIgnored private var connection: VaultConnectionConfiguration?
    @ObservationIgnored private var sessionStore: VaultAuthSessionStore?
    @ObservationIgnored private var session: ICAuthSession?
    @ObservationIgnored private var native: VaultNativeClient?
    @ObservationIgnored private var authenticator: ICInternetIdentityAuthenticator?
    @ObservationIgnored private var cache: VaultAutoFillSyncController?
    @ObservationIgnored private var activeSnapshot: VaultAutoFillSnapshot?
    @ObservationIgnored private var activeRootKey: SymmetricKey?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private(set) var unlockRevision = 0
    @ObservationIgnored private var didAttemptInitialRestore = false
    @ObservationIgnored private let onCleanupFailure: (String) -> Void
    @ObservationIgnored private let isPreviewFixture: Bool

    init(
        configuration: AppConfiguration,
        onCleanupFailure: @escaping (String) -> Void = { _ in }
    ) {
        self.onCleanupFailure = onCleanupFailure
        self.isPreviewFixture = false

        if let group = configuration.appGroupId,
           let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
           let accessGroup = configuration.vaultKeychainAccessGroup {
            let store = VaultAutoFillSnapshotStore(fileURL: url.appendingPathComponent("VaultAutoFill/snapshot.v1.json"))
            let controller = VaultAutoFillSyncController(
                snapshotStore: store,
                keys: VaultSystemRootKeys(accessGroup: accessGroup),
                identities: VaultSystemIdentityStore()
            )
            cache = controller
            // Revocation remains available on a normal cold launch, without any
            // development configuration or an active authentication session.
            available = true
            offlineAutoFillVault = controller.offlineSnapshotVaultId()
            hasOfflineSnapshot = offlineAutoFillVault != nil
        }

        switch Self.resolveConnection(from: configuration) {
        case .success(let resolved):
            if let resolved {
                configureConnection(resolved, accessGroup: configuration.vaultKeychainAccessGroup)
            }
        case .failure(let error):
            available = true
            configurationError = error.localizedDescription
            status = error.localizedDescription
        }
    }

    private init(
        previewSnapshot: VaultAutoFillSnapshot?,
        previewRootKey: SymmetricKey?,
        previewHeader: VaultNativeHeader?,
        previewUnlocked: Bool,
        previewCanConnect: Bool = false
    ) {
        self.onCleanupFailure = { _ in }
        self.isPreviewFixture = true
        self.available = true
        self.connectionMode = .production
        if previewCanConnect {
            let dummy = try? VaultConnectionConfiguration.remote(
                environment: .production,
                canisterId: "rrkah-fqaaa-aaaaa-aaaaq-cai"
            )
            if let dummy {
                self.connection = dummy
                self.native = VaultNativeClient(configuration: dummy.client, local: false)
                self.authenticator = try? ICInternetIdentityAuthenticator(
                    configuration: dummy.client,
                    callbackURL: dummy.callbackURL
                )
                let store = VaultAutoFillSnapshotStore(fileURL: FileManager.default.temporaryDirectory.appendingPathComponent("preview-vault-\(UUID().uuidString).json"))
                self.cache = VaultAutoFillSyncController(
                    snapshotStore: store,
                    keys: VaultSystemRootKeys(accessGroup: nil),
                    identities: VaultSystemIdentityStore()
                )
            }
        }
        if let previewSnapshot, let previewHeader {
            self.principal = previewSnapshot.context.owner
            self.vaults = [previewHeader]
            self.selectedVault = previewHeader.id
            self.offlineAutoFillVault = previewHeader.id
            self.hasOfflineSnapshot = true
            let syncedAt = Date(timeIntervalSince1970: TimeInterval(previewSnapshot.updatedAtEpochSeconds))
            self.lastSyncedAt = syncedAt
            if previewUnlocked, let previewRootKey {
                self.activeSnapshot = previewSnapshot
                self.activeRootKey = previewRootKey
                self.items = (try? previewSnapshot.listItems(rootKey: previewRootKey)) ?? []
                self.isUnlocked = true
                let credCount = items.count(where: { $0.kind == .credential })
                self.autoFillStatus = .ready(credentialCount: credCount, syncedAt: syncedAt)
                self.status = "Offline AutoFill and QuickType are ready."
            } else {
                self.isUnlocked = false
                self.status = ""
            }
        }
    }

    private func configureConnection(_ resolved: VaultConnectionConfiguration, accessGroup: String?) {
        connection = resolved
        connectionMode = resolved.environment
        available = true
        native = VaultNativeClient(configuration: resolved.client, local: resolved.isLocal)
        sessionStore = VaultAuthSessionStore(configuration: resolved, accessGroup: accessGroup)
        do {
            authenticator = try ICInternetIdentityAuthenticator(
                configuration: resolved.client,
                callbackURL: resolved.callbackURL
            )
            if status.isEmpty {
                status = "Sign in to Kinic Vault to sync your passwords and enable iOS AutoFill."
            }
        } catch {
            configurationError = error.localizedDescription
            status = "Vault authentication could not be configured."
        }
    }

    static func resolveConnection(from configuration: AppConfiguration) -> Result<VaultConnectionConfiguration?, Error> {
#if DEBUG
        if let path = ProcessInfo.processInfo.environment["KINIC_LOCAL_VAULT_CONFIG"],
           !path.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            do {
                let data = try Data(contentsOf: URL(fileURLWithPath: path))
                return .success(try VaultConnectionConfiguration.local(from: data))
            } catch {
                return .failure(VaultWorkspaceError.invalidInput("The local Vault configuration is invalid."))
            }
        }
#endif
        guard let bundleVault = configuration.vault else {
            return .success(nil)
        }
        guard let environment = VaultEnvironment(rawValue: bundleVault.environment.lowercased()),
              environment != .local else {
            return .failure(VaultConnectionConfigurationError.invalidEnvironment(bundleVault.environment))
        }
        do {
            let resolved = try VaultConnectionConfiguration.remote(
                environment: environment,
                canisterId: bundleVault.canisterId,
                apiBaseURL: bundleVault.apiBaseURL,
                internetIdentityURL: bundleVault.identityProvider,
                derivationOrigin: bundleVault.derivationOrigin,
                callbackDomain: bundleVault.callbackDomain,
                forbiddenCanisterIds: [configuration.canisterId],
                forbiddenCallbackDomains: [configuration.callbackDomain]
            )
            return .success(resolved)
        } catch {
            return .failure(error)
        }
    }

    // MARK: - Lifecycle

    func prepareOnAppear() async {
        guard !isPreviewFixture else { return }
        refreshOfflinePresence()
        await refreshAutoFillProviderState()
        if didAttemptInitialRestore {
            if isUnlocked, let selected = selectedVaultHeader {
                await synchronize(selected, unlockTicket: unlockRevision, quietFailure: true)
            }
            return
        }
        didAttemptInitialRestore = true
        await restoreSavedSessionIfPresent()
    }

    func appDidBecomeActive(now: ContinuousClock.Instant = .now, isProtectedDataAvailable: Bool = true) {
        isInBackground = false
        if !isProtectedDataAvailable {
            lock()
        } else if let backgroundedAt {
            self.backgroundedAt = nil
            if Self.shouldLockAfterBackground(since: backgroundedAt, at: now) {
                lock()
            }
        }
        guard !isPreviewFixture else { return }
        refreshOfflinePresence()
        Task { await refreshAutoFillProviderState() }
    }

    func appDidEnterBackground(now: ContinuousClock.Instant = .now) {
        isInBackground = true
        if backgroundedAt == nil {
            backgroundedAt = now
        }
    }

    func deviceWillLock() {
        lock()
    }

    func deviceProtectedDataDidBecomeAvailable() {
        // Always fail closed when protected data transitions from locked -> unlocked,
        // even if `.active` already cleared `backgroundedAt` before this notification arrived.
        lock()
    }

    func lock() {
        backgroundedAt = nil
        sealAndReleaseActiveEditorDraft()
        VaultClipboardHelper.clearPendingSecretIfUnchanged()
        unlockRevision += 1
        activeRootKey = nil
        activeSnapshot = nil
        items = []
        isUnlocked = false
        if status == "Vault unlocked." || status == "Viewing offline Vault. Sign in to sync or edit items." {
            status = ""
        }
    }

    private func sealAndReleaseActiveEditorDraft() {
        guard let stored = storedEditorDraft else { return }
        defer { storedEditorDraft = nil }
        guard stored.draft.hasUnsavedChanges, let rootKey = activeRootKey else {
            sealedEditorDraft = nil
            return
        }
        let target: SealedEditorDraftPayload.Target
        switch stored.draft.mode {
        case .create(let kind):
            target = .create(kind)
        case .edit(let item):
            target = .edit(objectId: item.summary.objectIdBase64URL)
        }
        let payload = SealedEditorDraftPayload(id: stored.draft.id, target: target, fields: stored.draft.fields)
        if let encoded = try? JSONEncoder().encode(payload),
           let sealed = try? AES.GCM.seal(encoded, using: rootKey).combined {
            sealedEditorDraft = SealedEditorDraft(context: stored.context, draftID: stored.draft.id, sealedData: sealed)
        } else {
            sealedEditorDraft = nil
        }
    }

    private func refreshOfflinePresence() {
        guard let cache else { return }
        hasOfflineSnapshot = cache.hasOfflineSnapshot()
        if !hasOfflineSnapshot && !isSignedIn {
            autoFillStatus = .notSynced
            lastSyncedAt = nil
        }
    }

    func refreshAutoFillProviderState() async {
        guard let cache else { return }
        hasOfflineSnapshot = cache.hasOfflineSnapshot()
        let ticket = generation
        let enabled = await cache.isProviderEnabled()
        guard generation == ticket else { return }
        if case .syncing = autoFillStatus { return }
        if case .onlineOnly = autoFillStatus { return }
        let wasDisabled: Bool
        if case .providerDisabled = autoFillStatus {
            wasDisabled = true
        } else {
            wasDisabled = false
        }
        if let snapshot = activeSnapshot, hasOfflineSnapshot, snapshot.context.vault == offlineAutoFillVault {
            let credCount = items.count(where: { $0.kind == .credential && !$0.domains.isEmpty })
            let syncedAt = Date(timeIntervalSince1970: TimeInterval(snapshot.updatedAtEpochSeconds))
            lastSyncedAt = syncedAt
            if enabled && wasDisabled, let rootKey = activeRootKey {
                // iOS clears the credential identity store when the provider is disabled; re-register before reporting ready.
                let payload = VaultAutoFillSyncPayload(snapshot: snapshot, rootKey: rootKey)
                do {
                    try await cache.registerCachedIdentities(payload)
                    guard generation == ticket else { return }
                    autoFillStatus = .ready(credentialCount: credCount, syncedAt: syncedAt)
                } catch {
                    guard generation == ticket else { return }
                    autoFillStatus = .error("AutoFill was re-enabled. Sync your Vault to re-register logins.")
                }
            } else if !enabled {
                autoFillStatus = .providerDisabled(cachedCount: credCount, syncedAt: syncedAt)
            }
        } else if hasOfflineSnapshot {
            let existingCount: Int
            let syncedAt: Date
            switch autoFillStatus {
            case .ready(let count, let date), .providerDisabled(let count, let date):
                existingCount = count
                syncedAt = date
            default:
                existingCount = 0
                syncedAt = lastSyncedAt ?? Date()
            }
            if enabled && wasDisabled {
                // Locked Vault cannot re-register identities without unlocking or syncing.
                autoFillStatus = .notSynced
                status = "AutoFill enabled. Unlock or sync your Vault to register logins."
            } else if !enabled {
                autoFillStatus = .providerDisabled(cachedCount: existingCount, syncedAt: syncedAt)
            }
        } else {
            autoFillStatus = .notSynced
        }
    }

    private func restoreSavedSessionIfPresent() async {
        guard !busy, !isSaving, let native,
              let restored = session ?? (try? sessionStore?.load()) else { return }
        let ticket = generation
        busy = true
        defer { if generation == ticket { busy = false } }
        do {
            let list = try await native.ownedVaults(identity: restored)
            guard generation == ticket else { return }
            session = restored
            principal = restored.principal
            vaults = list
            if let storedEditorDraft, !list.contains(where: { $0.id == storedEditorDraft.context.vault }) {
                self.storedEditorDraft = nil
            }
            if let sealedEditorDraft, !list.contains(where: { $0.id == sealedEditorDraft.context.vault }) {
                self.sealedEditorDraft = nil
            }
            let cachedVault = cache?.offlineSnapshotVaultId()
            if let cachedVault, !list.contains(where: { $0.id == cachedVault }) {
                // Cached Vault no longer exists or access was revoked; clear stale offline material before switching.
                if activeSnapshot?.context.vault == cachedVault { lock() }
                try? await cache?.disable()
                guard generation == ticket else { return }
                hasOfflineSnapshot = false
                offlineAutoFillVault = nil
                lastSyncedAt = nil
                autoFillStatus = .notSynced
            }
            vaultListError = nil
            if let existing = selectedVault, list.contains(where: { $0.id == existing }) {
                selectedVault = existing
            } else if let cachedVault,
                      list.contains(where: { $0.id == cachedVault }) {
                selectedVault = cachedVault
            } else {
                selectedVault = list.first?.id
            }
            status = ""
        } catch {
            guard generation == ticket else { return }
            // Keep offline snapshot accessible if network is unavailable on launch.
            session = restored
            principal = restored.principal
            vaultListError = error.localizedDescription
            if hasOfflineSnapshot {
                status = "Offline mode. Unlock your synced Vault with Face ID."
            } else {
                status = error.localizedDescription
            }
        }
    }

    func retryVaultList() async {
        await restoreSavedSessionIfPresent()
    }

    // MARK: - Biometric Unlock

    func unlockWithDeviceAuthentication() async {
        guard !isPreviewFixture, !busy, !isSaving, let cache else { return }
        let ticket = generation
        let unlockTicket = unlockRevision
        let authContext = await evaluateDeviceOwnerAuthentication(
            reason: "Unlock Kinic Vault to view your saved logins"
        )
        guard generation == ticket, unlockRevision == unlockTicket else { return }
        guard let authContext else {
            status = "Authentication was cancelled or did not complete. Tap Unlock Vault to try again on your iPhone."
            return
        }
        do {
            if hasOfflineSnapshotForSelectedVault,
               let (snapshot, rootKey) = try cache.loadOfflineSnapshot(authenticationContext: authContext),
               selectedVault == nil || snapshot.context.vault == selectedVault {
                guard generation == ticket, unlockRevision == unlockTicket else { return }
                if vaults.contains(where: { $0.id == snapshot.context.vault }) {
                    selectedVault = snapshot.context.vault
                }
                let payload = VaultAutoFillSyncPayload(snapshot: snapshot, rootKey: rootKey)
                let loadedItems = try snapshot.listItems(rootKey: rootKey)
                guard showWorkspace(payload, items: loadedItems, unlockTicket: unlockTicket) else { return }
                status = isSignedIn
                    ? "Vault unlocked."
                    : "Viewing offline Vault. Sign in to sync or edit items."
                do {
                    try await cache.registerCachedIdentities(payload)
                    guard generation == ticket, unlockRevision == unlockTicket else { return }
                    updateCachedStatus(payload, items: loadedItems, providerEnabled: true)
                } catch VaultNativeError.providerDisabled {
                    guard generation == ticket, unlockRevision == unlockTicket else { return }
                    updateCachedStatus(payload, items: loadedItems, providerEnabled: false)
                } catch {
                    guard generation == ticket, unlockRevision == unlockTicket else { return }
                    autoFillStatus = .error("Could not register AutoFill logins. Try syncing your Vault.")
                }
                guard generation == ticket, unlockRevision == unlockTicket else { return }
                if let selected = selectedVaultHeader {
                    await synchronize(selected, unlockTicket: unlockTicket, quietFailure: true)
                }
                return
            }
        } catch {
            guard generation == ticket, unlockRevision == unlockTicket else { return }
            if !isSignedIn {
                status = "Could not decrypt the cached Vault. Sign in and sync again."
                return
            }
        }
        if let selected = selectedVaultHeader, isSignedIn {
            await synchronize(selected, unlockTicket: unlockTicket)
        } else {
            status = vaultListError == nil ? "No offline Vault was found on this device." : "Could not load your Vaults."
        }
    }

    private func evaluateDeviceOwnerAuthentication(reason: String) async -> LAContext? {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            return nil
        }
        let ok = await withCheckedContinuation { continuation in
            context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
                continuation.resume(returning: ok)
            }
        }
        return ok ? context : nil
    }

    // MARK: - Authentication & Vault Management

    func signIn() async {
        guard !busy, let authenticator, let native, let cache else { return }
        generation += 1
        let ticket = generation
        busy = true
        isSaving = false
        isAuthenticating = true
        session = nil; principal = nil; vaults = []; selectedVault = nil
        vaultListError = nil
        lock()
        let unlockTicket = unlockRevision
        defer {
            if generation == ticket {
                busy = false
                isAuthenticating = false
            }
        }
        do {
            await native.forgetKeys()
            guard generation == ticket else { return }
            try? sessionStore?.clear()
            try await cache.disable()
            guard generation == ticket else { return }
            hasOfflineSnapshot = false
            offlineAutoFillVault = nil
            autoFillStatus = .notSynced

            let prefersEphemeral = (connection?.isLocal == true)
                || KinicAuthService.debugPrefersEphemeralWebBrowserSession(environment: ProcessInfo.processInfo.environment)
            let identity = try await authenticator.authenticate(prefersEphemeralWebBrowserSession: prefersEphemeral)
            guard generation == ticket else { return }
            try? sessionStore?.save(identity)
            session = identity
            principal = identity.principal
            let list = try await native.ownedVaults(identity: identity)
            guard generation == ticket else { return }

            vaults = list
            selectedVault = list.first?.id
            if list.isEmpty {
                status = "No Vaults yet. Create your first Vault to begin."
            } else if let first = list.first {
                offlineAutoFillVault = first.id
                busy = false
                isAuthenticating = false
                await synchronize(first, unlockTicket: unlockTicket)
            }
        } catch {
            if generation == ticket {
                if session != nil { vaultListError = error.localizedDescription }
                status = error.localizedDescription
            }
        }
    }

    func createFirstVault() async {
        guard !busy, let identity = session, let native else { return }
        let ticket = generation
        busy = true
        defer { if generation == ticket { busy = false } }
        do {
            // Initialize free starter operating credit if this is a brand-new Vault principal.
            try? await native.initializeAccount(identity: identity)
            guard generation == ticket else { return }
            let header = try await native.createVault(identity: identity)
            guard generation == ticket else { return }
            vaults.append(header)
            selectedVault = header.id
            if offlineAutoFillVault == nil { offlineAutoFillVault = header.id }
            status = "Vault created. Unlock to sync and browse it."
            busy = false
            await unlockWithDeviceAuthentication()
        } catch {
            if generation == ticket {
                status = error.localizedDescription
            }
        }
    }

    func renameSelectedVault(to name: String) async throws {
        guard !busy, !isSaving else { throw VaultNativeError.busy }
        guard let identity = session, let native, let selected = selectedVaultHeader else {
            throw VaultWorkspaceError.noSelectedVault
        }
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard VaultNativeClient.isValidVaultName(trimmed) else {
            throw VaultWorkspaceError.invalidInput("Vault name must be 1–64 characters with no control characters.")
        }
        let ticket = generation
        isSaving = true
        defer { if generation == ticket { isSaving = false } }
        do {
            try await native.renameVault(header: selected, name: trimmed, identity: identity)
            guard generation == ticket else { throw CancellationError() }
            let updated = try await native.ownedVaults(identity: identity)
            guard generation == ticket else { throw CancellationError() }
            vaults = updated
            guard updated.contains(where: { $0.id == selected.id }) else { throw VaultNativeError.accessLost }
            status = "Vault renamed to \(trimmed)."
        } catch VaultNativeError.accessLost {
            guard generation == ticket else { throw CancellationError() }
            forgetInaccessibleVault(selected.id)
            throw VaultNativeError.accessLost
        }
    }

    func synchronize() async {
        guard let selected = selectedVaultHeader else { return }
        await synchronize(selected, unlockTicket: isUnlocked ? unlockRevision : nil)
    }

    func setOfflineAutoFillVault(_ id: Data) async {
        guard let vault = vaults.first(where: { $0.id == id }) else { return }
        await synchronize(vault, unlockTicket: isUnlocked ? unlockRevision : nil, configureAutoFill: true)
    }

    private func synchronize(
        _ vault: VaultNativeHeader, unlockTicket: Int?,
        configureAutoFill: Bool = false, quietFailure: Bool = false
    ) async {
        guard !busy, !isSaving, let identity = session, let native, let cache else { return }
        let ticket = generation
        let updatesAutoFill = configureAutoFill || offlineAutoFillVault == vault.id
        let previousAutoFillStatus = autoFillStatus
        busy = true
        if updatesAutoFill { autoFillStatus = .syncing }
        defer { if generation == ticket { busy = false } }
        do {
            let payload = try await native.fetchSnapshot(header: vault, identity: identity)
            guard generation == ticket else { return }
            if configureAutoFill { offlineAutoFillVault = vault.id }
            try await publishSnapshot(payload, cache: cache, ticket: ticket, unlockTicket: unlockTicket)
        } catch {
            guard generation == ticket else { return }
            if case VaultNativeError.accessLost = error {
                if updatesAutoFill { autoFillStatus = previousAutoFillStatus }
                forgetInaccessibleVault(vault.id)
            } else if case VaultNativeError.changedDuringSync = error {
                if updatesAutoFill { autoFillStatus = previousAutoFillStatus }
                if selectedVault == vault.id || offlineAutoFillVault == vault.id {
                    revokeMaterial(message: "The Vault changed. Unlock it again.", refreshList: true, clearOffline: offlineAutoFillVault == vault.id)
                } else {
                    status = "The Vault changed. Try again."
                }
            } else if quietFailure {
                if updatesAutoFill { autoFillStatus = previousAutoFillStatus }
            } else {
                if updatesAutoFill { autoFillStatus = .error(error.localizedDescription) }
                status = error.localizedDescription
            }
        }
    }

    @discardableResult
    func showWorkspace(_ payload: VaultAutoFillSyncPayload, items: [VaultItemSummary], unlockTicket: Int?) -> Bool {
        guard unlockTicket == unlockRevision, !isInBackground else { return false }
        if let storedEditorDraft, storedEditorDraft.context != payload.snapshot.context {
            self.storedEditorDraft = nil
        }
        if let sealedEditorDraft, sealedEditorDraft.context != payload.snapshot.context {
            self.sealedEditorDraft = nil
        }
        activeSnapshot = payload.snapshot
        activeRootKey = payload.rootKey
        self.items = items
        isUnlocked = true
        restoreSealedEditorDraftIfPresent(payload: payload)
        return true
    }

    private func restoreSealedEditorDraftIfPresent(payload: VaultAutoFillSyncPayload) {
        guard storedEditorDraft == nil, let sealed = sealedEditorDraft else { return }
        sealedEditorDraft = nil
        guard sealed.context == payload.snapshot.context,
              let box = try? AES.GCM.SealedBox(combined: sealed.sealedData),
              let plaintext = try? AES.GCM.open(box, using: payload.rootKey),
              let decoded = try? JSONDecoder().decode(SealedEditorDraftPayload.self, from: plaintext) else {
            return
        }
        switch decoded.target {
        case .create(let kind):
            guard kind != .attachment else { return }
            storedEditorDraft = (
                payload.snapshot.context,
                VaultItemEditorDraft(id: decoded.id, mode: .create(kind), restoredFields: decoded.fields)
            )
        case .edit(let objectId):
            guard let item = try? payload.snapshot.decryptItem(objectIdBase64URL: objectId, rootKey: payload.rootKey),
                  item.summary.kind != .attachment else { return }
            storedEditorDraft = (
                payload.snapshot.context,
                VaultItemEditorDraft(id: decoded.id, mode: .edit(item), restoredFields: decoded.fields)
            )
        }
    }

    private func updateCachedStatus(
        _ payload: VaultAutoFillSyncPayload, items: [VaultItemSummary], providerEnabled: Bool
    ) {
        offlineAutoFillVault = payload.snapshot.context.vault
        hasOfflineSnapshot = true
        let syncedAt = Date(timeIntervalSince1970: TimeInterval(payload.snapshot.updatedAtEpochSeconds))
        lastSyncedAt = syncedAt
        let credCount = items.count(where: { $0.kind == .credential && !$0.domains.isEmpty })
        autoFillStatus = providerEnabled
            ? .ready(credentialCount: credCount, syncedAt: syncedAt)
            : .providerDisabled(cachedCount: credCount, syncedAt: syncedAt)
    }

    func refreshAfterMutation(
        ticket: Int,
        load: () async throws -> VaultAutoFillSyncPayload,
        fallback: () throws -> VaultAutoFillSyncPayload
    ) async throws -> VaultAutoFillSyncPayload {
        guard generation == ticket else { throw CancellationError() }
        do {
            let payload = try await load()
            guard generation == ticket else { throw CancellationError() }
            return payload
        } catch {
            guard generation == ticket else { throw CancellationError() }
            switch error {
            case is CancellationError:
                throw error
            case VaultNativeError.accessLost:
                if let selectedVault { forgetInaccessibleVault(selectedVault) }
                throw error
            case VaultNativeError.changedDuringSync:
                revokeMaterial(message: "The Vault changed. Unlock it again.", refreshList: true, clearOffline: selectedVault == offlineAutoFillVault)
                throw error
            default:
                return try fallback()
            }
        }
    }

    private func publishSnapshot(
        _ payload: VaultAutoFillSyncPayload, cache: VaultAutoFillSyncController,
        ticket: Int, unlockTicket: Int?
    ) async throws {
        guard generation == ticket else { throw CancellationError() }
        let loadedItems = try payload.snapshot.listItems(rootKey: payload.rootKey)
        let vault = payload.snapshot.context.vault
        if selectedVault == vault {
            showWorkspace(payload, items: loadedItems, unlockTicket: unlockTicket)
        }
        guard offlineAutoFillVault == vault else {
            status = "Vault updated."
            return
        }
        do {
            try await cache.synchronize(context: payload.snapshot.context) { payload }
            let enabled = await cache.isProviderEnabled()
            guard generation == ticket else { return }
            updateCachedStatus(payload, items: loadedItems, providerEnabled: enabled)
            status = enabled
                ? "Offline AutoFill and QuickType are ready."
                : "Vault synced. Turn on KinicWiki in iOS Settings → General → AutoFill & Passwords."
        } catch VaultNativeError.providerDisabled {
            guard generation == ticket else { return }
            updateCachedStatus(payload, items: loadedItems, providerEnabled: false)
            status = "Vault synced. Turn on KinicWiki in iOS Settings → General → AutoFill & Passwords."
        } catch VaultNativeError.snapshotTooLarge {
            guard generation == ticket else { return }
            hasOfflineSnapshot = false
            lastSyncedAt = nil
            autoFillStatus = .onlineOnly
            status = "This Vault is available online. It exceeds the offline AutoFill cache limit."
        } catch {
            guard generation == ticket else { return }
            let cachedVault = cache.offlineSnapshotVaultId()
            hasOfflineSnapshot = cachedVault != nil
            if let cachedVault { offlineAutoFillVault = cachedVault }
            autoFillStatus = .error(error.localizedDescription)
            status = "Offline AutoFill update failed: \(error.localizedDescription)"
        }
    }

    private func applyPreviewPayload(_ payload: VaultAutoFillSyncPayload) throws {
        let loadedItems = try payload.snapshot.listItems(rootKey: payload.rootKey)
        showWorkspace(payload, items: loadedItems, unlockTicket: unlockRevision)
        updateCachedStatus(payload, items: loadedItems, providerEnabled: true)
    }

    // MARK: - Decryption & CRUD (SaveInline / DeleteObject)

    // MARK: - Item Editor

    var editorPresentation: VaultEditorPresentation? {
        guard isUnlocked, isSignedIn,
              let storedEditorDraft,
              selectedVault == storedEditorDraft.context.vault,
              activeSnapshot?.context == storedEditorDraft.context else { return nil }
        return VaultEditorPresentation(draftID: storedEditorDraft.draft.id, unlockRevision: unlockRevision)
    }

    func editorDraft(for presentation: VaultEditorPresentation) -> VaultItemEditorDraft? {
        guard editorPresentation == presentation else { return nil }
        return storedEditorDraft?.draft
    }

    func beginCreatingItem(_ kind: VaultDocumentKind) {
        guard canWrite, kind != .attachment, let context = activeSnapshot?.context,
              context.vault == selectedVault, storedEditorDraft == nil else { return }
        storedEditorDraft = (context, VaultItemEditorDraft(mode: .create(kind)))
    }

    func beginEditingItem(objectId: String) throws {
        guard canWrite, let context = activeSnapshot?.context,
              context.vault == selectedVault, storedEditorDraft == nil,
              let item = try decryptItem(objectId: objectId), item.summary.kind != .attachment else { return }
        storedEditorDraft = (context, VaultItemEditorDraft(mode: .edit(item)))
    }

    func discardEditorDraft(_ presentation: VaultEditorPresentation) {
        guard editorPresentation == presentation else { return }
        clearEditorDrafts()
    }

    func saveEditorDraft(_ presentation: VaultEditorPresentation) async throws {
        guard let draft = editorDraft(for: presentation) else { throw VaultWorkspaceError.locked }
        guard canWrite else { throw VaultNativeError.busy }
        let fields = draft.fields
        switch draft.mode.kind {
        case .credential:
            _ = try await saveCredential(
                existing: draft.mode.existingSummary, title: fields.title, record: draft.credentialRecord
            )
        case .note:
            _ = try await saveNote(
                existing: draft.mode.existingSummary, title: fields.title, body: draft.serializedNoteBody,
                favorite: fields.favorite, tags: draft.tags
            )
        case .attachment:
            throw VaultWorkspaceError.invalidInput("Attachments cannot be edited inline.")
        }
        // A save may complete after the app has locked or after newer edits; clear only the exact draft that was saved.
        if storedEditorDraft?.draft.id == presentation.draftID, storedEditorDraft?.draft.fields == fields {
            storedEditorDraft = nil
        }
        if sealedEditorDraft?.draftID == presentation.draftID {
            sealedEditorDraft = nil
        }
    }

    func decryptItem(objectId: String) throws -> VaultDecryptedItem? {
        guard isUnlocked, let snapshot = activeSnapshot, let rootKey = activeRootKey else {
            throw VaultWorkspaceError.locked
        }
        return try snapshot.decryptItem(objectIdBase64URL: objectId, rootKey: rootKey)
    }

    func saveCredential(
        existing: VaultItemSummary?,
        title: String,
        record: VaultCredentialRecord
    ) async throws -> String {
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTitle.isEmpty else {
            throw VaultWorkspaceError.invalidInput("Enter a title for this login.")
        }
        var sanitizedRecord = record
        sanitizedRecord.tags = Array(
            record.tags
                .map { VaultMetadata.truncateText($0.trimmingCharacters(in: .whitespacesAndNewlines), limit: 64) }
                .filter { !$0.isEmpty }
                .prefix(32)
        )
        let metadata = VaultCredentialCodec.buildMetadata(title: trimmedTitle, record: sanitizedRecord)
        let plaintext = try VaultCredentialCodec.serialize(sanitizedRecord)
        return try await saveInlineDocument(
            existing: existing,
            metadata: metadata,
            plaintext: plaintext
        )
    }

    func saveNote(
        existing: VaultItemSummary?,
        title: String,
        body: String,
        favorite: Bool,
        tags: [String]
    ) async throws -> String {
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTitle.isEmpty else {
            throw VaultWorkspaceError.invalidInput("Enter a title for this note.")
        }
        let cleanTags = Array(
            Set(
                tags
                    .map { VaultMetadata.truncateText($0.trimmingCharacters(in: .whitespacesAndNewlines), limit: 64) }
                    .filter { !$0.isEmpty }
            )
        ).sorted()
        let metadata = VaultMetadata(
            kind: .note,
            title: VaultMetadata.truncateText(trimmedTitle, limit: 512),
            mime: existing?.mime,
            favorite: favorite ? true : nil,
            tags: cleanTags.isEmpty ? nil : Array(cleanTags.prefix(32))
        )
        return try await saveInlineDocument(
            existing: existing,
            metadata: metadata,
            plaintext: Data(body.utf8)
        )
    }

    func toggleFavorite(for summary: VaultItemSummary) async throws {
        guard let decrypted = try decryptItem(objectId: summary.objectIdBase64URL) else {
            throw VaultNativeError.notFound
        }
        switch summary.kind {
        case .credential:
            guard var record = decrypted.credential else { throw VaultNativeError.invalidResponse }
            record.favorite.toggle()
            _ = try await saveCredential(existing: summary, title: summary.title, record: record)
        case .note:
            _ = try await saveNote(
                existing: summary,
                title: summary.title,
                body: decrypted.noteText ?? "",
                favorite: !summary.favorite,
                tags: summary.tags
            )
        case .attachment:
            break
        }
    }

    private func saveInlineDocument(
        existing: VaultItemSummary?,
        metadata: VaultMetadata,
        plaintext: Data
    ) async throws -> String {
        if isPreviewFixture {
            return try savePreviewDocument(existing: existing, metadata: metadata, plaintext: plaintext)
        }
        guard !busy, !isSaving else { throw VaultNativeError.busy }
        guard let identity = session, let native, let selected = selectedVaultHeader else {
            throw isSignedIn ? VaultWorkspaceError.noSelectedVault : VaultWorkspaceError.notSignedIn
        }
        guard isUnlocked, let snapshot = activeSnapshot, let cache else { throw VaultWorkspaceError.locked }
        guard snapshot.context.vault == selected.id else { throw VaultCryptoError.invalidContext }
        let unlockTicket = unlockRevision
        let existingObjectData: Data?
        if let existing {
            existingObjectData = try Base64URL.decode(existing.objectIdBase64URL)
        } else {
            existingObjectData = nil
        }

        let ticket = generation
        isSaving = true
        defer { if generation == ticket { isSaving = false } }

        let saved: VaultNativeSavedRecord
        do {
            saved = try await native.saveInline(
                header: selected,
                metadata: metadata,
                plaintext: plaintext,
                existingObject: existingObjectData,
                expectedRevision: existing?.revision ?? 0,
                identity: identity
            )
        } catch VaultNativeError.accessLost {
            if generation == ticket {
                forgetInaccessibleVault(selected.id)
            }
            throw VaultNativeError.accessLost
        }
        guard generation == ticket else { throw CancellationError() }

        guard snapshot.context == saved.context else { throw VaultCryptoError.invalidContext }
        let payload = try await refreshAfterMutation(ticket: ticket) {
            try await native.fetchSnapshot(header: selected, identity: identity)
        } fallback: {
            let updatedSnapshot = snapshot.upsertingRecord(
                saved.snapshotRecord,
                updatedAtEpochSeconds: snapshot.updatedAtEpochSeconds
            )
            return VaultAutoFillSyncPayload(snapshot: updatedSnapshot, rootKey: saved.rootKey)
        }
        try await publishSnapshot(payload, cache: cache, ticket: ticket, unlockTicket: unlockTicket)
        return saved.snapshotRecord.objectIdBase64URL
    }

    func deleteItem(_ summary: VaultItemSummary) async throws {
        if isPreviewFixture {
            guard let snapshot = activeSnapshot, let rootKey = activeRootKey else { return }
            let updated = snapshot.removingRecord(objectIdBase64URL: summary.objectIdBase64URL)
            try applyPreviewPayload(VaultAutoFillSyncPayload(snapshot: updated, rootKey: rootKey))
            return
        }
        guard !busy, !isSaving else { throw VaultNativeError.busy }
        guard let identity = session, let native, let selected = selectedVaultHeader else {
            throw isSignedIn ? VaultWorkspaceError.noSelectedVault : VaultWorkspaceError.notSignedIn
        }
        guard isUnlocked, let snapshot = activeSnapshot, let rootKey = activeRootKey, let cache else {
            throw VaultWorkspaceError.locked
        }
        guard snapshot.context.vault == selected.id else { throw VaultCryptoError.invalidContext }
        let unlockTicket = unlockRevision
        let objectData = try Base64URL.decode(summary.objectIdBase64URL)
        let ticket = generation
        isSaving = true
        defer { if generation == ticket { isSaving = false } }

        do {
            try await native.deleteObject(
                header: selected,
                object: objectData,
                expectedRevision: summary.revision,
                identity: identity
            )
        } catch VaultNativeError.accessLost {
            if generation == ticket {
                forgetInaccessibleVault(selected.id)
            }
            throw VaultNativeError.accessLost
        }
        guard generation == ticket else { throw CancellationError() }

        let payload = try await refreshAfterMutation(ticket: ticket) {
            try await native.fetchSnapshot(header: selected, identity: identity)
        } fallback: {
            let updatedSnapshot = snapshot.removingRecord(
                objectIdBase64URL: summary.objectIdBase64URL,
                updatedAtEpochSeconds: snapshot.updatedAtEpochSeconds
            )
            return VaultAutoFillSyncPayload(snapshot: updatedSnapshot, rootKey: rootKey)
        }
        try await publishSnapshot(payload, cache: cache, ticket: ticket, unlockTicket: unlockTicket)
    }

    private func savePreviewDocument(
        existing: VaultItemSummary?,
        metadata: VaultMetadata,
        plaintext: Data
    ) throws -> String {
        guard let snapshot = activeSnapshot, let rootKey = activeRootKey else {
            throw VaultWorkspaceError.locked
        }
        let object = try existing.map { try Base64URL.decode($0.objectIdBase64URL) } ?? Data((0..<16).map { _ in UInt8.random(in: 0...255) })
        let nextRev = (existing?.revision ?? 0) + 1
        let encrypted = try VaultDocumentV3.encrypt(
            rootKey: rootKey,
            context: snapshot.context,
            object: object,
            revision: nextRev,
            metadata: metadata,
            plaintext: plaintext
        )
        let record = VaultAutoFillRecordSnapshot(
            objectIdBase64URL: Base64URL.encode(object),
            revision: nextRev,
            manifestBase64URL: Base64URL.encode(encrypted.manifest),
            chunksBase64URL: encrypted.chunks.map(Base64URL.encode),
            hashesBase64URL: encrypted.hashes.map(Base64URL.encode)
        )
        let updated = snapshot.upsertingRecord(record)
        try applyPreviewPayload(VaultAutoFillSyncPayload(snapshot: updated, rootKey: rootKey))
        return record.objectIdBase64URL
    }

    // MARK: - Selection & Revocation

    private func forgetInaccessibleVault(_ id: Data) {
        vaults.removeAll { $0.id == id }
        let wasSelected = selectedVault == id
        let clearOffline = offlineAutoFillVault == id
        if wasSelected { selectedVault = vaults.first?.id }
        if clearOffline { offlineAutoFillVault = nil }
        if wasSelected || clearOffline {
            revokeMaterial(message: "Access to this Vault was lost.", clearOffline: clearOffline)
        } else {
            status = "Access to this Vault was lost."
        }
    }

    private func revokeMaterial(message: String, refreshList: Bool = false, clearOffline: Bool = true) {
        generation += 1
        let ticket = generation
        busy = true
        isSaving = false
        isAuthenticating = false
        clearEditorDrafts()
        lock()
        if clearOffline {
            hasOfflineSnapshot = false
            lastSyncedAt = nil
            autoFillStatus = .notSynced
        }
        status = message
        let cleanup = clearOffline ? cache?.invalidate() : nil
        let client = native
        Task {
            await client?.forgetKeys()
            do {
                try await cleanup?.value
                guard generation == ticket else { return }
                if refreshList, let client, let identity = session {
                    let previous = selectedVault
                    let list = try await client.ownedVaults(identity: identity)
                    guard generation == ticket else { return }
                    vaults = list
                    selectedVault = list.first(where: { $0.id == previous })?.id ?? list.first?.id
                }
                status = message
            } catch {
                guard generation == ticket else { return }
                status = "Offline Vault cleanup is incomplete. Try disabling again."
                autoFillStatus = .error(status)
                onCleanupFailure(status)
            }
            if generation == ticket { busy = false }
        }
    }

    func selectVault(_ id: Data) {
        guard !busy, !isSaving, selectedVault != id, vaults.contains(where: { $0.id == id }) else { return }
        generation += 1
        selectedVault = id
        lock()
        searchQuery = ""
        selectedCategory = .all
        status = ""
    }

    func openVault(_ id: Data) async {
        guard !busy, !isSaving, isSignedIn, selectedVault != id else { return }
        selectVault(id)
        guard selectedVault == id else { return }
        await unlockWithDeviceAuthentication()
    }

    func signOut() {
        VaultClipboardHelper.clearPendingSecretIfUnchanged()
        session = nil
        principal = nil
        vaults = []
        selectedVault = nil
        offlineAutoFillVault = nil
        vaultListError = nil
        vaultDeletionError = nil
        try? sessionStore?.clear()
        revokeMaterial(message: "Offline AutoFill disabled on this device.")
    }

    /// Deletes all owned Vaults (Active, Deleting, and Pending) until the canister confirms
    /// completion, then clears local Vault credentials and AutoFill data.
    func deleteAllOwnedVaultsAndSignOut() async -> Bool {
        guard !isDeletingVaultData, !busy, !isSaving else { return false }
        guard let identity = session ?? (try? sessionStore?.load()), let native else {
            vaultDeletionError = "Sign in to Kinic Vault before deleting Vault data."
            return false
        }
        let startTicket = generation
        isDeletingVaultData = true
        busy = true
        vaultDeletionError = nil
        defer {
            isDeletingVaultData = false
            if generation == startTicket {
                busy = false
            }
        }

        do {
            while true {
                let ids = try await native.deletableOwnedVaultIDs(identity: identity)
                guard generation == startTicket else { return false }
                if ids.isEmpty { break }
                for vaultId in ids {
                    try await native.deleteVault(vaultId: vaultId, identity: identity)
                    guard generation == startTicket else { return false }
                }
            }
        } catch {
            if generation == startTicket {
                vaultDeletionError = error.localizedDescription
            }
            return false
        }

        VaultClipboardHelper.clearPendingSecretIfUnchanged()
        generation += 1
        let cleanupTicket = generation
        session = nil
        principal = nil
        vaults = []
        selectedVault = nil
        offlineAutoFillVault = nil
        vaultListError = nil
        clearEditorDrafts()
        lock()
        autoFillStatus = .notSynced
        var localCleanupFailed = false
        do {
            try sessionStore?.clear()
        } catch {
            localCleanupFailed = true
        }
        await native.forgetKeys()
        if let cleanup = cache?.invalidate() {
            do {
                try await cleanup.value
            } catch {
                localCleanupFailed = true
            }
        }
        guard generation == cleanupTicket else { return false }
        busy = false
        hasOfflineSnapshot = cache?.hasOfflineSnapshot() ?? false
        if !hasOfflineSnapshot {
            lastSyncedAt = nil
        }
        if localCleanupFailed {
            hasPendingLocalCleanup = true
            let message = "Your owned Vaults were deleted, but some on-device AutoFill data could not be removed. Retry cleanup or delete the app to remove any remaining local data."
            vaultDeletionError = message
            status = message
            autoFillStatus = .error(message)
            onCleanupFailure(message)
            return false
        }
        hasPendingLocalCleanup = false
        status = "Vault data deleted on this device."
        return true
    }

    func retryLocalCleanup() async {
        guard !busy, !isDeletingVaultData else { return }
        VaultClipboardHelper.clearPendingSecretIfUnchanged()
        generation += 1
        let ticket = generation
        busy = true
        vaultDeletionError = nil
        var failed = false
        do {
            try sessionStore?.clear()
        } catch {
            failed = true
        }
        await native?.forgetKeys()
        if let cleanup = cache?.invalidate() {
            do {
                try await cleanup.value
            } catch {
                failed = true
            }
        }
        guard generation == ticket else { return }
        busy = false
        hasOfflineSnapshot = cache?.hasOfflineSnapshot() ?? false
        if !hasOfflineSnapshot {
            lastSyncedAt = nil
        }
        hasPendingLocalCleanup = failed
        if failed {
            let message = "Offline Vault cleanup is still incomplete. Try again or delete the app."
            vaultDeletionError = message
            status = message
            autoFillStatus = .error(message)
        } else {
            autoFillStatus = .notSynced
            status = "Offline Vault data removed from this device."
        }
    }

    // MARK: - Preview Fixture

    enum PreviewScenario: String {
        case unlocked
        case locked
        case welcome
    }

    static func preview(_ scenario: PreviewScenario = .unlocked, includesSecondVault: Bool = false) -> VaultWorkspaceModel {
        if scenario == .welcome {
            return VaultWorkspaceModel(
                previewSnapshot: nil,
                previewRootKey: nil,
                previewHeader: nil,
                previewUnlocked: false,
                previewCanConnect: true
            )
        }
        let vaultID = Data(repeating: 1, count: 16)
        let nonce = Data(repeating: 2, count: 32)
        let publicKey = Data(repeating: 3, count: 96)
        let rootKey = SymmetricKey(data: Data(repeating: 9, count: 32))
        let canister = "rrkah-fqaaa-aaaaa-aaaaq-cai"
        let owner = "rrkah-fqaaa-aaaaa-aaaaq-cai"
        let context = try! VaultContext(
            canister: canister,
            owner: owner,
            vault: vaultID,
            nonce: nonce,
            keyName: "test_key_1"
        )
        let header = VaultNativeHeader(
            id: vaultID,
            name: "Personal Vault",
            nonce: nonce,
            keyName: "test_key_1",
            publicKey: publicKey,
            sequence: 1
        )

        let githubRecord = VaultCredentialRecord(
            label: "GitHub",
            username: "alice@kinic.xyz",
            password: "S3cur3!Vault-Password-99",
            url: "https://github.com/login",
            urls: ["https://github.com/login", "https://gist.github.com"],
            totp: "JBSWY3DPEHPK3PXP",
            notes: "Hardware key + TOTP backup enabled.",
            customFields: [VaultCustomField(label: "Recovery PIN", value: "482910", hidden: true)],
            favorite: true,
            tags: ["work", "dev"]
        )
        let linearRecord = VaultCredentialRecord(
            label: "Linear",
            username: "alice@kinic.xyz",
            password: "Maple-Beacon-Quartz42-Harbor",
            url: "https://linear.app/login",
            urls: ["https://linear.app/login"],
            totp: "",
            notes: "",
            favorite: false,
            tags: ["work"]
        )

        func makeRecord(byte: UInt8, meta: VaultMetadata, plain: Data) -> VaultAutoFillRecordSnapshot {
            let obj = Data(repeating: byte, count: 16)
            let enc = try! VaultDocumentV3.encrypt(
                rootKey: rootKey,
                context: context,
                object: obj,
                revision: 1,
                metadata: meta,
                plaintext: plain
            )
            return VaultAutoFillRecordSnapshot(
                objectIdBase64URL: Base64URL.encode(obj),
                revision: 1,
                manifestBase64URL: Base64URL.encode(enc.manifest),
                chunksBase64URL: enc.chunks.map(Base64URL.encode),
                hashesBase64URL: enc.hashes.map(Base64URL.encode)
            )
        }

        let records = [
            makeRecord(
                byte: 10,
                meta: VaultCredentialCodec.buildMetadata(title: "GitHub", record: githubRecord),
                plain: try! VaultCredentialCodec.serialize(githubRecord)
            ),
            makeRecord(
                byte: 11,
                meta: VaultCredentialCodec.buildMetadata(title: "Linear", record: linearRecord),
                plain: try! VaultCredentialCodec.serialize(linearRecord)
            ),
            makeRecord(
                byte: 12,
                meta: VaultMetadata(kind: .note, title: "SSH & Recovery Checklist", favorite: true, tags: ["ops"]),
                plain: Data("1. Keep two Internet Identity passkeys registered.\n2. Export a backup quarterly.".utf8)
            ),
            makeRecord(
                byte: 13,
                meta: VaultMetadata(kind: .note, title: "Production API .env", mime: "text/x-dotenv", favorite: true, tags: ["env", "prod"]),
                plain: Data("APP_ENV=production\nAPI_ENDPOINT=https://api.example.com/v1/vault/sync\nSERVICE_TOKEN=demo-token-placeholder-001".utf8)
            ),
        ]

        let snapshot = VaultAutoFillSnapshot(context: context, records: records)
        let model = VaultWorkspaceModel(
            previewSnapshot: snapshot,
            previewRootKey: rootKey,
            previewHeader: header,
            previewUnlocked: scenario == .unlocked
        )
        if includesSecondVault {
            model.vaults.append(VaultNativeHeader(
                id: Data(repeating: 4, count: 16), name: "Work Vault", nonce: nonce,
                keyName: "test_key_1", publicKey: publicKey, sequence: 1
            ))
        }
        return model
    }
}

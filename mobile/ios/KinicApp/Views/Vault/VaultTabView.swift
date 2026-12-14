// Where: mobile/ios/KinicApp/Views/Vault/VaultTabView.swift
// What: Main Kinic Vault password manager tab with search, categories, detail, editor, generator, and AutoFill status.
// Why: Gives users a daily-driver 1Password alternative inside Kinic with strict Wiki/Vault origin isolation.

import KinicVaultCore
import KinicVaultNative
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

struct VaultTabView: View {
    @Bindable var model: VaultWorkspaceModel
    @Environment(\.scenePhase) private var scenePhase

    @State private var itemPath: [String] = []
    @State private var isShowingRenameVault = false
    @State private var renameDraft = ""
    @State private var renameError: String?
    @State private var toastMessage: String?
    @State private var toastTask: Task<Void, Never>?
    @State private var itemPendingDelete: VaultItemSummary?
    @State private var showsSignOutConfirmation = false
    @State private var isChoosingVault = false
    @State private var chosenVault: Data?
    @State private var isShowingStandaloneGenerator = false

    var body: some View {
        NavigationStack(path: $itemPath) {
            Group {
                if model.isUnlocked {
                    unlockedListView
                } else if model.hasOfflineSnapshotForSelectedVault {
                    lockedOfflineView
                } else if model.vaultListError != nil {
                    unavailableVaultListView
                } else if model.isSignedIn && model.vaults.isEmpty && model.busy {
                    ProgressView("Loading Vaults…")
                } else if model.isSignedIn && model.vaults.isEmpty {
                    createFirstVaultView
                } else if model.isSignedIn {
                    signedInNeedsSyncView
                } else if model.canConnect {
                    signedOutWelcomeView
                } else {
                    unconfiguredView
                }
            }
            .navigationTitle(showsVaultTitle ? "" : "Vault")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbarContent }
            .navigationDestination(for: String.self) { objectId in
                VaultItemDetailView(model: model, objectId: objectId, showToast: showToast)
            }
            .overlay(alignment: .bottom) {
                if let toastMessage {
                    Text(toastMessage)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(Color.black.opacity(0.84), in: Capsule())
                        .padding(.bottom, 16)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                        .accessibilityAddTraits(.isStaticText)
                }
            }
            .animation(.easeInOut(duration: 0.2), value: toastMessage)
        }
        .task {
            await model.prepareOnAppear()
        }
        .sheet(isPresented: $isChoosingVault, onDismiss: applyChosenVault) {
            vaultSelectionSheet
        }
        .sheet(isPresented: $isShowingStandaloneGenerator) {
            VaultPasswordGeneratorSheet(onUse: nil)
        }
        .sheet(item: editorSheet) { presentation in
            VaultItemEditorView(model: model, presentation: presentation, showToast: showToast)
                .id(presentation.id)
        }
        .onChange(of: model.isUnlocked) { _, unlocked in
            if !unlocked {
                itemPath.removeAll()
                itemPendingDelete = nil
            }
        }
        .onChange(of: model.principal) {
            chosenVault = nil
            isChoosingVault = false
        }
        .alert("Rename Vault", isPresented: $isShowingRenameVault) {
            TextField("Vault name", text: $renameDraft)
            Button("Cancel", role: .cancel) { renameError = nil }
            Button("Save") {
                Task {
                    do {
                        try await model.renameSelectedVault(to: renameDraft)
                        renameError = nil
                        showToast("Vault renamed")
                    } catch {
                        renameError = error.localizedDescription
                        showToast(error.localizedDescription)
                    }
                }
            }
        } message: {
            Text(renameError ?? "Enter a display name for this Vault (1–64 characters).")
        }
        .alert("Delete Item?", isPresented: Binding(
            get: { itemPendingDelete != nil },
            set: { if !$0 { itemPendingDelete = nil } }
        )) {
            Button("Cancel", role: .cancel) { itemPendingDelete = nil }
            Button("Delete", role: .destructive) {
                if let target = itemPendingDelete {
                    itemPendingDelete = nil
                    Task {
                        do {
                            try await model.deleteItem(target)
                            showToast("Deleted \"\(target.title)\"")
                        } catch {
                            showToast(error.localizedDescription)
                        }
                    }
                }
            }
        } message: {
            Text("This removes \"\(itemPendingDelete?.title ?? "this item")\" from your Vault and AutoFill cache.")
        }
        .alert("Sign out of Vault?", isPresented: $showsSignOutConfirmation) {
            Button("Cancel", role: .cancel) {}
            Button("Sign Out", role: .destructive) {
                model.signOut()
            }
        } message: {
            Text("This signs out of Kinic Vault and removes offline AutoFill data from this device. Your Kinic Wiki session stays signed in.")
        }
    }

    private var editorSheet: Binding<VaultEditorPresentation?> {
        let presented = model.editorPresentation
        return Binding {
            model.editorPresentation
        } set: { next in
            if next == nil, let presented {
                model.discardEditorDraft(presented)
            }
        }
    }

    private var showsVaultTitle: Bool {
        (model.isSignedIn && !model.vaults.isEmpty) || (model.isUnlocked && model.selectedVaultHeader != nil)
    }

    private var vaultTitle: String {
        model.selectedVaultHeader?.name ?? "Select a Vault"
    }

    private var vaultSelectionSheet: some View {
        NavigationStack {
            List(model.vaults) { vault in
                Button {
                    chosenVault = vault.id
                    isChoosingVault = false
                } label: {
                    HStack {
                        Text(vault.name)
                        Spacer()
                        if vault.id == model.selectedVault {
                            Image(systemName: "checkmark")
                        }
                    }
                    .contentShape(Rectangle())
                }
                .foregroundStyle(.primary)
                .accessibilityAddTraits(vault.id == model.selectedVault ? .isSelected : [])
            }
            .navigationTitle("Vaults")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { isChoosingVault = false }
                }
            }
        }
        .overlay {
            if scenePhase != .active {
                ZStack {
                    Color(.systemBackground).ignoresSafeArea()
                    VStack(spacing: 12) {
                        Image(systemName: "lock.shield.fill")
                            .font(.system(size: 40))
                            .foregroundStyle(KinicDesign.hotPink)
                        Text("Kinic Vault")
                            .font(.headline)
                    }
                }
                .accessibilityHidden(true)
            }
        }
    }

    private func applyChosenVault() {
        guard let target = chosenVault else { return }
        chosenVault = nil
        Task { await model.openVault(target) }
    }

    // MARK: - Toolbar

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            HStack(spacing: 8) {
                if showsVaultTitle {
                    if model.isSignedIn {
                        let showsModeBadge = model.connectionMode != nil && model.connectionMode != .production
                        let targetWidth: CGFloat = showsModeBadge ? 150 : 210
                        Button {
                            isChoosingVault = true
                        } label: {
                            HStack(spacing: 8) {
                                Text(vaultTitle)
                                    .lineLimit(1)
                                    .truncationMode(.tail)
                                Image(systemName: "chevron.down")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .fixedSize()
                            }
                            .font(.title3.weight(.semibold))
                            .frame(width: targetWidth, height: 44, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(model.busy || model.isSaving)
                        .accessibilityLabel("Choose Vault")
                        .accessibilityValue(vaultTitle)
                        .accessibilityIdentifier("vault.choose")
                    } else {
                        Text(vaultTitle)
                            .font(.title3.weight(.semibold))
                            .lineLimit(1)
                            .truncationMode(.tail)
                            .frame(width: 210, alignment: .leading)
                    }
                }
                if let mode = model.connectionMode, mode != .production {
                    Text(mode.displayName.uppercased())
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(mode == .local ? .orange : KinicDesign.vaultIndigo)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(
                            (mode == .local ? Color.orange : KinicDesign.vaultIndigo).opacity(0.14),
                            in: Capsule()
                        )
                }
            }
        }
        .databaseTitleAppearance()

        ToolbarItemGroup(placement: .topBarTrailing) {
            if model.isUnlocked && model.canWrite {
                Menu {
                    Button("New Login", systemImage: "key.fill") {
                        model.beginCreatingItem(.credential)
                    }
                    Button("New Secure Note", systemImage: "doc.text.fill") {
                        model.beginCreatingItem(.note)
                    }
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel("Add Vault item")
            }

            if model.isUnlocked || model.isSignedIn || model.hasOfflineSnapshot {
                Menu {
                    if model.vaultListError != nil {
                        Button("Reload Vaults", systemImage: "arrow.clockwise") {
                            Task { await model.retryVaultList() }
                        }
                        .disabled(model.busy)
                    }
                    if model.isSignedIn && model.selectedVaultHeader != nil {
                        Button("Refresh", systemImage: "arrow.clockwise") {
                            Task { await model.synchronize() }
                        }
                        .disabled(model.busy)

                        if model.isUnlocked {
                            Button("Rename Vault", systemImage: "pencil") {
                                renameDraft = model.selectedVaultHeader?.name ?? ""
                                renameError = nil
                                isShowingRenameVault = true
                            }
                        }
                    }
                    if model.isUnlocked {
                        Button("Lock Vault", systemImage: "lock.fill") {
                            model.lock()
                        }
                    }
                    Divider()
                    Button("Sign Out of Vault", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                        showsSignOutConfirmation = true
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel("Vault options")
            }
        }
    }

    // MARK: - Unlocked List Surface

    private var unlockedListView: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    autoFillStatusCard
                    categoryFilterBar
                    if !model.searchQuery.isEmpty || model.selectedCategory != .all {
                        let showsEmptyStateClear = model.filteredItems.isEmpty && !(model.items.isEmpty && model.canWrite)
                        HStack {
                            Text("Filtered · \(model.filteredItems.count) shown")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Spacer()
                            Button("Clear Filters") {
                                model.searchQuery = ""
                                model.selectedCategory = .all
                            }
                            .font(.caption.weight(.semibold))
                            .buttonStyle(.borderless)
                            .fixedSize(horizontal: true, vertical: false)
                            .tint(KinicDesign.hotPink)
                            .opacity(showsEmptyStateClear ? 0 : 1)
                            .disabled(showsEmptyStateClear)
                            .accessibilityHidden(showsEmptyStateClear)
                        }
                        .padding(.horizontal, 6)
                    }
                }
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }

            if model.filteredItems.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label(
                            model.items.isEmpty ? "No Saved Items Yet" : "No Matching Items",
                            systemImage: model.items.isEmpty ? "key.fill" : "magnifyingglass"
                        )
                    } description: {
                        Text(
                            model.items.isEmpty
                                ? "Tap + to save your first login or secure note."
                                : "Try a different search query, domain, or category."
                        )
                    } actions: {
                        if model.items.isEmpty && model.canWrite {
                            Button("New Login") {
                                model.beginCreatingItem(.credential)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(KinicDesign.actionPink)
                        } else if !model.searchQuery.isEmpty || model.selectedCategory != .all {
                            Button("Clear Filters") {
                                model.searchQuery = ""
                                model.selectedCategory = .all
                            }
                        }
                    }
                    .listRowBackground(Color.clear)
                }
            } else {
                Section {
                    ForEach(model.filteredItems) { item in
                        NavigationLink(value: item.objectIdBase64URL) {
                            VaultItemRow(item: item)
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            if model.canWrite {
                                Button(role: .destructive) {
                                    itemPendingDelete = item
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                            }
                            if item.kind == .credential {
                                Button {
                                    copyQuickCredential(item, field: .password)
                                } label: {
                                    Label("Password", systemImage: "key.fill")
                                }
                                .tint(KinicDesign.actionPink)
                            }
                        }
                        .swipeActions(edge: .leading, allowsFullSwipe: true) {
                            if !item.username.isEmpty {
                                Button {
                                    VaultClipboardHelper.copy(item.username, kind: .plain)
                                    showToast("Username copied")
                                } label: {
                                    Label("Username", systemImage: "person.fill")
                                }
                                .tint(KinicDesign.vaultIndigo)
                            }
                        }
                        .contextMenu {
                            if item.kind == .credential {
                                if !item.username.isEmpty {
                                    Button("Copy Username", systemImage: "person") {
                                        VaultClipboardHelper.copy(item.username, kind: .plain)
                                        showToast("Username copied")
                                    }
                                }
                                Button("Copy Password", systemImage: "key.fill") {
                                    copyQuickCredential(item, field: .password)
                                }
                            }
                            if model.canWrite {
                                Button(
                                    item.favorite ? "Unfavorite" : "Favorite",
                                    systemImage: item.favorite ? "star.slash" : "star.fill"
                                ) {
                                    Task {
                                        do {
                                            try await model.toggleFavorite(for: item)
                                        } catch {
                                            showToast(error.localizedDescription)
                                        }
                                    }
                                }
                                Divider()
                                Button("Delete", systemImage: "trash", role: .destructive) {
                                    itemPendingDelete = item
                                }
                            }
                        }
                    }
                } header: {
                    Text("\(model.filteredItems.count) \(model.filteredItems.count == 1 ? "Item" : "Items")")
                }
            }
        }
        .listStyle(.insetGrouped)
        .listSectionSpacing(.compact)
        .searchable(
            text: $model.searchQuery,
            placement: .navigationBarDrawer(displayMode: .always),
            prompt: "Search logins, notes, domains"
        )
        .refreshable {
            if model.isSignedIn {
                await model.synchronize()
            } else {
                await model.refreshAutoFillProviderState()
            }
        }
    }

    private var autoFillStatusCard: some View {
        HStack(spacing: 12) {
            Image(systemName: statusIconName)
                .font(.title3)
                .foregroundStyle(statusTintColor)
                .frame(width: 32)

            VStack(alignment: .leading, spacing: 2) {
                Text(statusHeadline)
                    .font(.subheadline.weight(.semibold))
                Text(statusSubheadline)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Spacer(minLength: 8)

            if case .syncing = model.autoFillStatus {
                ProgressView()
            } else if case .error = model.autoFillStatus,
                      model.isSignedIn, let target = model.offlineAutoFillVault {
                Button("Retry AutoFill", systemImage: "arrow.clockwise") {
                    Task { await model.setOfflineAutoFillVault(target) }
                }
                .labelStyle(.iconOnly)
                .buttonStyle(.borderless)
                .frame(minWidth: 44, minHeight: 44)
                .disabled(model.busy || model.isSaving)
                .tint(KinicDesign.hotPink)
            } else if !model.isSignedIn && model.canConnect {
                Button("Sign In") {
                    Task { await model.signIn() }
                }
                .font(.caption.weight(.semibold))
                .buttonStyle(.borderedProminent)
                .tint(KinicDesign.actionPink)
            }
        }
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private var statusIconName: String {
        switch model.autoFillStatus {
        case .ready: "checkmark.shield.fill"
        case .syncing: "arrow.triangle.2.circlepath"
        case .providerDisabled: "exclamationmark.shield.fill"
        case .onlineOnly: "wifi"
        case .error: "exclamationmark.triangle.fill"
        case .notSynced: "lock.shield"
        }
    }

    private var statusTintColor: Color {
        switch model.autoFillStatus {
        case .ready: KinicDesign.successGreen
        case .syncing: KinicDesign.hotPink
        case .providerDisabled, .onlineOnly: .orange
        case .error: KinicDesign.errorRed
        case .notSynced: .secondary
        }
    }

    private var statusHeadline: String {
        switch model.autoFillStatus {
        case .ready(let count, _):
            if count == 0 && model.itemCount(for: .logins) > 0 && model.offlineAutoFillVault == model.selectedVault {
                "AutoFill · 0 logins with URL"
            } else {
                "AutoFill Ready · \(count) \(count == 1 ? "login" : "logins")"
            }
        case .syncing:
            "Refreshing Vault…"
        case .providerDisabled:
            "Enable iOS AutoFill for QuickType"
        case .onlineOnly:
            "Vault Available Online"
        case .error:
            "AutoFill Needs Attention"
        case .notSynced:
            "Offline AutoFill Not Ready"
        }
    }

    private var statusSubheadline: String {
        switch model.autoFillStatus {
        case .ready(let count, let syncedAt):
            if model.offlineAutoFillVault != model.selectedVault,
               let name = model.vaults.first(where: { $0.id == model.offlineAutoFillVault })?.name {
                "Using \(name) · Updated \(syncedAt.formatted(.relative(presentation: .named)))"
            } else if count == 0 && model.itemCount(for: .logins) > 0 && model.offlineAutoFillVault == model.selectedVault {
                "Add a URL to a login for AutoFill · Updated \(syncedAt.formatted(.relative(presentation: .named)))"
            } else {
                "Updated \(syncedAt.formatted(.relative(presentation: .named)))"
            }
        case .syncing:
            "Updating logins for offline AutoFill"
        case .providerDisabled(let count, _):
            "\(count) \(count == 1 ? "login" : "logins") ready · Turn on KinicWiki in iOS Settings → General → AutoFill & Passwords"
        case .onlineOnly:
            "This Vault exceeds the offline AutoFill cache limit."
        case .error(let message):
            message
        case .notSynced:
            "Choose a Vault for offline AutoFill in Settings."
        }
    }

    private var categoryFilterBar: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            HStack(spacing: 6) {
                ForEach(VaultCategoryFilter.allCases) { category in
                    let isSelected = model.selectedCategory == category
                    let count = model.itemCount(for: category)
                    Button {
                        model.selectedCategory = category
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: category.systemImage)
                                .font(.caption2)
                            Text(category.displayName)
                                .font(.caption.weight(.semibold))
                            if count > 0 {
                                Text("\(count)")
                                    .font(.caption2.monospacedDigit())
                                    .opacity(0.8)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .foregroundStyle(isSelected ? .white : .primary)
                        .background(
                            isSelected ? KinicDesign.actionPink : Color(uiColor: .secondarySystemGroupedBackground),
                            in: Capsule()
                        )
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(.trailing, 12)
        }
    }

    // MARK: - Locked / Onboarding / Signed-Out States

    private var unavailableVaultListView: some View {
        ContentUnavailableView {
            Label("Could Not Load Vaults", systemImage: "wifi.exclamationmark")
        } description: {
            Text("Check your connection and try again.")
        } actions: {
            Button("Try Again", systemImage: "arrow.clockwise") {
                Task { await model.retryVaultList() }
            }
            .disabled(model.busy)
        }
    }

    private var lockedOfflineView: some View {
        ScrollView {
            VStack(spacing: 18) {
                ZStack {
                    Circle()
                        .fill(KinicDesign.hotPink.opacity(0.12))
                        .frame(width: 76, height: 76)
                    Image(systemName: "faceid")
                        .font(.system(size: 36, weight: .light))
                        .foregroundStyle(KinicDesign.hotPink)
                }
                .padding(.top, 20)

                VStack(spacing: 6) {
                    Text("Kinic Vault is Locked")
                        .font(.title2.bold())
                    Text("Unlock with Face ID or passcode.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 24)

                Button {
                    Task { await model.unlockWithDeviceAuthentication() }
                } label: {
                    HStack(spacing: 8) {
                        if model.busy {
                            ProgressView().tint(.white)
                        } else {
                            Image(systemName: "lock.open.fill")
                        }
                        Text(model.busy ? "Unlocking…" : "Unlock Vault")
                    }
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .tint(KinicDesign.actionPink)
                .disabled(model.busy)
                .padding(.horizontal, 24)

                if !model.status.isEmpty {
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 28)
                }
            }
        }
    }

    private var createFirstVaultView: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: "lock.shield.fill")
                    .font(.system(size: 52))
                    .foregroundStyle(KinicDesign.hotPink)
                    .padding(.top, 36)

                VStack(spacing: 8) {
                    Text("Create Your First Vault")
                        .font(.title2.bold())
                    Text("Your passwords and secure notes are encrypted end-to-end before leaving your device.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 24)

                Button {
                    Task { await model.createFirstVault() }
                } label: {
                    if model.busy {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                    } else {
                        Label("Create Vault", systemImage: "plus.circle.fill")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 4)
                    }
                }
                .buttonStyle(.borderedProminent)
                .tint(KinicDesign.actionPink)
                .disabled(model.busy)
                .padding(.horizontal, 24)

                if !model.status.isEmpty {
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
            }
        }
    }

    private var signedInNeedsSyncView: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: "arrow.triangle.2.circlepath.circle.fill")
                    .font(.system(size: 52))
                    .foregroundStyle(KinicDesign.hotPink)
                    .padding(.top, 36)

                VStack(spacing: 8) {
                    Text("Unlock Your Vault")
                        .font(.title2.bold())
                    Text("Use Face ID or your passcode to open this Vault.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 24)

                Button {
                    Task { await model.unlockWithDeviceAuthentication() }
                } label: {
                    if model.busy {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                    } else {
                        Label("Unlock Vault", systemImage: "lock.open.fill")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 4)
                    }
                }
                .buttonStyle(.borderedProminent)
                .tint(KinicDesign.actionPink)
                .disabled(model.busy || model.selectedVault == nil)
                .padding(.horizontal, 24)

                if !model.status.isEmpty {
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
            }
        }
    }

    private var signedOutWelcomeView: some View {
        ScrollView {
            VStack(spacing: 18) {
                ZStack {
                    Circle()
                        .fill(KinicDesign.hotPink.opacity(0.12))
                        .frame(width: 76, height: 76)
                    Image(systemName: "lock.shield.fill")
                        .font(.system(size: 36))
                        .foregroundStyle(KinicDesign.hotPink)
                }
                .padding(.top, 20)

                VStack(spacing: 6) {
                    Text("Kinic Vault")
                        .font(.title.bold())
                    Text("Zero-knowledge password manager with iOS AutoFill and offline Face ID unlock.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 24)

                Button {
                    Task { await model.signIn() }
                } label: {
                    if model.busy {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                    } else {
                        HStack(spacing: 8) {
                            Image(systemName: "person.crop.circle")
                            Text("Sign in to Kinic Vault")
                        }
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                    }
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .tint(KinicDesign.actionPink)
                .disabled(model.busy)
                .padding(.horizontal, 24)

                if !model.status.isEmpty {
                    let isDefaultPrompt = model.status == "Sign in to Kinic Vault to sync your passwords and enable iOS AutoFill."
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(isDefaultPrompt ? .secondary : KinicDesign.errorRed)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }

                VStack(alignment: .leading, spacing: 14) {
                    featureRow(icon: "key.fill", title: "End-to-End Encrypted", subtitle: "Your logins are encrypted on-device and protected in your iPhone Keychain.")
                    featureRow(icon: "rectangle.and.pencil.and.ellipsis", title: "System AutoFill & QuickType", subtitle: "Fill saved logins across Safari and every app.")
                    featureRow(icon: "person.badge.shield.checkmark.fill", title: "Isolated Vault Identity", subtitle: "Signs in separately from Kinic Wiki using Vault's dedicated origin.")
                }
                .padding(16)
                .kinicCard()
                .padding(.horizontal, 16)
            }
            .padding(.bottom, 24)
        }
    }

    private var unconfiguredView: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: "lock.shield")
                    .font(.system(size: 50))
                    .foregroundStyle(.secondary)
                    .padding(.top, 36)

                VStack(spacing: 8) {
                    Text("Vault Unavailable")
                        .font(.title3.bold())
                    Text(unconfiguredDescription)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 24)

                Button {
                    isShowingStandaloneGenerator = true
                } label: {
                    Label("Open Password Generator", systemImage: "wand.and.stars")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .tint(KinicDesign.hotPink)
            }
        }
    }

    private var unconfiguredDescription: String {
#if DEBUG
        model.configurationError
            ?? "Configure KINIC_VAULT_CANISTER_ID in Kinic.xcconfig or KINIC_LOCAL_VAULT_CONFIG in Debug builds."
#else
        "Kinic Vault is temporarily unavailable in this build. You can still generate strong passwords below."
#endif
    }

    private func featureRow(icon: String, title: String, subtitle: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.body.weight(.semibold))
                .foregroundStyle(KinicDesign.hotPink)
                .frame(width: 24)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    // MARK: - Quick Actions

    private enum QuickCopyField {
        case password
    }

    private func copyQuickCredential(_ item: VaultItemSummary, field: QuickCopyField) {
        do {
            guard let decrypted = try model.decryptItem(objectId: item.objectIdBase64URL),
                  let cred = decrypted.credential else {
                showToast("Could not decrypt item.")
                return
            }
            switch field {
            case .password:
                guard !cred.password.isEmpty else {
                    showToast("No password saved.")
                    return
                }
                VaultClipboardHelper.copy(cred.password, kind: .password)
                showToast("Password copied · clears in 60s")
            }
        } catch {
            showToast(error.localizedDescription)
        }
    }

    private func showToast(_ message: String) {
        toastTask?.cancel()
        toastMessage = message
        #if canImport(UIKit)
        UIAccessibility.post(notification: .announcement, argument: message)
        #endif
        toastTask = Task {
            try? await Task.sleep(for: .seconds(2.4))
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }
}

private struct VaultItemRow: View {
    let item: VaultItemSummary

    var body: some View {
        HStack(spacing: 12) {
            VaultItemBadge(summary: item, size: 38)

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 5) {
                    Text(item.title.isEmpty ? "Untitled" : item.title)
                        .font(.body.weight(.medium))
                        .lineLimit(1)
                    if item.favorite {
                        Image(systemName: "star.fill")
                            .font(.caption2)
                            .foregroundStyle(KinicDesign.warmYellow)
                    }
                }

                let subtitleParts = [item.username, item.domains.first ?? ""].filter { !$0.isEmpty }
                if !subtitleParts.isEmpty {
                    Text(subtitleParts.joined(separator: " · "))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                } else if item.kind == .note {
                    Text(
                        item.mime == "application/vnd.kinic.passphrase+json"
                            ? "Passphrase"
                            : (item.mime == "text/x-dotenv" ? "Env / Secrets" : "Secure Note")
                    )
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }

            Spacer(minLength: 8)
        }
        .padding(.vertical, 2)
    }
}

#Preview {
    VaultTabView(model: .preview())
}

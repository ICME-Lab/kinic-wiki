// Where: mobile/ios/KinicApp/Views/VaultAutoFillSettingsSection.swift
// What: Settings section for Kinic Vault AutoFill sync, environment visibility, and revocation.
// Why: Cold-launch AutoFill revocation and Vault switching remain accessible directly from Settings.

import KinicVaultNative
import SwiftUI

struct VaultAutoFillSettingsSection: View {
    @Bindable var model: VaultWorkspaceModel
    @State private var showsVaultSignOutConfirmation = false
    @State private var showsVaultDeletionConfirmation = false
    @State private var pendingVaultSelection: Data?
    @State private var didCopyPrincipal = false
    @State private var copyFeedbackCount = 0
    @State private var copyResetTask: Task<Void, Never>?

    private var autoFillTarget: Data? {
        model.offlineAutoFillVault ?? (model.vaults.count == 1 ? model.vaults.first?.id : nil)
    }

    private var sectionTitle: String {
        guard let mode = model.connectionMode else { return "Vault AutoFill" }
        switch mode {
        case .production: return "Kinic Vault AutoFill"
        case .staging: return "Staging Vault AutoFill"
        case .local: return "Local Vault AutoFill"
        }
    }

    var body: some View {
        if model.available {
            Section {
                if model.canConnect && model.principal == nil {
                    Button(
                        model.connectionMode == .local ? "Sign in to local Vault" : "Sign in to Kinic Vault",
                        systemImage: "lock.shield"
                    ) {
                        Task { await model.signIn() }
                    }
                    .disabled(model.busy)
                } else if model.canConnect {
                    if model.vaults.count > 1 {
                        Picker(
                            "Vault for AutoFill",
                            selection: Binding(
                                get: { model.offlineAutoFillVault },
                                set: { newValue in
                                    guard let newValue, newValue != model.offlineAutoFillVault else { return }
                                    if model.hasOfflineSnapshot {
                                        pendingVaultSelection = newValue
                                    } else {
                                        Task { await model.setOfflineAutoFillVault(newValue) }
                                    }
                                }
                            )
                        ) {
                            if model.offlineAutoFillVault == nil {
                                Text("Select a Vault").tag(Optional<Data>.none)
                            }
                            ForEach(model.vaults) { vault in
                                Text(vault.name).tag(Optional(vault.id))
                            }
                        }
                        .disabled(model.busy || model.isSaving)
                    }

                    Button(
                        model.hasOfflineSnapshot ? "Refresh AutoFill" : "Set Up Offline AutoFill",
                        systemImage: "arrow.triangle.2.circlepath"
                    ) {
                        if let autoFillTarget {
                            Task { await model.setOfflineAutoFillVault(autoFillTarget) }
                        }
                    }
                    .disabled(model.busy || model.isSaving || autoFillTarget == nil)
                }

                if model.hasOfflineSnapshot {
                    let activeVaultName = model.vaults.first(where: { $0.id == model.offlineAutoFillVault })?.name
                    HStack {
                        Label("Offline AutoFill Vault", systemImage: "checkmark.shield")
                            .foregroundStyle(.secondary)
                        Spacer()
                        Text(activeVaultName ?? "Synced")
                            .foregroundStyle(.secondary)
                    }
                    .font(.footnote)
                }

                if model.busy {
                    ProgressView("Updating Vault…")
                } else if !model.status.isEmpty {
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                if let principal = model.principal {
                    DisclosureGroup("Vault Details") {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 8) {
                                Text("Vault Principal")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)

                                Button(
                                    didCopyPrincipal ? "Vault Principal copied" : "Copy Vault Principal",
                                    systemImage: didCopyPrincipal ? "checkmark" : "doc.on.doc"
                                ) {
                                    UIPasteboard.general.string = principal
                                    didCopyPrincipal = true
                                    copyFeedbackCount += 1
                                    copyResetTask?.cancel()
                                    copyResetTask = Task {
                                        try? await Task.sleep(for: .seconds(1.5))
                                        if !Task.isCancelled {
                                            didCopyPrincipal = false
                                        }
                                    }
                                }
                                .labelStyle(.iconOnly)
                                .buttonStyle(.borderless)
                                .frame(minWidth: 44, minHeight: 44)
                                .tint(KinicDesign.hotPink)
                                .sensoryFeedback(.success, trigger: copyFeedbackCount)
                            }
                            Text(principal)
                                .font(.caption.monospaced())
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                        }
                    }
                    .font(.footnote)
                    .onChange(of: model.principal) {
                        copyResetTask?.cancel()
                        didCopyPrincipal = false
                    }
                    .onDisappear {
                        copyResetTask?.cancel()
                        didCopyPrincipal = false
                    }
                }

                if model.principal != nil || model.hasOfflineSnapshot {
                    Button("Sign Out of Vault", role: .destructive) {
                        showsVaultSignOutConfirmation = true
                    }
                    .disabled(model.busy || model.isDeletingVaultData)
                }

                if model.hasPendingLocalCleanup {
                    Button("Retry On-Device Vault Cleanup", role: .destructive) {
                        Task { await model.retryLocalCleanup() }
                    }
                    .disabled(model.busy || model.isDeletingVaultData)
                }

                if model.isSignedIn {
                    Button("Delete Vault Data", role: .destructive) {
                        showsVaultDeletionConfirmation = true
                    }
                    .disabled(model.busy || model.isSaving || model.isDeletingVaultData)

                    if model.isDeletingVaultData {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Deleting Vault data…")
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                if let error = model.vaultDeletionError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(.red)
                }
            } header: {
                Text(sectionTitle)
            } footer: {
                Text("Choose which Vault supplies logins to Safari and other apps on this device.")
            }
            .alert("Sign out of Vault?", isPresented: $showsVaultSignOutConfirmation) {
                Button("Cancel", role: .cancel) {}
                Button("Sign Out", role: .destructive) {
                    model.signOut()
                }
            } message: {
                Text("This signs out of Kinic Vault only and removes offline AutoFill data from this device. Your Kinic Wiki session stays signed in.")
            }
            .alert("Delete All Owned Vaults?", isPresented: $showsVaultDeletionConfirmation) {
                Button("Cancel", role: .cancel) {}
                Button("Delete Vault Data", role: .destructive) {
                    Task { _ = await model.deleteAllOwnedVaultsAndSignOut() }
                }
            } message: {
                let targetAccount = model.principal.map { " for Vault account \($0)" } ?? ""
                Text("This deletes every Vault owned by your signed-in Vault account\(targetAccount), including any owned Vaults shared with other members, and removes offline AutoFill data from this device. Your Kinic Wiki databases and Internet Identity are not deleted. This cannot be undone.")
            }
            .alert("Switch AutoFill Vault?", isPresented: Binding(
                get: { pendingVaultSelection != nil },
                set: { if !$0 { pendingVaultSelection = nil } }
            )) {
                Button("Cancel", role: .cancel) { pendingVaultSelection = nil }
                Button("Switch AutoFill Vault") {
                    if let target = pendingVaultSelection {
                        pendingVaultSelection = nil
                        Task { await model.setOfflineAutoFillVault(target) }
                    }
                }
            } message: {
                Text("This replaces the logins available for offline AutoFill on this device.")
            }
        }
    }
}

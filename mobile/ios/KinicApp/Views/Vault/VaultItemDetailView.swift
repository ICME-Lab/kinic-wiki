// Where: mobile/ios/KinicApp/Views/Vault/VaultItemDetailView.swift
// What: Decrypted detail view for Vault logins and secure notes with one-tap copy.
// Why: Plaintext is decrypted strictly on demand and cleared when the view disappears or Vault locks.

import KinicVaultCore
import SwiftUI

struct VaultItemDetailView: View {
    @Bindable var model: VaultWorkspaceModel
    let objectId: String
    let showToast: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var decrypted: VaultDecryptedItem?
    @State private var loadError: String?
    @State private var isPasswordVisible = false
    @State private var isEnvVisible = false
    @State private var confirmsDelete = false
    @State private var isDeleting = false
    @State private var revealedAdditionalLoginIndices: Set<Int> = []

    private var summary: VaultItemSummary? {
        model.items.first(where: { $0.objectIdBase64URL == objectId }) ?? decrypted?.summary
    }

    private var isEnvSecrets: Bool {
        summary?.kind == .note && summary?.mime == "text/x-dotenv"
    }

    private var isPassphrase: Bool {
        summary?.kind == .note && summary?.mime == Self.passphraseMIME
    }

    var body: some View {
        Group {
            if model.isUnlocked, let decrypted {
                detailForm(decrypted)
            } else if let loadError {
                ContentUnavailableView(
                    "Unable to Open Item",
                    systemImage: "exclamationmark.lock",
                    description: Text(loadError)
                )
            } else {
                ProgressView("Decrypting…")
            }
        }
        .navigationTitle(
            isPassphrase
                ? "Passphrase"
                : isEnvSecrets
                    ? "Env / Secrets"
                    : summary?.kind == .note ? "Secure Note" : "Login"
        )
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let decrypted, model.canWrite {
                ToolbarItemGroup(placement: .primaryAction) {
                    Button {
                        Task { await toggleFavorite(decrypted.summary) }
                    } label: {
                        Image(systemName: decrypted.summary.favorite ? "star.fill" : "star")
                            .foregroundStyle(decrypted.summary.favorite ? KinicDesign.warmYellow : .secondary)
                    }
                    .accessibilityLabel(decrypted.summary.favorite ? "Remove from Favorites" : "Add to Favorites")

                    Button("Edit", systemImage: "pencil") {
                        do {
                            try model.beginEditingItem(objectId: objectId)
                        } catch {
                            showToast(error.localizedDescription)
                        }
                    }
                    .labelStyle(.iconOnly)
                }
            }
        }
        .alert("Delete Item?", isPresented: $confirmsDelete) {
            Button("Cancel", role: .cancel) {}
            Button("Delete", role: .destructive) {
                if let current = decrypted?.summary {
                    Task { await deleteItem(current) }
                }
            }
        } message: {
            Text("This removes \"\(summary?.title ?? "this item")\" from your Vault and AutoFill cache.")
        }
        .onAppear { reloadDecrypted() }
        .onChange(of: summary?.revision) { reloadDecrypted() }
        .onDisappear {
            decrypted = nil
            isPasswordVisible = false
            isEnvVisible = false
            revealedAdditionalLoginIndices.removeAll()
        }
        .onChange(of: model.isUnlocked) { _, unlocked in
            if !unlocked {
                decrypted = nil
                isPasswordVisible = false
                isEnvVisible = false
                revealedAdditionalLoginIndices.removeAll()
                dismiss()
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active {
                isPasswordVisible = false
                isEnvVisible = false
                revealedAdditionalLoginIndices.removeAll()
            }
        }
    }

    @ViewBuilder
    private func detailForm(_ item: VaultDecryptedItem) -> some View {
        Form {
            headerSection(item.summary)

            if let credential = item.credential {
                credentialSections(credential)
            } else if let noteText = item.noteText {
                if item.summary.mime == Self.passphraseMIME {
                    passphraseSections(noteText)
                } else {
                    noteSections(noteText, isEnv: item.summary.mime == "text/x-dotenv")
                }
            }

            Section {
                if !model.isSignedIn {
                    Label(
                        "Viewing offline snapshot. Sign in to Vault to edit or delete this item.",
                        systemImage: "wifi.slash"
                    )
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                } else {
                    Button(role: .destructive) {
                        confirmsDelete = true
                    } label: {
                        if isDeleting {
                            HStack(spacing: 8) {
                                ProgressView()
                                Text("Deleting…")
                            }
                        } else {
                            Label("Delete Item", systemImage: "trash")
                                .foregroundStyle(.red)
                        }
                    }
                    .disabled(isDeleting || !model.canWrite)
                }
            } footer: {
                Text("Revision \(item.summary.revision) · End-to-end encrypted")
            }
        }
        .contentMargins(.bottom, 28, for: .scrollContent)
    }

    private func headerSection(_ summary: VaultItemSummary) -> some View {
        Section {
            HStack(spacing: 14) {
                VaultItemBadge(summary: summary, size: 46)
                VStack(alignment: .leading, spacing: 3) {
                    Text(summary.title.isEmpty ? "Untitled" : summary.title)
                        .font(.title3.weight(.semibold))
                    if let domain = summary.domains.first {
                        Text(domain)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    } else {
                        Text(
                            summary.kind == .note
                                ? (summary.mime == Self.passphraseMIME
                                    ? "Passphrase"
                                    : (summary.mime == "text/x-dotenv" ? "Env / Secrets" : "Secure Note"))
                                : "Login"
                        )
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.vertical, 4)
        }
    }

    @ViewBuilder
    private func credentialSections(_ credential: VaultCredentialRecord) -> some View {
        let allLogins: [(url: String, username: String, password: String)] =
            [(url: credential.url, username: credential.username, password: credential.password)]
            + credential.additionalLogins.map { (url: $0.url, username: $0.username, password: $0.password) }

        Section(allLogins.count > 1 ? "Logins" : "Login") {
            ForEach(Array(allLogins.enumerated()), id: \.offset) { index, login in
                let trimmedURL = login.url.trimmingCharacters(in: .whitespacesAndNewlines)
                let isRevealed = index == 0 ? isPasswordVisible : revealedAdditionalLoginIndices.contains(index - 1)

                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Text(trimmedURL.isEmpty ? "No URL" : trimmedURL)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if let openURL = launchableURL(trimmedURL) {
                            Link(destination: openURL) {
                                Image(systemName: "safari")
                                    .frame(width: 32, height: 32)
                            }
                            .buttonStyle(.borderless)
                            .tint(KinicDesign.hotPink)
                            .accessibilityLabel("Open \(trimmedURL)")
                        }
                    }

                    if !login.username.isEmpty {
                        HStack {
                            Text(login.username)
                                .font(.body)
                                .textSelection(.enabled)
                            Spacer()
                            Button {
                                VaultClipboardHelper.copy(login.username, kind: .plain)
                                showToast("Username copied")
                            } label: {
                                Image(systemName: "doc.on.doc")
                                    .frame(width: 36, height: 36)
                            }
                            .buttonStyle(.borderless)
                            .tint(KinicDesign.hotPink)
                            .accessibilityLabel(index == 0 ? "Copy username" : "Copy additional username \(index + 1)")
                        }
                    }

                    if !login.password.isEmpty {
                        HStack {
                            if isRevealed {
                                Text(login.password)
                                    .font(.system(.body, design: .monospaced))
                                    .textSelection(.enabled)
                            } else {
                                Text(String(repeating: "•", count: min(20, max(8, login.password.count))))
                                    .font(.system(.body, design: .monospaced))
                            }
                            Spacer()
                            Button {
                                if index == 0 {
                                    isPasswordVisible.toggle()
                                } else if isRevealed {
                                    revealedAdditionalLoginIndices.remove(index - 1)
                                } else {
                                    revealedAdditionalLoginIndices.insert(index - 1)
                                }
                            } label: {
                                Image(systemName: isRevealed ? "eye.slash" : "eye")
                                    .frame(width: 36, height: 36)
                            }
                            .buttonStyle(.borderless)
                            .tint(KinicDesign.hotPink)
                            .accessibilityLabel(
                                index == 0
                                    ? (isRevealed ? "Hide password" : "Show password")
                                    : (isRevealed ? "Hide additional password \(index + 1)" : "Show additional password \(index + 1)")
                            )

                            Button {
                                VaultClipboardHelper.copy(login.password, kind: .password)
                                showToast("Password copied · clears in 60s")
                            } label: {
                                Image(systemName: "doc.on.doc")
                                    .frame(width: 36, height: 36)
                            }
                            .buttonStyle(.borderless)
                            .tint(KinicDesign.hotPink)
                            .accessibilityLabel(index == 0 ? "Copy password" : "Copy additional password \(index + 1)")
                        }
                    }
                }
                .padding(.vertical, 4)
            }
        }

        let loginURLSet = Set(allLogins.map { $0.url.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })
        let extraURLs = mergedURLs(credential).filter { !loginURLSet.contains($0) }
        if !extraURLs.isEmpty {
            Section("Additional Websites") {
                ForEach(extraURLs, id: \.self) { rawURL in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(rawURL)
                                .font(.subheadline)
                                .lineLimit(2)
                                .truncationMode(.tail)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            if let domain = VaultCredentialCodec.normalizeDomain(rawURL) {
                                Text(domain)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        if let openURL = launchableURL(rawURL) {
                            Link(destination: openURL) {
                                Image(systemName: "safari")
                                    .frame(width: 40, height: 40)
                            }
                            .buttonStyle(.borderless)
                            .tint(KinicDesign.hotPink)
                            .accessibilityLabel("Open \(rawURL)")
                        }
                        Button {
                            VaultClipboardHelper.copy(rawURL, kind: .plain)
                            showToast("URL copied")
                        } label: {
                            Image(systemName: "doc.on.doc")
                                .frame(width: 40, height: 40)
                        }
                        .buttonStyle(.borderless)
                        .tint(KinicDesign.hotPink)
                        .accessibilityLabel("Copy URL")
                    }
                }
            }
        }

        if !credential.notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Section("Notes") {
                Text(credential.notes)
                    .font(.body)
                    .textSelection(.enabled)
            }
        }
    }

    private static let passphraseMIME = "application/vnd.kinic.passphrase+json"

    private struct PassphrasePayload: Decodable {
        let phrase: String
        let notes: String?
    }

    @ViewBuilder
    private func passphraseSections(_ rawText: String) -> some View {
        let decoded = rawText.data(using: .utf8).flatMap {
            try? JSONDecoder().decode(PassphrasePayload.self, from: $0)
        }
        let phrase = decoded?.phrase ?? rawText
        let notes = decoded?.notes ?? ""

        Section {
            if phrase.isEmpty {
                Text("No content")
                    .foregroundStyle(.secondary)
            } else if !isEnvVisible {
                VStack(alignment: .leading, spacing: 6) {
                    Text("••••••••••••")
                        .font(.system(.body, design: .monospaced))
                        .foregroundStyle(.secondary)
                    Text("Passphrase is hidden by default.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            } else {
                Text(phrase)
                    .font(.system(.body, design: .monospaced))
                    .textSelection(.enabled)
            }
        } header: {
            HStack {
                Text("Passphrase")
                Spacer()
                if !phrase.isEmpty {
                    Button(
                        isEnvVisible ? "Hide Passphrase" : "Reveal Passphrase",
                        systemImage: isEnvVisible ? "eye.slash" : "eye"
                    ) {
                        isEnvVisible.toggle()
                    }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)

                    Button("Copy Passphrase", systemImage: "doc.on.doc") {
                        VaultClipboardHelper.copy(phrase, kind: .secretField)
                        showToast("Passphrase copied · clears in 60s")
                    }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)
                }
            }
        }

        if !notes.isEmpty {
            Section("Notes") {
                Text(notes)
                    .font(.body)
                    .textSelection(.enabled)
            }
        }
    }

    @ViewBuilder
    private func noteSections(_ noteText: String, isEnv: Bool) -> some View {
        Section {
            if noteText.isEmpty {
                Text("No content")
                    .foregroundStyle(.secondary)
            } else if isEnv && !isEnvVisible {
                VStack(alignment: .leading, spacing: 6) {
                    Text("••••••••••••")
                        .font(.system(.body, design: .monospaced))
                        .foregroundStyle(.secondary)
                    Text("Secrets are hidden by default.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            } else if isEnv {
                ScrollView(.horizontal, showsIndicators: true) {
                    Text(noteText)
                        .font(.system(.footnote, design: .monospaced))
                        .fixedSize(horizontal: true, vertical: false)
                        .textSelection(.enabled)
                        .padding(.vertical, 2)
                }
            } else {
                Text(noteText)
                    .font(.body)
                    .textSelection(.enabled)
            }
        } header: {
            HStack {
                Text(isEnv ? "Env / Secrets" : "Secure Note")
                Spacer()
                if !noteText.isEmpty && isEnv {
                    Button(
                        isEnvVisible ? "Hide Secrets" : "Reveal Secrets",
                        systemImage: isEnvVisible ? "eye.slash" : "eye"
                    ) {
                        isEnvVisible.toggle()
                    }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)
                }
                if !noteText.isEmpty {
                    Button(isEnv ? "Copy .env" : "Copy Note", systemImage: "doc.on.doc") {
                        VaultClipboardHelper.copy(noteText, kind: .secretField)
                        showToast(isEnv ? ".env copied · clears in 60s" : "Note copied · clears in 60s")
                    }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)
                }
            }
        }
    }

    private func mergedURLs(_ credential: VaultCredentialRecord) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        for candidate in [credential.url] + credential.urls {
            let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, seen.insert(trimmed).inserted else { continue }
            result.append(trimmed)
        }
        return result
    }

    private func launchableURL(_ raw: String) -> URL? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard VaultCredentialCodec.normalizeDomain(trimmed) != nil else { return nil }
        if trimmed.contains("://") {
            return URL(string: trimmed)
        }
        return URL(string: "https://\(trimmed)")
    }

    private func reloadDecrypted() {
        do {
            decrypted = try model.decryptItem(objectId: objectId)
            loadError = decrypted == nil ? "This item is no longer in the Vault." : nil
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func toggleFavorite(_ summary: VaultItemSummary) async {
        do {
            try await model.toggleFavorite(for: summary)
            reloadDecrypted()
        } catch {
            showToast(error.localizedDescription)
        }
    }

    private func deleteItem(_ summary: VaultItemSummary) async {
        isDeleting = true
        defer { isDeleting = false }
        do {
            try await model.deleteItem(summary)
            showToast("Item deleted")
            dismiss()
        } catch {
            showToast(error.localizedDescription)
        }
    }
}

struct VaultItemBadge: View {
    let summary: VaultItemSummary
    var size: CGFloat = 38

    private var monogram: String {
        let source = summary.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if let first = source.first {
            return String(first).uppercased()
        }
        return summary.kind == .note ? "N" : "L"
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(summary.kind == .note ? KinicDesign.vaultIndigo.opacity(0.16) : KinicDesign.hotPink.opacity(0.14))
            if summary.kind == .note {
                let iconName =
                    summary.mime == "application/vnd.kinic.passphrase+json"
                        ? "key.horizontal.fill"
                        : (summary.mime == "text/x-dotenv" ? "terminal.fill" : "doc.text.fill")
                Image(systemName: iconName)
                    .font(.system(size: size * 0.44, weight: .semibold))
                    .foregroundStyle(KinicDesign.vaultIndigo)
            } else {
                Text(monogram)
                    .font(.system(size: size * 0.46, weight: .bold, design: .rounded))
                    .foregroundStyle(KinicDesign.hotPink)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

#Preview {
    let model = VaultWorkspaceModel.preview()
    NavigationStack {
        if let first = model.items.first {
            VaultItemDetailView(model: model, objectId: first.objectIdBase64URL, showToast: { _ in })
        }
    }
}

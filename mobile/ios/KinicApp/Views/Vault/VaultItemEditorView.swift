// Where: mobile/ios/KinicApp/Views/Vault/VaultItemEditorView.swift
// What: Create and edit sheet for Vault credentials and secure notes via SaveInline.
// Why: Users need full 1Password-grade editing on iOS without dropping URLs, TOTP, tags, or custom fields.

import KinicVaultCore
import SwiftUI

struct VaultItemEditorView: View {
    enum Mode {
        case create(VaultDocumentKind)
        case edit(VaultDecryptedItem)

        var kind: VaultDocumentKind {
            switch self {
            case .create(let kind): kind
            case .edit(let item): item.summary.kind
            }
        }

        var existingSummary: VaultItemSummary? {
            if case .edit(let item) = self { return item.summary }
            return nil
        }

        var navigationTitle: String {
            switch self {
            case .create(.credential): "New Login"
            case .create(.note): "New Secure Note"
            case .create(.attachment): "New Item"
            case .edit(let item): item.summary.kind == .note ? "Edit Note" : "Edit Login"
            }
        }
    }

    @Bindable var model: VaultWorkspaceModel
    let mode: Mode
    let onSaved: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    @State private var title: String
    @State private var username: String
    @State private var password: String
    @State private var primaryURL: String
    @State private var extraURLs: [String]
    @State private var notes: String
    @State private var favorite: Bool

    @State private var isPasswordVisible = false
    @State private var isShowingGenerator = false
    @State private var isSaving = false
    @State private var saveError: String?
    @State private var confirmsDiscard = false

    private let initialFingerprint: String
    private let preservedTags: [String]
    private let preservedCustomFields: [VaultCustomField]

    init(
        model: VaultWorkspaceModel,
        mode: Mode,
        onSaved: @escaping (String) -> Void
    ) {
        self.model = model
        self.mode = mode
        self.onSaved = onSaved

        let initTitle: String
        let initUsername: String
        let initPassword: String
        let initPrimaryURL: String
        let initExtraURLs: [String]
        let initNotes: String
        let initFavorite: Bool
        let initTags: [String]
        let initCustomFields: [VaultCustomField]

        switch mode {
        case .create:
            initTitle = ""
            initUsername = ""
            initPassword = ""
            initPrimaryURL = ""
            initExtraURLs = []
            initNotes = ""
            initFavorite = false
            initTags = []
            initCustomFields = []
        case .edit(let item):
            initTitle = item.summary.title
            initFavorite = item.summary.favorite
            initTags = item.summary.tags
            if let cred = item.credential {
                initUsername = cred.username
                initPassword = cred.password
                let primary = cred.url.trimmingCharacters(in: .whitespacesAndNewlines)
                initPrimaryURL = primary
                initExtraURLs = cred.urls.filter {
                    let t = $0.trimmingCharacters(in: .whitespacesAndNewlines)
                    return !t.isEmpty && t != primary
                }
                initNotes = cred.notes
                initCustomFields = cred.customFields
            } else {
                initUsername = ""
                initPassword = ""
                initPrimaryURL = ""
                initExtraURLs = []
                initNotes = item.noteText ?? ""
                initCustomFields = []
            }
        }

        _title = State(initialValue: initTitle)
        _username = State(initialValue: initUsername)
        _password = State(initialValue: initPassword)
        _primaryURL = State(initialValue: initPrimaryURL)
        _extraURLs = State(initialValue: initExtraURLs)
        _notes = State(initialValue: initNotes)
        _favorite = State(initialValue: initFavorite)
        self.preservedTags = initTags
        self.preservedCustomFields = initCustomFields

        self.initialFingerprint = Self.fingerprint(
            title: initTitle,
            username: initUsername,
            password: initPassword,
            primaryURL: initPrimaryURL,
            extraURLs: initExtraURLs,
            notes: initNotes,
            favorite: initFavorite
        )
    }

    private static func fingerprint(
        title: String,
        username: String,
        password: String,
        primaryURL: String,
        extraURLs: [String],
        notes: String,
        favorite: Bool
    ) -> String {
        return [title, username, password, primaryURL, extraURLs.joined(separator: ","), notes, "\(favorite)"].joined(separator: "\u{1F}")
    }

    private var hasUnsavedChanges: Bool {
        Self.fingerprint(
            title: title,
            username: username,
            password: password,
            primaryURL: primaryURL,
            extraURLs: extraURLs,
            notes: notes,
            favorite: favorite
        ) != initialFingerprint
    }

    private var extractedDomains: [String] {
        VaultCredentialCodec.extractDomains([primaryURL] + extraURLs)
    }

    static func canSubmit(isUnlocked: Bool, isSaving: Bool, title: String) -> Bool {
        isUnlocked && !isSaving
            && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    static func validationHint(title: String) -> String? {
        if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Enter a title to enable Save."
        }
        return nil
    }

    static func makeCredentialRecord(
        mode: Mode,
        title: String,
        username: String,
        password: String,
        primaryURL: String,
        extraURLs: [String],
        notes: String,
        customFields: [VaultCustomField],
        favorite: Bool,
        tags: [String]
    ) -> VaultCredentialRecord {
        let cleanedExtraURLs = extraURLs
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let trimmedPrimary = primaryURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let additionalLogins: [VaultAdditionalLogin]
        let preservedTotp: String
        if case .edit(let item) = mode {
            additionalLogins = item.credential?.additionalLogins ?? []
            preservedTotp = item.credential?.totp ?? ""
        } else {
            additionalLogins = []
            preservedTotp = ""
        }
        return VaultCredentialRecord(
            label: title.trimmingCharacters(in: .whitespacesAndNewlines),
            username: username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            url: trimmedPrimary,
            urls: ([trimmedPrimary] + cleanedExtraURLs).filter { !$0.isEmpty },
            additionalLogins: additionalLogins,
            totp: preservedTotp,
            notes: notes,
            customFields: customFields,
            favorite: favorite,
            tags: tags
        )
    }

    private var canSubmit: Bool {
        Self.canSubmit(isUnlocked: model.isUnlocked, isSaving: isSaving, title: title)
    }

    private var validationHint: String? {
        Self.validationHint(title: title)
    }

    var body: some View {
        NavigationStack {
            Form {
                if let saveError {
                    Section {
                        Label(saveError, systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(KinicDesign.errorRed)
                            .font(.footnote)
                    }
                } else if let validationHint, hasUnsavedChanges {
                    Section {
                        Label(validationHint, systemImage: "info.circle")
                            .foregroundStyle(.secondary)
                            .font(.footnote)
                    }
                }

                Section {
                    TextField(mode.kind == .note ? "Note title" : "Title (e.g. GitHub)", text: $title)
                        .textInputAutocapitalization(.words)
                    Toggle(isOn: $favorite) {
                        HStack(spacing: 10) {
                            Image(systemName: favorite ? "star.fill" : "star")
                                .foregroundStyle(favorite ? KinicDesign.warmYellow : .secondary)
                            Text("Favorite")
                        }
                    }
                    .tint(KinicDesign.warmYellow)
                }

                if mode.kind == .credential {
                    credentialFormSections
                } else {
                    noteFormSection
                }
            }
            .navigationTitle(mode.navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if hasUnsavedChanges {
                            confirmsDiscard = true
                        } else {
                            dismiss()
                        }
                    }
                    .disabled(isSaving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if isSaving {
                        ProgressView()
                    } else {
                        Button("Save") {
                            Task { await save() }
                        }
                        .fontWeight(.semibold)
                        .disabled(!canSubmit)
                    }
                }
            }
            .onChange(of: model.isUnlocked) { _, unlocked in
                if !unlocked { dismiss() }
            }
            .interactiveDismissDisabled(hasUnsavedChanges || isSaving)
            .alert("Discard Changes?", isPresented: $confirmsDiscard) {
                Button("Keep Editing", role: .cancel) {}
                Button("Discard", role: .destructive) { dismiss() }
            }
            .sheet(isPresented: $isShowingGenerator) {
                VaultPasswordGeneratorSheet { generated in
                    password = generated
                }
            }
        }
        .overlay {
            if scenePhase != .active {
                ZStack {
                    KinicDesign.appBackground
                        .ignoresSafeArea()
                    VStack(spacing: 12) {
                        Image(systemName: "lock.shield.fill")
                            .font(.system(size: 48))
                            .foregroundStyle(KinicDesign.hotPink)
                        Text("Kinic Vault")
                            .font(.title3.weight(.semibold))
                    }
                }
                .accessibilityHidden(true)
            }
        }
    }

    @ViewBuilder
    private var credentialFormSections: some View {
        Section("Login") {
            TextField("Username or email", text: $username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .textContentType(.username)

            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Group {
                        if isPasswordVisible {
                            TextField("Password", text: $password)
                                .font(.system(.body, design: .monospaced))
                        } else {
                            SecureField("Password", text: $password)
                                .font(.system(.body, design: .monospaced))
                        }
                    }
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    Button {
                        isPasswordVisible.toggle()
                    } label: {
                        Image(systemName: isPasswordVisible ? "eye.slash" : "eye")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(isPasswordVisible ? "Hide password" : "Show password")
                }

                HStack {
                    Spacer()
                    Button {
                        isShowingGenerator = true
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "wand.and.stars")
                            Text("Generate")
                        }
                        .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .controlSize(.small)
                    .tint(KinicDesign.hotPink)
                }
            }
        }

        Section {
            TextField("https://example.com", text: $primaryURL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .textContentType(.URL)

            ForEach(extraURLs.indices, id: \.self) { index in
                HStack {
                    TextField("Additional URL", text: $extraURLs[index])
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                    Button(role: .destructive) {
                        extraURLs.remove(at: index)
                    } label: {
                        Image(systemName: "minus.circle.fill")
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Remove URL")
                }
            }

            Button {
                extraURLs.append("")
            } label: {
                Label("Add Website", systemImage: "plus.circle")
            }
        } header: {
            Text("Websites")
        } footer: {
            if !extractedDomains.isEmpty {
                Text("AutoFill domains: " + extractedDomains.joined(separator: ", "))
            } else {
                Text("Add a website domain so Safari and apps can suggest this login automatically.")
            }
        }

        Section {
            TextEditor(text: $notes)
                .frame(minHeight: 88)
        } header: {
            Text("Notes")
        } footer: {
            Text("Leaving the app locks the Vault and closes unsaved edits to protect your secrets.")
        }
    }

    private var noteFormSection: some View {
        Section("Secure Note") {
            TextEditor(text: $notes)
                .frame(minHeight: 220)
        }
    }

    private func save() async {
        saveError = nil
        isSaving = true
        defer { isSaving = false }

        do {
            let savedID: String
            switch mode.kind {
            case .credential:
                let record = Self.makeCredentialRecord(
                    mode: mode,
                    title: title,
                    username: username,
                    password: password,
                    primaryURL: primaryURL,
                    extraURLs: extraURLs,
                    notes: notes,
                    customFields: preservedCustomFields,
                    favorite: favorite,
                    tags: preservedTags
                )
                savedID = try await model.saveCredential(
                    existing: mode.existingSummary,
                    title: title,
                    record: record
                )
            case .note:
                savedID = try await model.saveNote(
                    existing: mode.existingSummary,
                    title: title,
                    body: notes,
                    favorite: favorite,
                    tags: preservedTags
                )
            case .attachment:
                throw VaultWorkspaceError.invalidInput("Attachments cannot be edited inline.")
            }
            onSaved(savedID)
            dismiss()
        } catch {
            saveError = error.localizedDescription
        }
    }
}

#Preview {
    VaultItemEditorView(
        model: .preview(),
        mode: .create(.credential),
        onSaved: { _ in }
    )
}

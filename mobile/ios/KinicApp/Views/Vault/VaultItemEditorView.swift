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

    struct EditableLogin: Identifiable, Equatable {
        let id: UUID
        var url: String
        var username: String
        var password: String
        var isPasswordVisible: Bool

        init(
            id: UUID = UUID(),
            url: String = "",
            username: String = "",
            password: String = "",
            isPasswordVisible: Bool = false
        ) {
            self.id = id
            self.url = url
            self.username = username
            self.password = password
            self.isPasswordVisible = isPasswordVisible
        }
    }

    @State private var title: String
    @State private var logins: [EditableLogin]
    @State private var extraURLs: [String]
    @State private var notes: String
    @State private var favorite: Bool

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
        let initLogins: [EditableLogin]
        let initExtraURLs: [String]
        let initNotes: String
        let initFavorite: Bool
        let initTags: [String]
        let initCustomFields: [VaultCustomField]

        switch mode {
        case .create:
            initTitle = ""
            initLogins = [EditableLogin()]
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
                let primaryURL = cred.url.trimmingCharacters(in: .whitespacesAndNewlines)
                var loadedLogins = [
                    EditableLogin(url: primaryURL, username: cred.username, password: cred.password)
                ]
                for extra in cred.additionalLogins {
                    loadedLogins.append(
                        EditableLogin(
                            url: extra.url.trimmingCharacters(in: .whitespacesAndNewlines),
                            username: extra.username,
                            password: extra.password
                        )
                    )
                }
                initLogins = loadedLogins
                let loginURLs = Set(loadedLogins.map { $0.url }.filter { !$0.isEmpty })
                initExtraURLs = cred.urls.filter {
                    let t = $0.trimmingCharacters(in: .whitespacesAndNewlines)
                    return !t.isEmpty && !loginURLs.contains(t)
                }
                initNotes = cred.notes
                initCustomFields = cred.customFields
            } else {
                initLogins = [EditableLogin()]
                initExtraURLs = []
                initNotes = item.noteText ?? ""
                initCustomFields = []
            }
        }

        _title = State(initialValue: initTitle)
        _logins = State(initialValue: initLogins)
        _extraURLs = State(initialValue: initExtraURLs)
        _notes = State(initialValue: initNotes)
        _favorite = State(initialValue: initFavorite)
        self.preservedTags = initTags
        self.preservedCustomFields = initCustomFields

        self.initialFingerprint = Self.fingerprint(
            title: initTitle,
            logins: initLogins,
            extraURLs: initExtraURLs,
            notes: initNotes,
            favorite: initFavorite
        )
    }

    private static func fingerprint(
        title: String,
        logins: [EditableLogin],
        extraURLs: [String],
        notes: String,
        favorite: Bool
    ) -> String {
        let loginSig = logins
            .map { [$0.url, $0.username, $0.password].joined(separator: "\u{1E}") }
            .joined(separator: "\u{1D}")
        return [title, loginSig, extraURLs.joined(separator: ","), notes, "\(favorite)"].joined(separator: "\u{1F}")
    }

    private var hasUnsavedChanges: Bool {
        Self.fingerprint(
            title: title,
            logins: logins,
            extraURLs: extraURLs,
            notes: notes,
            favorite: favorite
        ) != initialFingerprint
    }

    private var extractedDomains: [String] {
        VaultCredentialCodec.extractDomains(logins.map(\.url) + extraURLs)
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
        tags: [String],
        additionalLogins: [VaultAdditionalLogin]? = nil
    ) -> VaultCredentialRecord {
        let cleanedExtraURLs = extraURLs
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let trimmedPrimary = primaryURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedAdditionalLogins: [VaultAdditionalLogin]
        let preservedTotp: String
        if case .edit(let item) = mode {
            resolvedAdditionalLogins = additionalLogins ?? (item.credential?.additionalLogins ?? [])
            preservedTotp = item.credential?.totp ?? ""
        } else {
            resolvedAdditionalLogins = additionalLogins ?? []
            preservedTotp = ""
        }
        let allURLs = ([trimmedPrimary] + resolvedAdditionalLogins.map { $0.url.trimmingCharacters(in: .whitespacesAndNewlines) } + cleanedExtraURLs)
            .filter { !$0.isEmpty }
        var seen = Set<String>()
        let uniqueURLs = allURLs.filter { seen.insert($0).inserted }
        return VaultCredentialRecord(
            label: title.trimmingCharacters(in: .whitespacesAndNewlines),
            username: username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            url: trimmedPrimary,
            urls: uniqueURLs,
            additionalLogins: resolvedAdditionalLogins,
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
        ForEach($logins) { $login in
            let canRemove = logins.count > 1
            Section {
                HStack {
                    TextField("https://example.com", text: $login.url)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                    if canRemove {
                        Button(role: .destructive) {
                            logins.removeAll { $0.id == login.id }
                        } label: {
                            Image(systemName: "trash")
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Remove login")
                    }
                }

                TextField("Username or email", text: $login.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textContentType(.username)

                HStack {
                    Group {
                        if login.isPasswordVisible {
                            TextField("Password", text: $login.password)
                                .font(.system(.body, design: .monospaced))
                        } else {
                            SecureField("Password", text: $login.password)
                                .font(.system(.body, design: .monospaced))
                        }
                    }
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    Button {
                        login.isPasswordVisible.toggle()
                    } label: {
                        Image(systemName: login.isPasswordVisible ? "eye.slash" : "eye")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(login.isPasswordVisible ? "Hide password" : "Show password")
                }
            }
        }

        Section {
            Button {
                logins.append(EditableLogin())
            } label: {
                Label("Add Login", systemImage: "plus.circle")
            }
        }

        Section {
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
                Label("Add Additional URL", systemImage: "plus.circle")
            }
        } header: {
            Text("Additional Websites")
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
                let primary = logins.first ?? EditableLogin()
                let additional = logins.dropFirst().map {
                    VaultAdditionalLogin(
                        username: $0.username.trimmingCharacters(in: .whitespacesAndNewlines),
                        password: $0.password,
                        url: $0.url.trimmingCharacters(in: .whitespacesAndNewlines)
                    )
                }.filter { !$0.username.isEmpty || !$0.password.isEmpty || !$0.url.isEmpty }
                let record = Self.makeCredentialRecord(
                    mode: mode,
                    title: title,
                    username: primary.username,
                    password: primary.password,
                    primaryURL: primary.url,
                    extraURLs: extraURLs,
                    notes: notes,
                    customFields: preservedCustomFields,
                    favorite: favorite,
                    tags: preservedTags,
                    additionalLogins: additional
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

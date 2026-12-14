// Where: mobile/ios/KinicApp/Views/Vault/VaultItemEditorView.swift
// What: Create and edit sheet for Vault credentials (multi-login) and secure notes via SaveInline.
// Why: Users can edit logins and notes without dropping URLs, TOTP, tags, or custom fields,
//      and unsaved drafts survive background lock/unlock via encrypted draft restoration.

import KinicVaultCore
import SwiftUI
import UIKit

@MainActor @Observable
final class VaultItemEditorDraft {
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

        var isEnvSecrets: Bool {
            existingSummary?.kind == .note && existingSummary?.mime == "text/x-dotenv"
        }

        var isPassphrase: Bool {
            existingSummary?.kind == .note && existingSummary?.mime == "application/vnd.kinic.passphrase+json"
        }

        var navigationTitle: String {
            switch self {
            case .create(.credential): "New Login"
            case .create(.note): "New Secure Note"
            case .create(.attachment): "New Item"
            case .edit(let item):
                if item.summary.kind == .note {
                    isPassphrase ? "Edit Passphrase" : (isEnvSecrets ? "Edit Env / Secrets" : "Edit Note")
                } else {
                    "Edit Login"
                }
            }
        }
    }

    struct EditableLogin: Identifiable, Equatable, Codable {
        let id: UUID
        var url: String
        var username: String
        var password: String

        init(
            id: UUID = UUID(),
            url: String = "",
            username: String = "",
            password: String = ""
        ) {
            self.id = id
            self.url = url
            self.username = username
            self.password = password
        }
    }

    struct Fields: Equatable, Codable {
        var title = ""
        var logins: [EditableLogin] = [EditableLogin()]
        var extraURLs: [String] = []
        var passphrase = ""
        var notes = ""
        var favorite = false

        var username: String {
            get { logins.first?.username ?? "" }
            set {
                if logins.isEmpty {
                    logins = [EditableLogin(username: newValue)]
                } else {
                    logins[0].username = newValue
                }
            }
        }

        var password: String {
            get { logins.first?.password ?? "" }
            set {
                if logins.isEmpty {
                    logins = [EditableLogin(password: newValue)]
                } else {
                    logins[0].password = newValue
                }
            }
        }

        var primaryURL: String {
            get { logins.first?.url ?? "" }
            set {
                if logins.isEmpty {
                    logins = [EditableLogin(url: newValue)]
                } else {
                    logins[0].url = newValue
                }
            }
        }

        init(
            title: String = "",
            logins: [EditableLogin] = [EditableLogin()],
            extraURLs: [String] = [],
            passphrase: String = "",
            notes: String = "",
            favorite: Bool = false
        ) {
            self.title = title
            self.logins = logins.isEmpty ? [EditableLogin()] : logins
            self.extraURLs = extraURLs
            self.passphrase = passphrase
            self.notes = notes
            self.favorite = favorite
        }

        init(
            title: String,
            username: String,
            password: String,
            primaryURL: String,
            extraURLs: [String] = [],
            notes: String = "",
            favorite: Bool = false
        ) {
            self.title = title
            self.logins = [EditableLogin(url: primaryURL, username: username, password: password)]
            self.extraURLs = extraURLs
            self.notes = notes
            self.favorite = favorite
        }
    }

    let id: UUID
    let mode: Mode
    var fields: Fields

    private let initialFields: Fields

    init(id: UUID = UUID(), mode: Mode, restoredFields: Fields? = nil) {
        self.id = id
        self.mode = mode
        var initial = Fields()
        if case .edit(let item) = mode {
            initial.title = item.summary.title
            initial.favorite = item.summary.favorite
            if let credential = item.credential {
                let primaryURL = credential.url.trimmingCharacters(in: .whitespacesAndNewlines)
                var loadedLogins = [
                    EditableLogin(url: primaryURL, username: credential.username, password: credential.password)
                ]
                for extra in credential.additionalLogins {
                    loadedLogins.append(
                        EditableLogin(
                            url: extra.url.trimmingCharacters(in: .whitespacesAndNewlines),
                            username: extra.username,
                            password: extra.password
                        )
                    )
                }
                initial.logins = loadedLogins
                let loginURLs = Set(loadedLogins.map(\.url).filter { !$0.isEmpty })
                initial.extraURLs = credential.urls.filter {
                    let url = $0.trimmingCharacters(in: .whitespacesAndNewlines)
                    return !url.isEmpty && !loginURLs.contains(url)
                }
                initial.notes = credential.notes
            } else if mode.isPassphrase {
                let raw = item.noteText ?? ""
                if let data = raw.data(using: .utf8),
                   let decoded = try? JSONDecoder().decode(PassphraseRecord.self, from: data)
                {
                    initial.passphrase = decoded.phrase
                    initial.notes = decoded.notes ?? ""
                } else {
                    initial.passphrase = raw
                    initial.notes = ""
                }
            } else {
                initial.notes = item.noteText ?? ""
            }
        }
        self.fields = restoredFields ?? initial
        self.initialFields = initial
    }

    var hasUnsavedChanges: Bool { fields != initialFields }
    var tags: [String] {
        if case .edit(let item) = mode,
           let bodyTags = item.credential?.tags,
           !bodyTags.isEmpty
        {
            return bodyTags
        }
        return mode.existingSummary?.tags ?? []
    }

    private struct PassphraseRecord: Codable {
        let phrase: String
        let notes: String?
    }

    var serializedNoteBody: String {
        guard mode.isPassphrase else { return fields.notes }
        let payload = PassphraseRecord(phrase: fields.passphrase, notes: fields.notes)
        if let data = try? JSONEncoder().encode(payload),
           let encoded = String(data: data, encoding: .utf8)
        {
            return encoded
        }
        return fields.notes
    }

    var credentialRecord: VaultCredentialRecord {
        let originalCredential: VaultCredentialRecord?
        if case .edit(let item) = mode {
            originalCredential = item.credential
        } else {
            originalCredential = nil
        }
        let primary = fields.logins.first ?? EditableLogin()
        let primaryURL = primary.url.trimmingCharacters(in: .whitespacesAndNewlines)
        let additional = fields.logins.dropFirst().map {
            VaultAdditionalLogin(
                username: $0.username.trimmingCharacters(in: .whitespacesAndNewlines),
                password: $0.password,
                url: $0.url.trimmingCharacters(in: .whitespacesAndNewlines)
            )
        }.filter { !$0.username.isEmpty || !$0.password.isEmpty || !$0.url.isEmpty }
        let extraURLs = fields.extraURLs.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        var seen = Set<String>()
        var allURLs: [String] = []
        for candidate in ([primaryURL] + additional.map(\.url) + extraURLs) where !candidate.isEmpty {
            if seen.insert(candidate).inserted {
                allURLs.append(candidate)
            }
        }
        return VaultCredentialRecord(
            label: fields.title.trimmingCharacters(in: .whitespacesAndNewlines),
            username: primary.username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: primary.password,
            url: primaryURL,
            urls: allURLs,
            additionalLogins: additional,
            totp: originalCredential?.totp ?? "",
            notes: fields.notes,
            customFields: originalCredential?.customFields ?? [],
            favorite: fields.favorite,
            tags: tags
        )
    }
}

struct VaultEditorPresentation: Identifiable, Hashable {
    let draftID: UUID
    let unlockRevision: Int

    var id: Self { self }
}

struct VaultItemEditorView: View {
    let model: VaultWorkspaceModel
    let presentation: VaultEditorPresentation
    let showToast: (String) -> Void

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            if let draft = model.editorDraft(for: presentation) {
                VaultItemEditorForm(
                    model: model,
                    presentation: presentation,
                    draft: draft,
                    showToast: showToast
                )
                .accessibilityHidden(scenePhase != .active)
                .allowsHitTesting(scenePhase == .active)
            }
            if scenePhase != .active || model.editorPresentation != presentation {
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

    static func canSubmit(
        isUnlocked: Bool,
        isSaving: Bool,
        title: String,
        isPassphrase: Bool = false,
        passphrase: String = ""
    ) -> Bool {
        isUnlocked && !isSaving
            && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && (!isPassphrase || !passphrase.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    static func validationHint(
        title: String,
        isPassphrase: Bool = false,
        passphrase: String = ""
    ) -> String? {
        if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Enter a title to enable Save."
        }
        if isPassphrase && passphrase.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Enter a passphrase to enable Save."
        }
        return nil
    }
}

private struct VaultItemEditorForm: View {
    let model: VaultWorkspaceModel
    let presentation: VaultEditorPresentation
    @Bindable var draft: VaultItemEditorDraft
    let showToast: (String) -> Void

    @Environment(\.scenePhase) private var scenePhase
    @State private var visiblePasswordLoginIDs: Set<UUID> = []
    @State private var passwordGeneratorLoginID: UUID?
    @State private var pendingGeneratedPassword: (loginID: UUID, password: String)?
    @State private var showsReplacePasswordConfirmation = false
    @State private var isSaving = false
    @State private var saveError: String?
    @State private var confirmsDiscard = false

    private var mode: VaultItemEditorDraft.Mode { draft.mode }

    private var extractedDomains: [String] {
        VaultCredentialCodec.extractDomains(draft.fields.logins.map(\.url) + draft.fields.extraURLs)
    }

    private var canSubmit: Bool {
        scenePhase == .active && model.canWrite && VaultItemEditorView.canSubmit(
            isUnlocked: model.isUnlocked,
            isSaving: isSaving,
            title: draft.fields.title,
            isPassphrase: mode.isPassphrase,
            passphrase: draft.fields.passphrase
        )
    }

    private var validationHint: String? {
        VaultItemEditorView.validationHint(
            title: draft.fields.title,
            isPassphrase: mode.isPassphrase,
            passphrase: draft.fields.passphrase
        )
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
                } else if let validationHint, draft.hasUnsavedChanges {
                    Section {
                        Label(validationHint, systemImage: "info.circle")
                            .foregroundStyle(.secondary)
                            .font(.footnote)
                    }
                }

                Section {
                    TextField(mode.kind == .note ? "Note title" : "Title (e.g. GitHub)", text: $draft.fields.title)
                        .textInputAutocapitalization(.words)
                    Toggle(isOn: $draft.fields.favorite) {
                        HStack(spacing: 10) {
                            Image(systemName: draft.fields.favorite ? "star.fill" : "star")
                                .foregroundStyle(draft.fields.favorite ? KinicDesign.warmYellow : .secondary)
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
            .disabled(isSaving)
            .navigationTitle(mode.navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if draft.hasUnsavedChanges {
                            confirmsDiscard = true
                        } else {
                            model.discardEditorDraft(presentation)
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
            .onChange(of: scenePhase) { _, phase in
                if phase != .active { visiblePasswordLoginIDs.removeAll() }
            }
            .interactiveDismissDisabled(draft.hasUnsavedChanges || isSaving)
            .sheet(
                isPresented: Binding(
                    get: { passwordGeneratorLoginID != nil },
                    set: { if !$0 { passwordGeneratorLoginID = nil } }
                ),
                onDismiss: applyPendingGeneratedPassword
            ) {
                VaultPasswordGeneratorSheet { generated in
                    if let targetID = passwordGeneratorLoginID {
                        pendingGeneratedPassword = (loginID: targetID, password: generated)
                    }
                }
            }
            .alert(
                "Replace Password?",
                isPresented: $showsReplacePasswordConfirmation
            ) {
                Button("Cancel", role: .cancel) { pendingGeneratedPassword = nil }
                Button("Replace", role: .destructive) {
                    if let pending = pendingGeneratedPassword,
                       let idx = draft.fields.logins.firstIndex(where: { $0.id == pending.loginID }) {
                        draft.fields.logins[idx].password = pending.password
                        visiblePasswordLoginIDs.insert(pending.loginID)
                    }
                    pendingGeneratedPassword = nil
                }
            } message: {
                Text("This will replace the current password for this login.")
            }
            .alert("Discard Changes?", isPresented: $confirmsDiscard) {
                Button("Keep Editing", role: .cancel) {}
                Button("Discard", role: .destructive) { model.discardEditorDraft(presentation) }
            }
        }
    }

    @ViewBuilder
    private var credentialFormSections: some View {
        let loginCount = draft.fields.logins.count
        ForEach($draft.fields.logins) { $login in
            let canRemove = loginCount > 1
            let isVisible = visiblePasswordLoginIDs.contains(login.id)
            Section {
                HStack {
                    TextField("https://example.com", text: $login.url)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                    if canRemove {
                        Button(role: .destructive) {
                            visiblePasswordLoginIDs.remove(login.id)
                            draft.fields.logins.removeAll { $0.id == login.id }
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
                        if isVisible {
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
                        passwordGeneratorLoginID = login.id
                    } label: {
                        Image(systemName: "wand.and.stars")
                            .foregroundStyle(KinicDesign.hotPink)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Generate password")

                    Button {
                        if isVisible {
                            visiblePasswordLoginIDs.remove(login.id)
                        } else {
                            visiblePasswordLoginIDs.insert(login.id)
                        }
                    } label: {
                        Image(systemName: isVisible ? "eye.slash" : "eye")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(isVisible ? "Hide password" : "Show password")
                }
            } header: {
                if loginCount > 1,
                   let index = draft.fields.logins.firstIndex(where: { $0.id == login.id }) {
                    Text("Login \(index + 1)")
                }
            }
        }

        Section {
            Button {
                draft.fields.logins.append(VaultItemEditorDraft.EditableLogin())
            } label: {
                Label("Add Login", systemImage: "plus.circle")
            }
        }

        Section {
            ForEach(Array(draft.fields.extraURLs.enumerated()), id: \.offset) { index, _ in
                HStack {
                    TextField(
                        "Additional URL",
                        text: Binding(
                            get: { index < draft.fields.extraURLs.count ? draft.fields.extraURLs[index] : "" },
                            set: { newValue in
                                guard index < draft.fields.extraURLs.count else { return }
                                draft.fields.extraURLs[index] = newValue
                            }
                        )
                    )
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .textContentType(.URL)
                    Button(role: .destructive) {
                        guard index < draft.fields.extraURLs.count else { return }
                        draft.fields.extraURLs.remove(at: index)
                    } label: {
                        Image(systemName: "minus.circle.fill")
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Remove URL")
                }
            }

            Button {
                draft.fields.extraURLs.append("")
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
            TextEditor(text: $draft.fields.notes)
                .frame(minHeight: 88)
        } header: {
            Text("Notes")
        } footer: {
            Text("Vault locks automatically when you return after 5 minutes in the background. Unlock it to continue editing.")
        }
    }

    @ViewBuilder
    private var noteFormSection: some View {
        if mode.isPassphrase {
            Section {
                EnvSecretTextView(text: $draft.fields.passphrase)
                    .frame(minHeight: 110)
            } header: {
                Text("Passphrase")
            } footer: {
                Text("Autocorrect and smart punctuation are disabled to preserve exact seed words.")
            }

            Section("Notes") {
                TextEditor(text: $draft.fields.notes)
                    .frame(minHeight: 88)
            }
        } else if mode.isEnvSecrets {
            Section {
                EnvSecretTextView(text: $draft.fields.notes)
                    .frame(minHeight: 220)
            } header: {
                Text("Env / Secrets")
            } footer: {
                Text("Autocorrect and smart punctuation are disabled to preserve exact .env syntax.")
            }
        } else {
            Section("Secure Note") {
                TextEditor(text: $draft.fields.notes)
                    .frame(minHeight: 220)
            }
        }
    }

    private func applyPendingGeneratedPassword() {
        guard let pending = pendingGeneratedPassword else { return }
        guard let idx = draft.fields.logins.firstIndex(where: { $0.id == pending.loginID }) else {
            pendingGeneratedPassword = nil
            return
        }
        if draft.fields.logins[idx].password.isEmpty {
            draft.fields.logins[idx].password = pending.password
            visiblePasswordLoginIDs.insert(pending.loginID)
            pendingGeneratedPassword = nil
        } else {
            showsReplacePasswordConfirmation = true
        }
    }

    private func save() async {
        guard canSubmit else { return }
        saveError = nil
        isSaving = true
        defer { isSaving = false }

        let message = switch mode {
        case .create(.note): "Note saved to Vault"
        case .create(.credential): "Login saved to Vault"
        default: "Saved to Vault"
        }
        do {
            try await model.saveEditorDraft(presentation)
            showToast(message)
        } catch {
            saveError = error.localizedDescription
        }
    }
}

private struct EnvSecretTextView: UIViewRepresentable {
    @Binding var text: String

    func makeCoordinator() -> Coordinator {
        Coordinator(text: $text)
    }

    func makeUIView(context: Context) -> UITextView {
        let textView = UITextView()
        textView.delegate = context.coordinator
        textView.backgroundColor = .clear
        textView.font = UIFont.monospacedSystemFont(
            ofSize: UIFont.preferredFont(forTextStyle: .footnote).pointSize,
            weight: .regular
        )
        textView.autocorrectionType = .no
        textView.autocapitalizationType = .none
        textView.spellCheckingType = .no
        textView.smartQuotesType = .no
        textView.smartDashesType = .no
        textView.smartInsertDeleteType = .no
        textView.inlinePredictionType = .no
        textView.textContainerInset = UIEdgeInsets(top: 8, left: 0, bottom: 8, right: 0)
        textView.textContainer.lineFragmentPadding = 0
        textView.text = text
        return textView
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        if uiView.text != text {
            uiView.text = text
        }
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        @Binding var text: String

        init(text: Binding<String>) {
            _text = text
        }

        func textViewDidChange(_ textView: UITextView) {
            text = textView.text ?? ""
        }
    }
}

// Where: mobile/ios/KinicApp/Views/Vault/VaultItemEditorView.swift
// What: Create and edit sheet for Vault credentials and secure notes via SaveInline.
// Why: Users can edit logins and notes without dropping URLs, TOTP, tags, or custom fields.

import KinicVaultCore
import SwiftUI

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

        var navigationTitle: String {
            switch self {
            case .create(.credential): "New Login"
            case .create(.note): "New Secure Note"
            case .create(.attachment): "New Item"
            case .edit(let item): item.summary.kind == .note ? "Edit Note" : "Edit Login"
            }
        }
    }

    struct Fields: Equatable, Codable {
        var title = ""
        var username = ""
        var password = ""
        var primaryURL = ""
        var extraURLs: [String] = []
        var notes = ""
        var favorite = false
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
                initial.username = credential.username
                initial.password = credential.password
                let primary = credential.url.trimmingCharacters(in: .whitespacesAndNewlines)
                initial.primaryURL = primary
                initial.extraURLs = credential.urls.filter {
                    let url = $0.trimmingCharacters(in: .whitespacesAndNewlines)
                    return !url.isEmpty && url != primary
                }
                initial.notes = credential.notes
            } else {
                initial.notes = item.noteText ?? ""
            }
        }
        self.fields = restoredFields ?? initial
        self.initialFields = initial
    }

    var hasUnsavedChanges: Bool { fields != initialFields }
    var tags: [String] { mode.existingSummary?.tags ?? [] }

    var credentialRecord: VaultCredentialRecord {
        let originalCredential: VaultCredentialRecord?
        if case .edit(let item) = mode {
            originalCredential = item.credential
        } else {
            originalCredential = nil
        }
        let primaryURL = fields.primaryURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let extraURLs = fields.extraURLs.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        return VaultCredentialRecord(
            label: fields.title.trimmingCharacters(in: .whitespacesAndNewlines),
            username: fields.username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: fields.password,
            url: primaryURL,
            urls: ([primaryURL] + extraURLs).filter { !$0.isEmpty },
            additionalLogins: originalCredential?.additionalLogins ?? [],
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
}

private struct VaultItemEditorForm: View {
    let model: VaultWorkspaceModel
    let presentation: VaultEditorPresentation
    @Bindable var draft: VaultItemEditorDraft
    let showToast: (String) -> Void

    @Environment(\.scenePhase) private var scenePhase
    @State private var isPasswordVisible = false
    @State private var isShowingGenerator = false
    @State private var isSaving = false
    @State private var saveError: String?
    @State private var confirmsDiscard = false

    private var mode: VaultItemEditorDraft.Mode { draft.mode }

    private var extractedDomains: [String] {
        VaultCredentialCodec.extractDomains([draft.fields.primaryURL] + draft.fields.extraURLs)
    }

    private var canSubmit: Bool {
        scenePhase == .active && model.canWrite && VaultItemEditorView.canSubmit(
            isUnlocked: model.isUnlocked, isSaving: isSaving, title: draft.fields.title
        )
    }

    private var validationHint: String? {
        VaultItemEditorView.validationHint(title: draft.fields.title)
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
                if phase != .active { isPasswordVisible = false }
            }
            .interactiveDismissDisabled(draft.hasUnsavedChanges || isSaving)
            .alert("Discard Changes?", isPresented: $confirmsDiscard) {
                Button("Keep Editing", role: .cancel) {}
                Button("Discard", role: .destructive) { model.discardEditorDraft(presentation) }
            }
            .sheet(isPresented: $isShowingGenerator) {
                VaultPasswordGeneratorSheet { generated in
                    if scenePhase == .active, model.editorPresentation == presentation {
                        draft.fields.password = generated
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var credentialFormSections: some View {
        Section("Login") {
            TextField("Username or email", text: $draft.fields.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .textContentType(.username)

            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Group {
                        if isPasswordVisible {
                            TextField("Password", text: $draft.fields.password)
                                .font(.system(.body, design: .monospaced))
                        } else {
                            SecureField("Password", text: $draft.fields.password)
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
            TextField("https://example.com", text: $draft.fields.primaryURL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .textContentType(.URL)

            ForEach(draft.fields.extraURLs.indices, id: \.self) { index in
                HStack {
                    TextField("Additional URL", text: $draft.fields.extraURLs[index])
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                    Button(role: .destructive) {
                        draft.fields.extraURLs.remove(at: index)
                    } label: {
                        Image(systemName: "minus.circle.fill")
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Remove URL")
                }
            }

            Button {
                draft.fields.extraURLs.append("")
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
            TextEditor(text: $draft.fields.notes)
                .frame(minHeight: 88)
        } header: {
            Text("Notes")
        } footer: {
            Text("Leaving the app locks the Vault. Unlock it to continue editing.")
        }
    }

    private var noteFormSection: some View {
        Section("Secure Note") {
            TextEditor(text: $draft.fields.notes)
                .frame(minHeight: 220)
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

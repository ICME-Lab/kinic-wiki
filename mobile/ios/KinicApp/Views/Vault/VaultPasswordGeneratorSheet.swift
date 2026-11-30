// Where: mobile/ios/KinicApp/Views/Vault/VaultPasswordGeneratorSheet.swift
// What: Standalone and inline random password generator sheet.
// Why: Everyday credential creation needs fast, unbiased password generation.

import KinicVaultCore
import SwiftUI

struct VaultPasswordGeneratorSheet: View {
    let onUse: ((String) -> Void)?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var passwordOptions = VaultPasswordOptions()
    @State private var preview = ""
    @State private var copied = false

    private var activeCharacterSetCount: Int {
        [passwordOptions.uppercase, passwordOptions.lowercase, passwordOptions.digits, passwordOptions.symbols]
            .filter { $0 }
            .count
    }

    init(onUse: ((String) -> Void)? = nil) {
        self.onUse = onUse
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 14) {
                        styledPasswordText(preview)
                            .font(.system(.title3, design: .monospaced).weight(.semibold))
                            .textSelection(.enabled)
                            .lineSpacing(4)
                            .frame(maxWidth: .infinity, minHeight: 54, alignment: .leading)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(KinicDesign.cardBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))

                        HStack {
                            Spacer()
                            regenerateButton
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section("Password Options") {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("Length")
                            Spacer()
                            Text("\(passwordOptions.length)")
                                .font(.body.monospacedDigit().weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                        Slider(
                            value: Binding(
                                get: { Double(passwordOptions.length) },
                                set: {
                                    passwordOptions.length = Int($0.rounded())
                                    regenerate()
                                }
                            ),
                            in: 8...64,
                            step: 1
                        )
                        .tint(KinicDesign.hotPink)
                    }

                    Toggle("Uppercase (A–Z)", isOn: Binding(
                        get: { passwordOptions.uppercase },
                        set: { passwordOptions.uppercase = $0; regenerate() }
                    ))
                    .disabled(passwordOptions.uppercase && activeCharacterSetCount <= 1)
                    Toggle("Lowercase (a–z)", isOn: Binding(
                        get: { passwordOptions.lowercase },
                        set: { passwordOptions.lowercase = $0; regenerate() }
                    ))
                    .disabled(passwordOptions.lowercase && activeCharacterSetCount <= 1)
                    Toggle("Numbers (0–9)", isOn: Binding(
                        get: { passwordOptions.digits },
                        set: { passwordOptions.digits = $0; regenerate() }
                    ))
                    .disabled(passwordOptions.digits && activeCharacterSetCount <= 1)
                    Toggle("Symbols (!@#…)", isOn: Binding(
                        get: { passwordOptions.symbols },
                        set: { passwordOptions.symbols = $0; regenerate() }
                    ))
                    .disabled(passwordOptions.symbols && activeCharacterSetCount <= 1)
                    Toggle("Exclude ambiguous (0, O, 1, l, I)", isOn: Binding(
                        get: { passwordOptions.excludeAmbiguous },
                        set: { passwordOptions.excludeAmbiguous = $0; regenerate() }
                    ))
                }

                Section {
                    Text("Copied passwords stay on this device and clear after 60 seconds.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .safeAreaInset(edge: .bottom) {
                bottomActionBar
            }
            .navigationTitle("Password Generator")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .onAppear {
                if preview.isEmpty { regenerate() }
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

    private var regenerateButton: some View {
        Button {
            regenerate()
        } label: {
            HStack(spacing: 5) {
                Image(systemName: "arrow.clockwise")
                Text("Regenerate")
            }
            .font(.caption.weight(.semibold))
        }
        .buttonStyle(.bordered)
        .buttonBorderShape(.capsule)
        .controlSize(.small)
        .tint(KinicDesign.hotPink)
    }

    private var bottomActionBar: some View {
        HStack(spacing: 10) {
            Button {
                VaultClipboardHelper.copy(preview, kind: .password)
                copied = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    Text(copied ? "Copied" : (onUse == nil ? "Copy Password" : "Copy"))
                }
                .font(.subheadline.weight(.semibold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
            .tint(KinicDesign.hotPink)
            .disabled(preview.isEmpty)

            if let onUse {
                Button {
                    onUse(preview)
                    dismiss()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "checkmark")
                        Text("Use Password")
                    }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .tint(KinicDesign.actionPink)
                .disabled(preview.isEmpty)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial)
        .overlay(alignment: .top) { Divider() }
    }

    private func regenerate() {
        copied = false
        preview = (try? VaultPasswordGenerator.generate(passwordOptions)) ?? ""
    }

    private func styledPasswordText(_ text: String) -> Text {
        var result = AttributedString()
        for ch in text {
            var segment = AttributedString(String(ch))
            if ch.isNumber {
                segment.foregroundColor = KinicDesign.hotPink
            } else if !ch.isLetter {
                segment.foregroundColor = KinicDesign.vaultIndigo
            }
            result.append(segment)
        }
        return Text(result)
    }
}

#Preview {
    VaultPasswordGeneratorSheet(onUse: { _ in })
}

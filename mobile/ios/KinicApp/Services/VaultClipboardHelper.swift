// Where: mobile/ios/KinicApp/Services/VaultClipboardHelper.swift
// What: Local-only, expiring clipboard helper for Vault secrets.
// Why: Vault secrets must not leak through Universal Clipboard or stay indefinitely.

import Foundation
#if canImport(UIKit)
import UIKit
#endif

enum VaultClipboardKind: Equatable, Sendable {
    case password
    case secretField
    case plain

    var expirationSeconds: TimeInterval? {
        switch self {
        case .password, .secretField: 60
        case .plain: nil
        }
    }

    var isLocalOnly: Bool {
        switch self {
        case .password, .secretField: true
        case .plain: false
        }
    }
}

@MainActor
enum VaultClipboardHelper {
    private static var lastSecretChangeCount: Int?

    static func copy(_ value: String, kind: VaultClipboardKind) {
        #if canImport(UIKit)
        if kind.isLocalOnly {
            var options: [UIPasteboard.OptionsKey: Any] = [.localOnly: true]
            if let seconds = kind.expirationSeconds {
                options[.expirationDate] = Date().addingTimeInterval(seconds)
            }
            UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: value]], options: options)
            lastSecretChangeCount = UIPasteboard.general.changeCount
        } else {
            UIPasteboard.general.string = value
            lastSecretChangeCount = nil
        }
        #endif
    }

    /// Clears the pasteboard on lock/sign-out only if it still holds our last secret copy.
    static func clearPendingSecretIfUnchanged() {
        #if canImport(UIKit)
        guard let expected = lastSecretChangeCount else { return }
        lastSecretChangeCount = nil
        if UIPasteboard.general.changeCount == expected {
            UIPasteboard.general.items = []
        }
        #endif
    }
}

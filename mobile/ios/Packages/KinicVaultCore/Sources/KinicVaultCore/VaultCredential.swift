import Foundation

public struct VaultCustomField: Codable, Equatable, Sendable {
    public let label: String
    public let value: String
    public let hidden: Bool?

    public init(label: String, value: String, hidden: Bool? = nil) {
        self.label = label
        self.value = value
        self.hidden = hidden
    }
}

public struct VaultAdditionalLogin: Codable, Equatable, Sendable {
    public var username: String
    public var password: String
    public var url: String

    public init(username: String, password: String, url: String) {
        self.username = username
        self.password = password
        self.url = url
    }

    enum CodingKeys: String, CodingKey {
        case username, password
        case url = "URL"
        case legacyURL = "url"
    }

    public init(from decoder: Decoder) throws {
        let values = try? decoder.container(keyedBy: CodingKeys.self)
        username = (try? values?.decode(String.self, forKey: .username)) ?? ""
        password = (try? values?.decode(String.self, forKey: .password)) ?? ""
        url = (try? values?.decode(String.self, forKey: .url))
            ?? (try? values?.decode(String.self, forKey: .legacyURL)) ?? ""
    }

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(username, forKey: .username)
        try values.encode(password, forKey: .password)
        try values.encode(url, forKey: .url)
    }
}

public struct VaultCredentialRecord: Equatable, Sendable {
    public var label: String
    public var username: String
    public var password: String
    public var url: String
    public var urls: [String]
    public var additionalLogins: [VaultAdditionalLogin]
    public var totp: String
    public var notes: String
    public var customFields: [VaultCustomField]
    public var favorite: Bool
    public var tags: [String]

    public init(
        label: String = "",
        username: String = "",
        password: String = "",
        url: String = "",
        urls: [String] = [],
        additionalLogins: [VaultAdditionalLogin] = [],
        totp: String = "",
        notes: String = "",
        customFields: [VaultCustomField] = [],
        favorite: Bool = false,
        tags: [String] = []
    ) {
        self.label = label
        self.username = username
        self.password = password
        self.url = url
        self.urls = urls
        self.additionalLogins = additionalLogins
        self.totp = totp
        self.notes = notes
        self.customFields = customFields
        self.favorite = favorite
        self.tags = tags
    }
}

private struct CredentialWirePayload: Codable {
    var label: String?
    var username: String?
    var password: String?
    var URL: String?
    var url: String?
    var urls: [String]?
    var additionalLogins: [VaultAdditionalLogin]?
    var totp: String?
    var notes: String?
    var customFields: [VaultCustomField]?
    var favorite: Bool?
    var tags: [String]?
}

public enum VaultCredentialCodec {
    public static let maxDomains = 32

    private static let blockedSchemes: Set<String> = [
        "javascript", "data", "vbscript", "blob", "file", "about", "mailto", "tel",
    ]

    public static func normalizeDomain(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 2048 else { return nil }

        if let colon = trimmed.firstIndex(of: ":") {
            let prefix = String(trimmed[..<colon]).lowercased()
            let validScheme = prefix.first?.isLetter == true && prefix.allSatisfy {
                $0.isLetter || $0.isNumber || $0 == "+" || $0 == "." || $0 == "-"
            }
            if validScheme {
                if blockedSchemes.contains(prefix) { return nil }
                if prefix != "http" && prefix != "https" && prefix != "android" && !trimmed.contains("://") {
                    return nil
                }
            }
        }

        var candidate = trimmed
        if !candidate.contains("://") {
            if candidate.rangeOfCharacter(from: .whitespacesAndNewlines) != nil { return nil }
            candidate = "https://\(candidate)"
        }

        guard let components = URLComponents(string: candidate),
              var host = components.host?.lowercased(),
              !host.isEmpty,
              host.utf16.count <= 255
        else {
            return nil
        }

        if host.hasSuffix(".") {
            host.removeLast()
        }
        guard !host.isEmpty,
              !host.hasPrefix("."),
              !host.hasSuffix("."),
              !host.contains("..")
        else {
            return nil
        }
        if host != "localhost" && !host.contains(".") && !host.allSatisfy(\.isNumber) {
            return nil
        }
        if let scheme = components.scheme?.lowercased(), scheme != "http", scheme != "https" {
            guard let roundTrip = URLComponents(string: "https://\(host)")?.host?.lowercased(),
                  roundTrip == host
            else {
                return nil
            }
        }
        return host
    }

    public static func extractDomains(_ urls: [String]) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        for url in urls {
            guard let domain = normalizeDomain(url), seen.insert(domain).inserted else { continue }
            result.append(domain)
            if result.count >= maxDomains { break }
        }
        return result
    }

    private static let nonMatchableParentDomains: Set<String> = [
        // Common multi-label public suffixes
        "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
        "co.uk", "org.uk", "ac.uk", "gov.uk",
        "com.au", "net.au", "org.au",
        "com.br", "com.cn", "com.hk", "com.sg", "com.tw",
        "co.kr", "co.in", "co.nz", "co.za",
        // Shared multi-tenant hosting & IC canister domains
        "github.io", "gitlab.io", "pages.dev", "workers.dev",
        "vercel.app", "netlify.app", "herokuapp.com", "appspot.com",
        "web.app", "firebaseapp.com", "cloudfront.net",
        "amazonaws.com", "s3.amazonaws.com", "azurewebsites.net",
        "icp0.io", "ic0.app", "raw.icp0.io",
    ]

    private static func isIpOrLocalhost(_ host: String) -> Bool {
        if host == "localhost" { return true }
        if host.hasPrefix("[") && host.hasSuffix("]") { return true }
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        return parts.count == 4 && parts.allSatisfy { !$0.isEmpty && $0.count <= 3 && $0.allSatisfy(\.isNumber) }
    }

    fileprivate static func canMatchAsParentDomain(_ domain: String) -> Bool {
        guard domain.contains("."), !isIpOrLocalhost(domain) else { return false }
        return !nonMatchableParentDomains.contains(domain)
    }

    public static func matchesDomain(domains: [String]?, queryHost: String) -> Bool {
        guard let target = normalizeDomain(queryHost), let domains, !domains.isEmpty else {
            return false
        }
        return domains.contains { raw in
            guard let domain = normalizeDomain(raw) else { return false }
            if domain == target { return true }
            return canMatchAsParentDomain(domain) && target.hasSuffix(".\(domain)")
        }
    }

    public static func parse(_ data: Data) -> VaultCredentialRecord {
        guard let payload = try? JSONDecoder().decode(CredentialWirePayload.self, from: data) else {
            let fallback = String(data: data, encoding: .utf8) ?? ""
            return VaultCredentialRecord(notes: fallback)
        }
        let primaryURL = payload.URL ?? payload.url ?? ""
        var seen = Set<String>()
        var urls: [String] = []
        for candidate in [primaryURL] + (payload.urls ?? []) {
            let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, seen.insert(trimmed).inserted else { continue }
            urls.append(trimmed)
            if urls.count >= 32 { break }
        }
        return VaultCredentialRecord(
            label: payload.label ?? "",
            username: payload.username ?? "",
            password: payload.password ?? "",
            url: primaryURL.isEmpty ? (urls.first ?? "") : primaryURL,
            urls: urls,
            additionalLogins: payload.additionalLogins ?? [],
            totp: payload.totp ?? "",
            notes: payload.notes ?? "",
            customFields: payload.customFields ?? [],
            favorite: payload.favorite ?? false,
            tags: payload.tags ?? []
        )
    }

    public static func serialize(_ record: VaultCredentialRecord) throws -> Data {
        var seen = Set<String>()
        var urls: [String] = []
        for candidate in [record.url] + record.urls {
            let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, seen.insert(trimmed).inserted else { continue }
            urls.append(trimmed)
            if urls.count >= 32 { break }
        }
        let primary = record.url.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectivePrimary = primary.isEmpty ? (urls.first ?? "") : primary
        let totp = record.totp.trimmingCharacters(in: .whitespacesAndNewlines)

        let wire = CredentialWirePayload(
            label: record.label,
            username: record.username,
            password: record.password,
            URL: effectivePrimary,
            url: nil,
            urls: (urls.count > 1 || (urls.count == 1 && urls[0] != effectivePrimary)) ? urls : nil,
            additionalLogins: record.additionalLogins.isEmpty ? nil : record.additionalLogins,
            totp: totp.isEmpty ? nil : totp,
            notes: record.notes,
            customFields: record.customFields.isEmpty ? nil : record.customFields,
            favorite: record.favorite ? true : nil,
            tags: record.tags.isEmpty ? nil : record.tags
        )
        return try JSONEncoder().encode(wire)
    }

    public static func buildMetadata(title: String, record: VaultCredentialRecord) -> VaultMetadata {
        let domains = extractDomains([record.url] + record.urls + record.additionalLogins.map(\.url))
        let trimmedUser = VaultMetadata.truncateText(record.username.trimmingCharacters(in: .whitespacesAndNewlines), limit: 256)
        let tags = record.tags.map { VaultMetadata.truncateText($0, limit: 64) }.filter { !$0.isEmpty }.prefix(32)
        let hasTotp = !record.totp.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VaultMetadata(
            kind: .credential,
            title: VaultMetadata.truncateText(title, limit: 512),
            username: trimmedUser.isEmpty ? nil : trimmedUser,
            domains: domains.isEmpty ? nil : domains,
            hasTotp: hasTotp ? true : nil,
            favorite: record.favorite ? true : nil,
            tags: tags.isEmpty ? nil : Array(tags)
        )
    }
}

/// Inverted domain index supporting exact and allowed parent-domain suffix matching
/// in O(labels + matches) instead of O(N * D) linear scan over all credentials.
public struct VaultDomainIndex<Item> {
    private let items: [Item]
    private let exactMap: [String: [Int]]
    private let parentMap: [String: [Int]]

    public init(items: [Item], domains getDomains: (Item) -> [String]) {
        self.items = items
        var exact: [String: [Int]] = [:]
        var parent: [String: [Int]] = [:]

        for (index, item) in items.enumerated() {
            let domains = getDomains(item)
            guard !domains.isEmpty else { continue }
            var seenExact = Set<String>()
            var seenParent = Set<String>()
            for raw in domains {
                guard let domain = VaultCredentialCodec.normalizeDomain(raw) else { continue }
                if seenExact.insert(domain).inserted {
                    exact[domain, default: []].append(index)
                }
                if VaultCredentialCodec.canMatchAsParentDomain(domain),
                   seenParent.insert(domain).inserted
                {
                    parent[domain, default: []].append(index)
                }
            }
        }

        self.exactMap = exact
        self.parentMap = parent
    }

    public func match(queryHost: String) -> [Item] {
        match(queryHosts: [queryHost])
    }

    public func match(queryHosts: [String]) -> [Item] {
        guard !queryHosts.isEmpty else { return [] }
        var matchedIndices: [Int] = []
        var seen: Set<Int>?
        var needsSort = false

        func collect(_ bucket: [Int]?) {
            guard let bucket, !bucket.isEmpty else { return }
            if matchedIndices.isEmpty {
                matchedIndices = bucket
                return
            }
            if seen == nil {
                seen = Set(matchedIndices)
            }
            for idx in bucket {
                if seen!.insert(idx).inserted {
                    matchedIndices.append(idx)
                    needsSort = true
                }
            }
        }

        for queryHost in queryHosts {
            guard let target = VaultCredentialCodec.normalizeDomain(queryHost) else { continue }
            collect(exactMap[target])
            var searchStart = target.startIndex
            while let dot = target[searchStart...].firstIndex(of: ".") {
                let next = target.index(after: dot)
                guard next < target.endIndex else { break }
                let suffix = String(target[next...])
                collect(parentMap[suffix])
                searchStart = next
            }
        }

        guard !matchedIndices.isEmpty else { return [] }
        if needsSort {
            matchedIndices.sort()
        }
        return matchedIndices.map { items[$0] }
    }
}

extension VaultDomainIndex: Sendable where Item: Sendable {}

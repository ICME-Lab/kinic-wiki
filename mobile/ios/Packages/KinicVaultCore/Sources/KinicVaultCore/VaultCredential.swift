#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif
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

    /// Zero-allocation UTF-8 fast-path for already-normalized lowercase ASCII multi-label hostnames
    /// (non-IPv4, non-punycode). Matches WHATWG URL `https://\(raw)` identically.
    @inline(__always)
    private static func isFastNormalizedHost(_ raw: String) -> Bool {
        var mutable = raw
        if let result = mutable.withUTF8({ buf -> Bool in
            let count = buf.count
            guard count >= 3, count <= 255 else { return false }
            var hasDot = false
            var labelLen = 0
            var lastLabelStart = 0
            for i in 0..<count {
                let b = buf[i]
                if b == 0x2E { // '.'
                    if labelLen == 0 { return false }
                    hasDot = true
                    labelLen = 0
                    lastLabelStart = i &+ 1
                    continue
                }
                let isLowerAlpha = b >= 0x61 && b <= 0x7A
                let isDigit = b >= 0x30 && b <= 0x39
                if !isLowerAlpha && !isDigit && b != 0x2D {
                    return false
                }
                if labelLen == 3 && b == 0x2D && buf[i &- 3] == 0x78 && buf[i &- 2] == 0x6E && buf[i &- 1] == 0x2D {
                    return false
                }
                labelLen &+= 1
            }
            guard hasDot, labelLen > 0 else { return false }
            var allDigits = true
            for i in lastLabelStart..<count {
                let b = buf[i]
                if b < 0x30 || b > 0x39 { allDigits = false; break }
            }
            if allDigits { return false }
            if labelLen >= 2 && buf[lastLabelStart] == 0x30 && buf[lastLabelStart &+ 1] == 0x78 {
                var restHex = true
                for i in (lastLabelStart &+ 2)..<count {
                    let b = buf[i]
                    if !((b >= 0x30 && b <= 0x39) || (b >= 0x61 && b <= 0x66)) { restHex = false; break }
                }
                if restHex { return false }
            }
            return true
        }) as Bool? {
            return result
        }
        return false
    }

    public static func normalizeDomain(_ raw: String) -> String? {
        if isFastNormalizedHost(raw) {
            return raw
        }
        return normalizeDomainSlow(raw)
    }

    internal static func normalizeDomainSlow(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 2048 else { return nil }

        var scheme: String?
        var hasSchemeSeparator = false
        if let colon = trimmed.firstIndex(of: ":") {
            let prefix = trimmed[..<colon]
            if let first = prefix.utf8.first,
               (first >= 0x41 && first <= 0x5A) || (first >= 0x61 && first <= 0x7A),
               prefix.utf8.allSatisfy({
                   ($0 >= 0x41 && $0 <= 0x5A) || ($0 >= 0x61 && $0 <= 0x7A)
                       || ($0 >= 0x30 && $0 <= 0x39) || $0 == 0x2B || $0 == 0x2E || $0 == 0x2D
               })
            {
                let lower = prefix.lowercased()
                if blockedSchemes.contains(lower) { return nil }
                hasSchemeSeparator = trimmed[trimmed.index(after: colon)...].hasPrefix("//")
                if lower != "http" && lower != "https" && lower != "android" && !hasSchemeSeparator {
                    return nil
                }
                scheme = lower
            }
        }

        var candidate = trimmed
        if !hasSchemeSeparator {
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

        if host.hasPrefix("[") && host.hasSuffix("]") {
            return normalizeIPv6Host(host)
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
        let isHttp = scheme == nil || scheme == "http" || scheme == "https"
        if endsInNumber(host) {
            guard let normalized = normalizeIPv4Host(host) else { return nil }
            if !isHttp && normalized != host { return nil }
            return normalized
        }
        if host != "localhost" && !host.contains(".") {
            return nil
        }
        return host
    }

    private static func normalizeIPv6Host(_ bracketedHost: String) -> String? {
        let inner = String(bracketedHost.dropFirst().dropLast())
        guard !inner.isEmpty else { return nil }
        var addr = in6_addr()
        guard inet_pton(AF_INET6, inner, &addr) == 1 else { return nil }
        var buffer = [CChar](repeating: 0, count: Int(INET6_ADDRSTRLEN))
        guard inet_ntop(AF_INET6, &addr, &buffer, socklen_t(buffer.count)) != nil else {
            return nil
        }
        let bytes = buffer.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }
        let canonical = String(decoding: bytes, as: UTF8.self).lowercased()
        return "[\(canonical)]"
    }

    /// WHATWG URL "ends in a number checker".
    private static func endsInNumber(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard let last = parts.last, !last.isEmpty else { return false }
        if last.allSatisfy({ $0.isASCII && $0.isNumber }) {
            return true
        }
        if last.count >= 2, (last.hasPrefix("0x") || last.hasPrefix("0X")) {
            return last.dropFirst(2).allSatisfy { $0.isASCII && $0.isHexDigit }
        }
        return false
    }

    /// WHATWG URL IPv4 parser and serializer.
    private static func normalizeIPv4Host(_ host: String) -> String? {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard !parts.isEmpty, parts.count <= 4 else { return nil }
        var numbers: [UInt64] = []
        numbers.reserveCapacity(parts.count)
        for part in parts {
            guard let parsed = parseIPv4Number(part) else { return nil }
            numbers.append(parsed)
        }
        for value in numbers.dropLast() where value > 255 {
            return nil
        }
        let maxLast: UInt64 = 1 << UInt64(8 * (5 - numbers.count))
        guard let last = numbers.last, last < maxLast else { return nil }

        var ipv4 = last
        for (index, value) in numbers.dropLast().enumerated() {
            ipv4 += value << UInt64(8 * (3 - index))
        }
        return "\((ipv4 >> 24) & 0xFF).\((ipv4 >> 16) & 0xFF).\((ipv4 >> 8) & 0xFF).\(ipv4 & 0xFF)"
    }

    private static func parseIPv4Number(_ input: Substring) -> UInt64? {
        guard !input.isEmpty else { return nil }
        let radix: Int
        let digits: Substring
        if input.count >= 2, (input.hasPrefix("0x") || input.hasPrefix("0X")) {
            radix = 16
            digits = input.dropFirst(2)
            if digits.isEmpty { return 0 }
        } else if input.count >= 2, input.hasPrefix("0") {
            radix = 8
            digits = input.dropFirst(1)
        } else {
            radix = 10
            digits = input
        }
        var value: UInt64 = 0
        for ch in digits {
            guard ch.isASCII, let digit = ch.hexDigitValue, digit < radix else { return nil }
            let (mul, overflow1) = value.multipliedReportingOverflow(by: UInt64(radix))
            let (sum, overflow2) = mul.addingReportingOverflow(UInt64(digit))
            if overflow1 || overflow2 { return nil }
            value = sum
        }
        return value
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
        let utf8 = host.utf8
        if utf8.first == 0x5B && utf8.last == 0x5D { return true } // '[' ... ']'
        var groups = 1
        var digits = 0
        for b in utf8 {
            if b == 0x2E { // '.'
                if digits == 0 || digits > 3 { return false }
                groups += 1
                if groups > 4 { return false }
                digits = 0
            } else if b >= 0x30 && b <= 0x39 {
                digits += 1
                if digits > 3 { return false }
            } else {
                return false
            }
        }
        return groups == 4 && digits >= 1 && digits <= 3
    }

    fileprivate static func canMatchAsParentDomain(_ domain: String) -> Bool {
        guard domain.utf8.contains(0x2E), !isIpOrLocalhost(domain) else { return false }
        return !nonMatchableParentDomains.contains(domain)
    }

    public static func matchesDomain(domains: [String]?, queryHost: String) -> Bool {
        guard let target = normalizeDomain(queryHost), let domains, !domains.isEmpty else {
            return false
        }
        let targetUtf8 = target.utf8
        let targetLen = targetUtf8.count
        for raw in domains {
            guard let domain = normalizeDomain(raw) else { continue }
            if domain == target { return true }
            let diff = targetLen - domain.utf8.count
            if diff > 1,
               targetUtf8[targetUtf8.index(targetUtf8.startIndex, offsetBy: diff - 1)] == 0x2E,
               target.hasSuffix(domain),
               canMatchAsParentDomain(domain)
            {
                return true
            }
        }
        return false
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

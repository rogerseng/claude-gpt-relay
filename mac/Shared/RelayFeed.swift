import Foundation
import SwiftUI

/// What Relay's read-only widget feed returns (GET /api/v1/widget).
struct RelayFeed: Codable {
    struct Connection: Codable, Identifiable {
        var reader: String
        var who: String      // "jarvis" or "cody"
        var name: String     // "Jarvis" or "Cody"
        var `where`: String  // "ChatGPT", "Claude app", "Claude Code"
        var state: String    // "live", "quiet", "off"
        var lastRead: Date?
        var id: String { reader }
    }
    struct Waiting: Codable, Identifiable {
        var title: String
        var from: String
        var to: String
        var at: Date
        var id: String { title + at.description }
    }
    struct Item: Codable, Identifiable {
        var title: String
        var by: String
        var who: String
        var kind: String
        var at: Date
        var id: String { title + at.description }
    }
    var generatedAt: Date
    var connections: [Connection]
    var waiting: [Waiting]
    var recent: [Item]
    var remembered: Int

    static let placeholder = RelayFeed(
        generatedAt: .now,
        connections: [
            .init(reader: "chatgpt:jarvis", who: "jarvis", name: "Jarvis", where: "ChatGPT", state: "live", lastRead: .now.addingTimeInterval(-1800)),
            .init(reader: "claude:app", who: "cody", name: "Cody", where: "Claude app", state: "live", lastRead: .now.addingTimeInterval(-3600)),
            .init(reader: "claude:code", who: "cody", name: "Cody", where: "Claude Code", state: "live", lastRead: .now.addingTimeInterval(-600)),
        ],
        waiting: [.init(title: "Update the launch checklist", from: "Jarvis", to: "Cody", at: .now)],
        recent: [.init(title: "Thumbnails use 3 to 4 words", by: "You", who: "roger", kind: "preference", at: .now)],
        remembered: 12
    )
}

enum RelayConfig {
    /// Read from RelayConfig.plist, which `npm run widget:config` writes (it is gitignored).
    static var values: [String: String] {
        guard let url = Bundle.main.url(forResource: "RelayConfig", withExtension: "plist"),
              let dict = NSDictionary(contentsOf: url) as? [String: String] else { return [:] }
        return dict
    }
    static var baseURL: URL { URL(string: values["url"] ?? "https://claude-gpt-relay.vercel.app")! }
    static var token: String { values["token"] ?? "" }
}

enum RelayClient {
    /// Tries up to 3 times, so one slow or dropped request doesn't show "Can't reach Cerebro".
    static func fetch() async throws -> RelayFeed {
        var lastError: Error = URLError(.unknown)
        for attempt in 0..<3 {
            do { return try await fetchOnce() } catch { lastError = error }
            try? await Task.sleep(nanoseconds: UInt64(1_500_000_000 * Double(attempt + 1)))
        }
        throw lastError
    }

    private static func fetchOnce() async throws -> RelayFeed {
        var req = URLRequest(url: RelayConfig.baseURL.appendingPathComponent("api/v1/widget"))
        req.setValue("Bearer \(RelayConfig.token)", forHTTPHeaderField: "Authorization")
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.timeoutInterval = 25
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.userAuthenticationRequired) }
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .custom { d in
            let s = try d.singleValueContainer().decode(String.self)
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = f.date(from: s) { return date }
            f.formatOptions = [.withInternetDateTime]
            if let date = f.date(from: s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: d.codingPath, debugDescription: "Bad date \(s)"))
        }
        return try dec.decode(RelayFeed.self, from: data)
    }
}

/* ---------- Colors and helpers ---------- */

extension Color {
    static let jarvis = Color(red: 0.384, green: 0.875, blue: 1.000)   // neural blue: GPT
    static let cody = Color(red: 0.545, green: 0.361, blue: 0.965)     // violet: Claude
    static let relayOK = Color(red: 0.369, green: 0.902, blue: 0.659)  // green: connected
    static let relayWarn = Color(red: 0.961, green: 0.741, blue: 0.310)
    static let relayBad = Color(red: 1.000, green: 0.420, blue: 0.420)   // red: not connected
    static let relayBG = Color(red: 0.031, green: 0.055, blue: 0.114)     // Cerebro navy
    static let relayPanel = Color(red: 0.067, green: 0.118, blue: 0.200)  // graphite
    static let relayIce = Color(red: 0.898, green: 0.961, blue: 1.000)    // ice white
    static let relayInk = Color(red: 0.031, green: 0.055, blue: 0.114)
}

extension RelayFeed.Connection {
    var tint: Color { who == "jarvis" ? .jarvis : .cody }
    var stateColor: Color { state == "live" ? .relayOK : state == "quiet" ? .relayWarn : .relayBad }
    var stateWord: String { state == "live" ? "Connected" : state == "quiet" ? "Quiet" : "Not connected" }
    var stateSymbol: String { state == "live" ? "checkmark" : state == "quiet" ? "exclamationmark" : "xmark" }
    var character: String { who == "jarvis" ? "GPT" : "Claude" }
    var serviceIcon: String { who == "jarvis" ? "ChatGPTIcon" : "ClaudeIcon" }
    var shortWhere: String { label }
    /// On screen the assistants are named by their app.
    var label: String { self.where == "Claude app" ? "Claude" : self.where == "ChatGPT" ? "GPT" : self.where }
}

func relayAgo(_ d: Date?) -> String {
    guard let d else { return "never" }
    let s = max(0, Date.now.timeIntervalSince(d))
    if s < 60 { return "just now" }
    if s < 3600 { return "\(Int(s / 60))m ago" }
    if s < 86400 { return "\(Int(s / 3600))h ago" }
    let days = Int(s / 86400)
    return days == 1 ? "yesterday" : "\(days)d ago"
}

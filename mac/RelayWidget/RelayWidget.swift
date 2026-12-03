import SwiftUI
import WidgetKit

struct RelayEntry: TimelineEntry {
    let date: Date
    let feed: RelayFeed?
    let failed: Bool
}

struct RelayProvider: TimelineProvider {
    func placeholder(in context: Context) -> RelayEntry { RelayEntry(date: .now, feed: .placeholder, failed: false) }

    func getSnapshot(in context: Context, completion: @escaping (RelayEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await load()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<RelayEntry>) -> Void) {
        Task {
            let entry = await load()
            // Check again in 15 minutes (macOS may stretch this a little).
            completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(15 * 60))))
        }
    }

    private func load() async -> RelayEntry {
        do { return RelayEntry(date: .now, feed: try await RelayClient.fetch(), failed: false) }
        catch { return RelayEntry(date: .now, feed: nil, failed: true) }
    }
}

struct RelayWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: RelayEntry

    var body: some View {
        Group {
            if let feed = entry.feed {
                switch family {
                case .systemSmall: small(feed)
                case .systemLarge, .systemExtraLarge: large(feed)
                default: medium(feed)
                }
            } else {
                offline
            }
        }
        .widgetURL(RelayConfig.baseURL)
        .environment(\.colorScheme, .dark)
        .fontDesign(.rounded)
        .foregroundStyle(.white)
        .containerBackground(for: .widget) {
            ZStack {
                Color.relayPanel
                RadialGradient(colors: [Color.jarvis.opacity(0.16), .clear], center: .topTrailing, startRadius: 0, endRadius: 260)
            }
        }
    }

    private func header(_ feed: RelayFeed) -> some View {
        HStack(spacing: 6) {
            Image("RelayLogo").resizable().frame(width: 20, height: 20)
            Text("Cerebro").font(.system(size: 14, weight: .semibold))
            Spacer()
            VerdictLine(connections: feed.connections)
        }
    }

    private func small(_ feed: RelayFeed) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 6) {
                Image("RelayLogo").resizable().frame(width: 20, height: 20)
                Text("Cerebro").font(.system(size: 14, weight: .semibold))
            }
            ForEach(feed.connections) { c in
                HStack(spacing: 7) {
                    CharacterBadge(c: c, size: 24)
                    Text(c.label).font(.system(size: 11, weight: .bold)).lineLimit(1)
                    Spacer(minLength: 0)
                    StatePill(c: c, compact: true)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func medium(_ feed: RelayFeed) -> some View {
        HStack(spacing: 12) {
            ConnectionDiagram(connections: feed.connections, characterSize: 40, logoSize: 34)
                .frame(maxWidth: .infinity)
            VStack(alignment: .leading, spacing: 6) {
                VerdictLine(connections: feed.connections)
                Divider()
                waitingBlock(feed, limit: 1)
                Spacer(minLength: 0)
                Text("\(feed.remembered) things remembered").font(.system(size: 10)).foregroundStyle(.secondary)
            }
            .frame(width: 128)
        }
    }

    private func large(_ feed: RelayFeed) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            header(feed)
            ConnectionDiagram(connections: feed.connections, characterSize: 54, logoSize: 44)
                .frame(height: 150)
            Divider()
            waitingBlock(feed, limit: 2)
            Divider()
            Text("Intelligence Feed").font(.system(size: 11, weight: .bold)).foregroundStyle(.secondary)
            ForEach(feed.recent.prefix(3)) { item in
                HStack(spacing: 6) {
                    Circle().fill(item.who == "chatgpt" ? Color.jarvis : item.who == "claude" ? Color.cody : Color(red: 0.37, green: 0.82, blue: 0.9)).frame(width: 7, height: 7)
                    Text(item.title).font(.system(size: 11)).lineLimit(1)
                    Spacer(minLength: 4)
                    Text("\(item.who == "chatgpt" ? "GPT" : item.who == "claude" ? "Claude" : "You"), \(relayAgo(item.at))").font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private func waitingBlock(_ feed: RelayFeed, limit: Int) -> some View {
        if feed.waiting.isEmpty {
            Label("Nothing waiting", systemImage: "checkmark.circle.fill")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Color.relayOK)
        } else {
            VStack(alignment: .leading, spacing: 3) {
                Label("\(feed.waiting.count) waiting", systemImage: "arrow.left.arrow.right.circle.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Color.relayWarn)
                ForEach(feed.waiting.prefix(limit)) { w in
                    Text("\(mindName(w.from)) → \(mindName(w.to)): \(w.title)").font(.system(size: 10)).lineLimit(2)
                }
            }
        }
    }

    private var offline: some View {
        VStack(spacing: 6) {
            Image("RelayLogo").resizable().frame(width: 30, height: 30).opacity(0.6)
            Label("Can't reach Cerebro", systemImage: "wifi.exclamationmark")
                .font(.system(size: 12, weight: .bold)).foregroundStyle(Color.relayBad)
            Text("Checking again soon").font(.system(size: 10)).foregroundStyle(.secondary)
        }
    }
}

/// Old feeds say Jarvis and Cody; newer ones say GPT and Claude. Show the new names either way.
private func mindName(_ n: String) -> String {
    switch n {
    case "Jarvis", "ChatGPT", "GPT": return "GPT"
    case "Cody", "Claude": return "Claude"
    default: return n
    }
}

@main
struct RelayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "RelayWidget", provider: RelayProvider()) { entry in
            RelayWidgetView(entry: entry)
        }
        .configurationDisplayName("Cerebro")
        .description("See if GPT and Claude are connected, and what's waiting.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

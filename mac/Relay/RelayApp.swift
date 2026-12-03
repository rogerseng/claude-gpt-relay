import SwiftUI
import WidgetKit

@main
struct RelayApp: App {
    var body: some Scene {
        WindowGroup("Cerebro") {
            StatusWindow()
                .frame(minWidth: 460, minHeight: 520)
        }
        .windowResizability(.contentSize)
    }
}

/// The app's own window: the same connection picture as the widget, plus how to add the widget.
struct StatusWindow: View {
    @State private var feed: RelayFeed?
    @State private var failed = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image("RelayLogo").resizable().frame(width: 44, height: 44).accessibilityLabel("Cerebro")
                VStack(alignment: .leading, spacing: 0) {
                    Text("Cerebro").font(.system(size: 24, weight: .bold)).foregroundStyle(LinearGradient(colors: [.jarvis, .cody], startPoint: .leading, endPoint: .trailing))
                    Text("Command Center · shared memory for GPT and Claude").foregroundStyle(.secondary)
                }
                Spacer()
                Button("Refresh") { Task { await load() } }
            }

            if let feed {
                VerdictLine(connections: feed.connections)
                ConnectionDiagram(connections: feed.connections, characterSize: 70, logoSize: 56, animated: !reduceMotion)
                    .frame(height: 210)
                    .padding(.vertical, 4)
                Text(feed.waiting.isEmpty ? "Transmissions: nothing waiting on anyone." : "Transmissions: \(feed.waiting.count) waiting.")
                    .font(.headline)
            } else if failed {
                Label("Can't reach Cerebro right now.", systemImage: "wifi.exclamationmark").foregroundStyle(Color.relayBad)
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }

            Divider()
            VStack(alignment: .leading, spacing: 6) {
                Text("Add the widget to your desktop").font(.headline)
                Text("Right click an empty spot on your desktop, choose Edit Widgets, search for Cerebro, and drag it where you want it. It updates by itself about every 15 minutes.")
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack {
                Button("Open the Command Center") { NSWorkspace.shared.open(RelayConfig.baseURL) }
                    .buttonStyle(.borderedProminent)
                    .tint(Color.jarvis)
                    .foregroundStyle(Color.relayInk)
                Spacer()
            }
            Spacer(minLength: 0)
        }
        .padding(24)
        .background(ZStack { Color.relayBG; RadialGradient(colors: [Color.jarvis.opacity(0.16), .clear], center: .top, startRadius: 0, endRadius: 360); RadialGradient(colors: [Color.cody.opacity(0.14), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 380) }.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .fontDesign(.rounded)
        .task { await load() }
    }

    private func load() async {
        do {
            feed = try await RelayClient.fetch()
            failed = false
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            failed = true
        }
    }
}

import SwiftUI

/// The official app icon for a connection, ringed in its status color.
struct CharacterBadge: View {
    let c: RelayFeed.Connection
    var size: CGFloat = 44

    var body: some View {
        Image(c.serviceIcon)
            .resizable()
            .scaledToFill()
            .frame(width: size, height: size)
            .clipShape(Circle())
            .opacity(c.state == "off" ? 0.5 : 1)
            .padding(size > 40 ? 4 : 3)
            .background(Circle().fill(Color.relayPanel))
            .overlay(Circle().stroke(c.stateColor, lineWidth: size > 40 ? 3 : 2))
            .shadow(color: c.stateColor.opacity(c.state == "off" ? 0 : 0.45), radius: 6)
    }
}

/// A colored pill: green check, amber exclamation, or red cross.
struct StatePill: View {
    let c: RelayFeed.Connection
    var compact = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: c.stateSymbol).font(.system(size: compact ? 8 : 10, weight: .heavy))
            if !compact { Text(c.stateWord).font(.system(size: 11, weight: .bold)) }
        }
        .foregroundStyle(c.state == "off" ? Color.white : Color.relayInk)
        .padding(.horizontal, compact ? 6 : 10)
        .padding(.vertical, compact ? 4 : 5)
        .background(Capsule().fill(c.stateColor))
        .shadow(color: c.stateColor.opacity(0.35), radius: 5)
    }
}

/// The wiring picture: the Relay notebook at the top, wired to each assistant.
/// Connected wires are solid in that assistant's color, quiet ones amber, missing ones red and broken.
struct ConnectionDiagram: View {
    let connections: [RelayFeed.Connection]
    var characterSize: CGFloat = 46
    var logoSize: CGFloat = 40
    var showLabels = true
    /// Moving dashes along connected wires. Only works in the app window; widgets can't animate.
    var animated = false

    var body: some View {
        if animated {
            TimelineView(.animation) { t in
                diagram(phase: CGFloat(t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)) * -20)
            }
        } else {
            diagram(phase: 0)
        }
    }

    private func diagram(phase: CGFloat) -> some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let hub = CGPoint(x: w / 2, y: logoSize / 2)
            let n = max(connections.count, 1)
            let labelSpace: CGFloat = showLabels ? 32 : 0
            let rowY = h - characterSize / 2 - labelSpace
            let xs = (0..<n).map { w * (CGFloat($0) + 0.5) / CGFloat(n) }

            ZStack {
                let midY = (hub.y + logoSize / 2 + rowY - characterSize / 2) / 2
                // Straight right-angle wires: down from the notebook, across, then down to each app.
                // Not connected ones are drawn first so a green wire always shows on the shared trunk.
                ForEach(connections.indices.sorted { (connections[$0].state == "off" ? 0 : 1) < (connections[$1].state == "off" ? 0 : 1) }, id: \.self) { i in
                    let c = connections[i]
                    let end = CGPoint(x: xs[i], y: rowY - characterSize / 2 - 2)
                    let path = Path { p in
                        p.move(to: CGPoint(x: hub.x, y: hub.y + logoSize / 2 - 2))
                        if abs(end.x - hub.x) < 1 {
                            p.addLine(to: end)
                        } else {
                            p.addLine(to: CGPoint(x: hub.x, y: midY))
                            p.addLine(to: CGPoint(x: end.x, y: midY))
                            p.addLine(to: end)
                        }
                    }
                    if c.state == "off" {
                        path.stroke(Color.relayBad.opacity(0.85), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round, dash: [2, 6]))
                        Circle().fill(Color.relayBad).frame(width: 16, height: 16)
                            .overlay(Image(systemName: "xmark").font(.system(size: 8, weight: .heavy)).foregroundStyle(.white))
                            .position(x: end.x, y: (midY + end.y) / 2)
                    } else {
                        let col = c.state == "live" ? Color.relayOK : Color.relayWarn
                        path.stroke(col.opacity(0.22), style: StrokeStyle(lineWidth: 8, lineCap: .round, lineJoin: .round))
                        if c.state == "live" && animated {
                            path.stroke(col, style: StrokeStyle(lineWidth: 3.5, lineCap: .round, lineJoin: .round, dash: [10, 10], dashPhase: phase))
                                .shadow(color: col.opacity(0.7), radius: 4)
                        } else {
                            path.stroke(col, style: StrokeStyle(lineWidth: 3.5, lineCap: .round, lineJoin: .round, dash: c.state == "live" ? [] : [6, 5]))
                        }
                    }
                }

                Image("RelayLogo")
                    .resizable()
                    .frame(width: logoSize, height: logoSize)
                    .clipShape(RoundedRectangle(cornerRadius: logoSize * 0.25))
                    .shadow(color: Color.relayOK.opacity(0.4), radius: 8, y: 3)
                    .position(hub)

                ForEach(Array(connections.enumerated()), id: \.element.id) { i, c in
                    VStack(spacing: 3) {
                        CharacterBadge(c: c, size: characterSize)
                        if showLabels {
                            Text(c.shortWhere).font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1)
                            StatePill(c: c, compact: true)
                        }
                    }
                    .position(x: xs[i], y: rowY + labelSpace / 2)
                }
            }
        }
    }
}

/// One line summary such as "All 3 connected" with a colored dot.
struct VerdictLine: View {
    let connections: [RelayFeed.Connection]

    var body: some View {
        let live = connections.filter { $0.state == "live" }.count
        let color: Color = live == connections.count ? .relayOK : live == 0 ? .relayBad : .relayWarn
        let text = live == connections.count ? "All \(live) connected" : live == 0 ? "None connected" : "\(live) of \(connections.count) connected"
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 9, height: 9).shadow(color: color.opacity(0.6), radius: 3)
            Text(text).font(.system(size: 12, weight: .bold))
        }
    }
}

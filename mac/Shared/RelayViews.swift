import SwiftUI

/// A character with its official service icon as a badge, tinted by connection state.
struct CharacterBadge: View {
    let c: RelayFeed.Connection
    var size: CGFloat = 44

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Image(c.character)
                .resizable()
                .scaledToFit()
                .frame(width: size, height: size)
                .opacity(c.state == "off" ? 0.55 : 1)
                .overlay(Circle().stroke(c.stateColor, lineWidth: size > 40 ? 3 : 2))
            Image(c.serviceIcon)
                .resizable()
                .frame(width: size * 0.38, height: size * 0.38)
                .clipShape(RoundedRectangle(cornerRadius: size * 0.09))
                .overlay(RoundedRectangle(cornerRadius: size * 0.09).stroke(.background, lineWidth: 1.5))
                .offset(x: 3, y: 3)
        }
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
        .foregroundStyle(.white)
        .padding(.horizontal, compact ? 5 : 8)
        .padding(.vertical, compact ? 4 : 4)
        .background(Capsule().fill(c.stateColor))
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
                diagram(phase: CGFloat(t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)) * -24)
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
                ForEach(Array(connections.enumerated()), id: \.element.id) { i, c in
                    let end = CGPoint(x: xs[i], y: rowY - characterSize / 2 - 2)
                    let path = Path { p in
                        p.move(to: CGPoint(x: hub.x, y: hub.y + logoSize / 2 - 4))
                        p.addCurve(to: end,
                                   control1: CGPoint(x: hub.x, y: (hub.y + end.y) / 2 + 6),
                                   control2: CGPoint(x: end.x, y: (hub.y + end.y) / 2 - 6))
                    }
                    if c.state == "off" {
                        path.stroke(Color.relayBad.opacity(0.85), style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [2, 6]))
                        // red broken link marker halfway along
                        let mid = CGPoint(x: (hub.x + end.x) / 2, y: (hub.y + logoSize / 2 + end.y) / 2)
                        Circle().fill(Color.relayBad).frame(width: 16, height: 16)
                            .overlay(Image(systemName: "xmark").font(.system(size: 8, weight: .heavy)).foregroundStyle(.white))
                            .position(mid)
                    } else {
                        let col = c.state == "live" ? Color.relayOK : Color.relayWarn
                        path.stroke(col.opacity(0.28), style: StrokeStyle(lineWidth: 7, lineCap: .round))
                        if c.state == "live" && animated {
                            path.stroke(col, style: StrokeStyle(lineWidth: 3.5, lineCap: .round, dash: [12, 12], dashPhase: phase))
                                .shadow(color: col.opacity(0.7), radius: 4)
                        } else {
                            path.stroke(col, style: StrokeStyle(lineWidth: 3.5, lineCap: .round, dash: c.state == "live" ? [] : [6, 5]))
                        }
                    }
                }

                Image("RelayLogo")
                    .resizable()
                    .frame(width: logoSize, height: logoSize)
                    .shadow(color: Color.cody.opacity(0.35), radius: 6, y: 3)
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

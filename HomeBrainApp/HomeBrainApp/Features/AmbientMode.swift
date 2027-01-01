import SwiftUI
import AVFoundation

enum AmbientScene: String, CaseIterable {
    case earth = "Living Earth", neural = "Neural Core", weather = "Living Weather"
    case solar = "Solar System", glass = "Liquid Glass", home = "Digital Home", off = "Off"

    var icon: String {
        switch self {
        case .earth: "globe.americas.fill"
        case .neural: "brain.head.profile"
        case .weather: "cloud.sun.fill"
        case .solar: "sparkles"
        case .glass: "drop.fill"
        case .home: "house.fill"
        case .off: "power"
        }
    }
}

enum EarthMotion: String, CaseIterable {
    case rotating = "Rotating", sunlight = "Real-time sunlight"
}

struct EarthControls: View {
    @AppStorage("ambient.motion") var motion = EarthMotion.rotating
    @AppStorage("ambient.speed") var speed = 1.0
    var body: some View {
        Picker("Living Earth", selection: $motion) {
            ForEach(EarthMotion.allCases, id: \.self) { Text($0.rawValue).tag($0) }
        }
        if motion == .rotating {
            VStack {
                HStack {
                    Text("Rotation speed")
                    Spacer()
                    Text("\(Int((190 / speed).rounded())) s per turn").monospacedDigit().foregroundStyle(.secondary)
                }
                Slider(value: $speed, in: 0.25...6, step: 0.25) {
                    Text("Rotation speed")
                } minimumValueLabel: { Image(systemName: "tortoise") }
                  maximumValueLabel: { Image(systemName: "hare") }
            }
        }
    }
}

struct AmbientMenu: View {
    @AppStorage("ambient.scene") var scene = AmbientScene.earth
    @AppStorage("ambient.motion") var motion = EarthMotion.rotating
    @Binding var preview: Bool
    let dashboard: Bool

    var body: some View {
        Menu {
            Picker("Ambient scene", selection: $scene) {
                ForEach(AmbientScene.allCases, id: \.self) { item in
                    Label(item.rawValue, systemImage: item.icon).tag(item)
                }
            }
            .pickerStyle(.inline)
            if scene == .earth {
                Menu("Earth motion", systemImage: "rotate.3d") {
                    Picker("Earth motion", selection: $motion) {
                        ForEach(EarthMotion.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }.pickerStyle(.inline)
                }
            }
            if dashboard && scene != .off {
                Button("Preview now", systemImage: "play.fill") { preview = true }
            }
        } label: {
            Image(systemName: scene == .off ? "moon.zzz" : scene.icon)
                .font(.title3).foregroundStyle(HBPalette.textPrimary).frame(width: 44, height: 44)
        }
        .accessibilityLabel("Ambient scenes")
        .accessibilityValue(scene.rawValue)
    }
}

struct AmbientSettings: View {
    @AppStorage("ambient.catalogTime") var stamp = StarlinkCatalog.bundledAt
    @AppStorage("ambient.catalogCount") var count = 11150
    @AppStorage("ambient.catalogMessage") var message = ""
    @AppStorage("ambient.catalogBlocked") var blocked = false
    @AppStorage("ambient.starlink") var starlink = true
    @AppStorage("ambient.timeout") var timeout = 60
    @AppStorage("ambient.camera") var camera = true
    @AppStorage("ambient.distance") var distance = 0.17
    @AppStorage("ambient.climate") var climate = true
    @AppStorage("ambient.activity") var activity = true
    @AppStorage("ambient.dim") var dim = true

    var body: some View {
        Section {
            Picker("Timeout", selection: $timeout) {
                ForEach([15, 30, 60, 120, 300, 600, 900, 1800, 3600], id: \.self) { t in
                    Text(t < 60 ? "\(t) seconds" : t == 60 ? "1 minute" : "\(t / 60) minutes").tag(t)
                }
            }
            Toggle("Front camera presence detection", isOn: $camera)
            if camera {
                Picker("Detection range", selection: $distance) {
                    Text("Near").tag(0.26)
                    Text("Medium").tag(0.17)
                    Text("Far").tag(0.10)
                }
                if AVCaptureDevice.authorizationStatus(for: .video) == .denied {
                    Link("Allow camera access in iPad Settings", destination: URL(string: UIApplication.openSettingsURLString)!)
                }
            }
            EarthControls()
            Toggle("Starlink on Living Earth", isOn: $starlink)
            if starlink {
                Text("CelesTrak · \(count) orbital records · \(Date(timeIntervalSince1970: stamp).formatted())")
                    .font(.footnote).foregroundStyle(.secondary)
                if !message.isEmpty { Text(message).font(.footnote) }
                if blocked { Button("Resume catalog updates") { blocked = false } }
                Text("Positions are estimated in real time. Living Earth checks for new orbital data every two hours while displayed.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Toggle("Show weather and temperatures", isOn: $climate)
            Toggle("Show home activity", isOn: $activity)
            Toggle("Dim scene at night", isOn: $dim)
            Link("Planet textures · Solar System Scope (CC BY 4.0)", destination: URL(string: "https://www.solarsystemscope.com/textures/")!)
        } header: {
            Text("Ambient Mode · This iPad")
        } footer: {
            Text("Choose a scene or Off in the top bar. While enabled, the dashboard stays awake. Camera detection runs locally without recording. Tap any scene to return.")
        }
    }
}

struct AmbientReadings: Equatable {
    var security = AmbientSecurity.unavailable
    var inside: Double?
    var outside: Double?
    var condition = ""
    var day: Bool?
    var weatherCode: Int?
    var stationType: Int?
    var rainRate = 0.0
    var wind = 0.0
    var bearing = 270.0
    var strike = false
    var sunrise: Date?
    var sunset: Date?
    var lights: Int?
    var lit = Set<String>()
    var motion = Set<String>()
    var rooms = [String]()
    var daylight: Bool { day ?? (7..<20).contains(Calendar.current.component(.hour, from: Date())) }
}

@Observable final class AmbientFeed {
    var readings = AmbientReadings()
}

struct AmbientHost: ViewModifier {
    let eligible: Bool
    let sandbox: Bool
    @Binding var preview: Bool
    @Environment(\.scenePhase) var phase
    @AppStorage("ambient.scene") var scene = AmbientScene.earth
    @AppStorage("ambient.timeout") var timeout = 60
    @AppStorage("ambient.camera") var camera = true
    @AppStorage("ambient.distance") var distance = 0.17
    @State private var feed = AmbientFeed()
    @State private var showing = false
    @State private var lastActivity = ContinuousClock.now
    @State private var detector = AmbientDetector()
    @State private var previousIdle: Bool?

    private var active: Bool { eligible && phase == .active && scene != .off }
    private var detecting: Bool { active && camera && !sandbox && !preview }

    private func wake() {
        lastActivity = .now
        preview = false
        showing = false
    }

    func body(content: Content) -> some View {
        if UIDevice.current.userInterfaceIdiom == .pad {
            content
                .environment(feed)
                .onChange(of: scene) { wake() }
                .simultaneousGesture(TapGesture().onEnded { lastActivity = .now })
                .simultaneousGesture(DragGesture(minimumDistance: 4).onChanged { _ in lastActivity = .now })
                .accessibilityHidden(showing || preview)
                .overlay {
                    if active && (showing || preview) {
                        AmbientDisplay(scene: scene, data: feed.readings)
                            .ignoresSafeArea()
                            .contentShape(Rectangle())
                            .onTapGesture { wake() }
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("ambient-display")
                            .accessibilityAction(.escape) { wake() }
                            .transition(.opacity.combined(with: .scale(scale: 0.97)))
                    }
                }
                .animation(.easeOut(duration: 0.32), value: showing || preview)
                .statusBarHidden(showing || preview)
                .persistentSystemOverlays(showing || preview ? .hidden : .automatic)
                .task(id: active) {
                    wake()
                    guard active else { restoreIdle(); return }
                    if previousIdle == nil { previousIdle = UIApplication.shared.isIdleTimerDisabled }
                    UIApplication.shared.isIdleTimerDisabled = true
                    while !Task.isCancelled {
                        try? await Task.sleep(for: .milliseconds(500))
                        guard !Task.isCancelled else { return }
                        if !preview && !showing && lastActivity.duration(to: .now) >= .seconds(timeout) {
                            showing = true
                        }
                    }
                }
                .task(id: detecting) {
                    guard detecting else { detector.stop(); return }
                    if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
                        _ = await AVCaptureDevice.requestAccess(for: .video)
                    }
                    guard !Task.isCancelled, AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { return }
                    detector.start { size in
                        if size >= distance && !preview { wake() }
                    }
                }
                .onDisappear { detector.stop(); restoreIdle(); wake() }
        } else { content }
    }

    private func restoreIdle() {
        if let previousIdle { UIApplication.shared.isIdleTimerDisabled = previousIdle }
        previousIdle = nil
    }
}

private struct AmbientDisplay: View {
    let scene: AmbientScene
    let data: AmbientReadings
    @AppStorage("ambient.climate") var climate = true
    @AppStorage("ambient.activity") var activity = true
    @AppStorage("ambient.dim") var dim = true

    var body: some View {
        GeometryReader { proxy in
            let wide = proxy.size.width > proxy.size.height
            let unit = min(proxy.size.width, proxy.size.height)
            ZStack {
                Color.black
                AmbientWorld(scene: scene, data: data, wide: wide)
                LinearGradient(colors: [.black.opacity(0.85), .black.opacity(0.56), .clear],
                               startPoint: wide ? .leading : .bottom, endPoint: wide ? .init(x: 0.59, y: 0.5) : .init(x: 0.5, y: 0.28))
                TimelineView(.everyMinute) { tick in
                    VStack(alignment: .leading, spacing: unit * 0.022) {
                        Text(tick.date, format: .dateTime.weekday(.wide).month(.wide).day())
                            .font(.system(size: unit * 0.029, weight: .medium))
                        Text(tick.date, style: .time)
                            .font(.system(size: unit * 0.118, weight: .thin, design: .rounded))
                            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.55)
                        if scene == .earth {
                            EarthSecurityBadge(reading: data.security, unit: unit)
                        }
                        if climate {
                            HStack(spacing: unit * 0.05) {
                                temperature("INSIDE", data.inside, unit)
                                temperature("OUTSIDE", data.outside, unit)
                            }
                            if !data.condition.isEmpty { Text(data.condition) }
                        }
                        if activity {
                            if let lights = data.lights {
                                Label("\(lights) \(lights == 1 ? "light" : "lights") on", systemImage: "lightbulb.fill")
                            }
                            if scene == .home {
                                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading) {
                                    ForEach(data.rooms, id: \.self) { room in
                                        Label(room, systemImage: data.motion.contains(room) ? "figure.walk" : "lightbulb")
                                            .font(.system(size: unit * 0.021)).lineLimit(1).minimumScaleFactor(0.7)
                                    }
                                }
                            }
                        }
                    }
                    .font(.system(size: unit * 0.026))
                    .frame(maxHeight: wide ? proxy.size.height * 0.88 : proxy.size.height * 0.47)
                    .foregroundStyle(.white).shadow(radius: 6)
                    .frame(maxWidth: wide ? proxy.size.width * 0.42 : proxy.size.width * 0.86, alignment: .leading)
                    .padding(unit * 0.07)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: wide ? .leading : .bottomLeading)
                }
            }
            .overlay(Color.black.opacity(dim && !data.daylight ? 0.38 : 0))
        }
        .background(.black)
    }

    @ViewBuilder private func temperature(_ label: String, _ value: Double?, _ unit: CGFloat) -> some View {
        if let value, value.isFinite {
            VStack(alignment: .leading, spacing: 4) {
                Text(label).tracking(2).font(.system(size: unit * 0.016, weight: .semibold)).opacity(0.72)
                Text("\(value, specifier: "%.0f")°F").font(.system(size: unit * 0.045, weight: .light))
            }
        }
    }
}

private struct EarthSecurityBadge: View {
    let reading: AmbientSecurity
    let unit: CGFloat

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { tick in
            let state = reading.state(at: tick.date)
            let style = appearance(state)
            HStack(spacing: unit * 0.018) {
                Image(systemName: style.symbol)
                    .font(.system(size: unit * 0.049, weight: .semibold))
                    .foregroundStyle(style.color)
                VStack(alignment: .leading, spacing: 2) {
                    Text("SECURITY")
                        .font(.system(size: unit * 0.017, weight: .bold))
                        .tracking(2).foregroundStyle(style.color)
                    Text(state.rawValue)
                        .font(.system(size: unit * 0.048, weight: .bold, design: .rounded))
                        .lineLimit(1).minimumScaleFactor(0.72)
                }
            }
            .padding(.horizontal, unit * 0.024)
            .padding(.vertical, unit * 0.016)
            .background(.black.opacity(0.76), in: RoundedRectangle(cornerRadius: unit * 0.026))
            .overlay(RoundedRectangle(cornerRadius: unit * 0.026).stroke(style.color.opacity(0.65), lineWidth: 1.5))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Security, \(state.rawValue)")
            .accessibilityIdentifier("earth-security-status")
        }
    }

    private func appearance(_ state: AmbientSecurity.State) -> (symbol: String, color: Color) {
        switch state {
        case .armed, .home, .stay, .away: ("lock.shield.fill", .mint)
        case .disarmed: ("lock.open.fill", .cyan)
        case .alarm: ("exclamationmark.triangle.fill", Color(red: 1, green: 0.35, blue: 0.31))
        case .arming, .disarming: ("timer", .yellow)
        case .stale: ("clock.badge.exclamationmark", .orange)
        case .unknown, .unavailable: ("exclamationmark.shield", .orange)
        }
    }
}

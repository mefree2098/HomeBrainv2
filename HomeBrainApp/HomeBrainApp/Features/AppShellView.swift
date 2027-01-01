import Combine
import SwiftUI

final class DashboardChromeState: ObservableObject {
    struct ViewSummary: Identifiable, Equatable {
        let id: String
        let name: String
        let widgetCount: Int
    }

    enum Command: Equatable {
        case toggleEditing
        case save
        case addWidget
        case createView
        case renameCurrentView
        case selectView(String)
    }

    @Published var currentViewName = "Dashboard"
    @Published var currentViewID = ""
    @Published var views: [ViewSummary] = []
    @Published var widgetCount = 0
    @Published var lightsOn = 0
    @Published var showingLights = false
    @Published var isEditing = false
    @Published var isDirty = false
    @Published var isSaving = false
    @Published var canEdit = false
    @Published private(set) var commandToken = UUID()

    private var pendingCommand: Command?

    func update(
        currentViewName: String,
        currentViewID: String,
        views: [ViewSummary],
        widgetCount: Int,
        isEditing: Bool,
        isDirty: Bool,
        isSaving: Bool,
        canEdit: Bool
    ) {
        self.currentViewName = currentViewName
        self.currentViewID = currentViewID
        self.views = views
        self.widgetCount = widgetCount
        self.isEditing = isEditing
        self.isDirty = isDirty
        self.isSaving = isSaving
        self.canEdit = canEdit
    }

    func send(_ command: Command) {
        pendingCommand = command
        commandToken = UUID()
    }

    func takePendingCommand() -> Command? {
        defer { pendingCommand = nil }
        return pendingCommand
    }

    func reset() {
        lightsOn = 0
        showingLights = false
        update(
            currentViewName: "Dashboard",
            currentViewID: "",
            views: [],
            widgetCount: 0,
            isEditing: false,
            isDirty: false,
            isSaving: false,
            canEdit: false
        )
    }
}

@MainActor
final class DeviceFocusState: ObservableObject {
    struct Request: Equatable {
        let deviceID: String
        let token = UUID()
    }

    @Published private(set) var request: Request?

    func focus(_ deviceID: String) {
        request = Request(deviceID: deviceID)
    }

    func clear(token: UUID) {
        guard request?.token == token else { return }
        request = nil
    }
}

// Transient foreground changes cancel SwiftUI tasks. Start optional polling only
// after the foreground has settled; user-initiated actions remain immediate.
func waitForActiveDashboard() async -> Bool {
    do {
        try await Task.sleep(for: .milliseconds(200))
        return !Task.isCancelled
    } catch {
        return false
    }
}

struct AppShellView: View {
    let previewMode: Bool

    private struct ResourceStripMetric: Identifiable {
        enum Key: String {
            case cpu
            case gpu
            case ram
            case disk
        }

        let key: Key
        let shortLabel: String
        let icon: String
        let percent: Double
        let detected: Bool
        let telemetryAvailable: Bool

        var id: String { key.rawValue }
    }

    enum AppSection: String, CaseIterable, Identifiable {
        case dashboard
        case weather
        case senseEnergy
        case watchApp
        case rainMachine
        case dataPlatform
        case views
        case devices
        case reachy
        case photoFrames
        case rooms
        case scenes
        case workflows
        case voiceDevices
        case userProfiles
        case notifications
        case ollama
        case whisper
        case platformDeploy
        case operations
        case settings
        case ssl

        var id: String { rawValue }

        var title: String {
            switch self {
            case .dashboard: return "Dashboard"
            case .weather: return "Weather"
            case .senseEnergy: return "Sense Energy"
            case .watchApp: return "Watch App"
            case .rainMachine: return "RainMachine"
            case .dataPlatform: return "Data Platform"
            case .views: return "Views"
            case .devices: return "Devices"
            case .reachy: return "Reachy Mini"
            case .photoFrames: return "Photo Frames"
            case .rooms: return "Rooms"
            case .scenes: return "Scenes"
            case .workflows: return "Workflows"
            case .voiceDevices: return "Voice Devices"
            case .userProfiles: return "User Profiles"
            case .notifications: return "Notifications"
            case .settings: return "Settings"
            case .operations: return "Operations"
            case .platformDeploy: return "Platform Deploy"
            case .ollama: return "Ollama / LLM"
            case .whisper: return "Whisper STT"
            case .ssl: return "SSL Certificates"
            }
        }

        var chromeLabel: String {
            switch self {
            case .dashboard: return "Residence Overview"
            case .weather: return "Weather Command Deck"
            case .senseEnergy: return "Energy Command Deck"
            case .watchApp: return "Wrist Control"
            case .rainMachine: return "Irrigation Command Deck"
            case .dataPlatform: return "Telemetry Atlas"
            case .views: return "Device Dashboards"
            case .devices: return "Device Matrix"
            case .reachy: return "Reachy Mini"
            case .photoFrames: return "Photo Frames"
            case .rooms: return "Room Registry"
            case .scenes: return "Scene Sequencer"
            case .workflows: return "Workflow Studio"
            case .voiceDevices: return "Voice Nexus"
            case .userProfiles: return "Identity Profiles"
            case .notifications: return "Signal Center"
            case .settings: return "System Configuration"
            case .operations: return "Operations Center"
            case .platformDeploy: return "Deployment Bay"
            case .ollama: return "LLM Core"
            case .whisper: return "Whisper Matrix"
            case .ssl: return "Certificate Vault"
            }
        }

        var chromeKicker: String {
            switch self {
            case .dashboard: return "Live Command Deck"
            case .weather: return "Atmospheric Systems"
            case .senseEnergy: return "Power Intelligence"
            case .watchApp: return "Apple Watch"
            case .rainMachine: return "Irrigation Systems"
            case .dataPlatform: return "Historical Intelligence"
            case .views: return "Room Presets"
            case .devices: return "Hardware Orchestration"
            case .reachy: return "Reachy Mini"
            case .photoFrames: return "Home at a Glance"
            case .rooms: return "Home Topology"
            case .scenes: return "Atmosphere Control"
            case .workflows: return "Behavior Programming"
            case .voiceDevices: return "Wake Mesh"
            case .userProfiles: return "Identity Layer"
            case .notifications: return "Alert Ledger"
            case .settings: return "Control Core"
            case .operations: return "Telemetry"
            case .platformDeploy: return "Rollout Status"
            case .ollama: return "Inference Systems"
            case .whisper: return "Speech Intelligence"
            case .ssl: return "Trust Fabric"
            }
        }

        var icon: String {
            switch self {
            case .dashboard: return "house"
            case .weather: return "cloud.sun"
            case .senseEnergy: return "bolt.fill"
            case .watchApp: return "applewatch"
            case .rainMachine: return "cloud.rain"
            case .dataPlatform: return "chart.xyaxis.line"
            case .views: return "rectangle.3.group"
            case .devices: return "lightbulb"
            case .reachy: return "face.smiling"
            case .photoFrames: return "photo.on.rectangle"
            case .rooms: return "map"
            case .scenes: return "sparkles"
            case .workflows: return "point.3.connected.trianglepath.dotted"
            case .voiceDevices: return "mic"
            case .userProfiles: return "person.2"
            case .notifications: return "bell.badge"
            case .settings: return "gearshape"
            case .operations: return "waveform.path.ecg"
            case .platformDeploy: return "arrow.up.forward.app"
            case .ollama: return "brain"
            case .whisper: return "cpu"
            case .ssl: return "lock.shield"
            }
        }

        var adminOnly: Bool {
            switch self {
            case .rooms, .operations, .platformDeploy, .ssl, .photoFrames, .reachy:
                return true
            default:
                return false
            }
        }
    }

    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var uiPreview: UIPreviewStore
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.verticalSizeClass) private var verticalSizeClass

    @State private var selection: AppSection? = .dashboard
    @AppStorage("homebrain.ios.main-menu-collapsed.regular") private var isRegularSidebarCollapsed = false
    @AppStorage("homebrain.ios.main-menu-collapsed.compact") private var isCompactSidebarCollapsed = true
    @State private var isCompactSidebarVisible = false
    @State private var activeDevicesSummary = "--/--"
    @StateObject private var voiceAssistant = VoiceAssistantManager()
    @State private var resourceStripMetrics: [ResourceStripMetric] = defaultResourceStripMetrics()
    @State private var resourceStripLoading = true
    @State private var resourceStripRefreshing = false
    @State private var systemStatusRefreshCount = 0
    @State private var previewVoiceEnabled = false
    @State private var containerWidth: CGFloat = 0
    @State private var ambientPreview = false
    @StateObject private var dashboardChrome = DashboardChromeState()
    @StateObject private var deviceFocusState = DeviceFocusState()
    @StateObject private var notificationTray = NotificationTrayStore()
    @State private var isNotificationTrayOpen = false
    @State private var isManagingInstances = false
    @State private var presentedDashboardDeviceID: String?
    @State private var detailRefreshGeneration = 0
    @AppStorage("homebrain.ios.theme-mode") private var themeModeRaw = HBThemeMode.system.rawValue

    private var isCompact: Bool { horizontalSizeClass == .compact }
    private var isCompactHeight: Bool { verticalSizeClass == .compact }
    private var usesSidebarDrawer: Bool { isCompact || containerWidth < 980 }
    private var usesCondensedRegularTopBar: Bool { !usesSidebarDrawer && containerWidth < 1220 }
    private var usesPortraitPhoneTopBar: Bool { isCompact && !isCompactHeight }
    private var showsTopBarResourceStrip: Bool { !usesPortraitPhoneTopBar }
    private var topBarHeight: CGFloat {
        if isCompactHeight {
            return 60
        }
        if isCompact {
            return 78
        }
        return usesCondensedRegularTopBar || usesSidebarDrawer ? 82 : 86
    }
    private var shellPadding: CGFloat { isCompactHeight ? 8 : (isCompact ? 12 : 14) }
    private var chromeButtonSide: CGFloat { isCompactHeight ? 38 : 42 }
    private var compactTopBarClearance: CGFloat { 0 }
    private var topBarBottomSpacing: CGFloat {
        if isCompactHeight {
            return 6
        }
        if usesSidebarDrawer {
            return 10
        }
        return 12
    }
    private var isSidebarCollapsed: Bool { usesSidebarDrawer ? isCompactSidebarCollapsed : isRegularSidebarCollapsed }
    private var sidebarWidth: CGFloat {
        if usesSidebarDrawer {
            if isSidebarCollapsed {
                return isCompact ? 76 : 84
            }
            let maxWidth = max(232, containerWidth - (shellPadding * 2) - 18)
            let preferredWidth = isCompact ? min(max(containerWidth * 0.78, 248), 300) : 256
            return min(preferredWidth, maxWidth)
        }
        return isSidebarCollapsed ? 78 : 240
    }
    private var currentSection: AppSection { selection ?? visibleSections.first ?? .dashboard }
    private var voiceEnabled: Bool { previewMode ? previewVoiceEnabled : voiceAssistant.isEnabled }
    private var voiceProcessing: Bool { previewMode ? false : voiceAssistant.isProcessing }
    private var useCondensedChromeControls: Bool { usesSidebarDrawer || usesCondensedRegularTopBar }
    private var topBarStatusBadgeText: String? { nil }
    private var shellVoiceTitle: String {
        voiceEnabled ? "Voice Commands Armed" : "Voice Commands Offline"
    }
    private var shellVoiceDescription: String {
        if previewMode {
            return voiceEnabled
            ? "Say \"Hey Anna\" or \"Henry\" to orchestrate rooms, scenes, and workflows from a single command surface."
            : "Enable the wake mesh to arm hands-free room, scene, and workflow control."
        }
        return voiceAssistant.statusText
    }
    private var shellVoiceSupplementaryText: String {
        previewMode ? "Wake words: Hey Anna, Henry" : "Wake words: \(voiceAssistant.wakeWordsSummary)"
    }
    private var resourceStripCondensedMaxWidth: CGFloat {
        if isCompact {
            return 164
        }
        if usesSidebarDrawer {
            return containerWidth < 860 ? 304 : 320
        }
        return 310
    }
    private var showsDashboardChrome: Bool { currentSection == .dashboard }
    private var dashboardChromeStatusText: String {
        if dashboardChrome.isSaving {
            return "Saving layout..."
        }
        if dashboardChrome.isEditing {
            return dashboardChrome.isDirty ? "Unsaved changes" : "Edit mode"
        }
        return "\(dashboardChrome.widgetCount) widgets"
    }
    private struct SystemStatusRefresh: Equatable {
        let manual: Int
        let recovery: Int
    }

    private var systemStatusRefresh: SystemStatusRefresh? {
        guard !previewMode, session.isAuthenticated, scenePhase == .active else { return nil }
        return SystemStatusRefresh(manual: systemStatusRefreshCount, recovery: session.backendRecoveryGeneration)
    }

    private var overflowNeedsSystemStatusMenu: Bool { !showsTopBarResourceStrip }

    init(previewMode: Bool = false) {
        self.previewMode = previewMode
    }

    private var visibleSections: [AppSection] {
        if previewMode {
            return AppSection.allCases
        }
        if session.currentUser?.isReviewSandbox == true {
            return [
                .dashboard,
                .weather,
                .watchApp,
                .devices,
                .rooms,
                .scenes,
                .workflows,
                .notifications,
                .settings
            ]
        }
        return AppSection.allCases.filter { !($0.adminOnly && session.currentUser?.role != "admin") }
    }

    private func setSidebarCollapsed(_ collapsed: Bool) {
        if isCompact {
            isCompactSidebarCollapsed = collapsed
        } else {
            isRegularSidebarCollapsed = collapsed
        }
    }

    private func toggleSidebarCollapsed() {
        withAnimation(.easeInOut(duration: 0.25)) {
            setSidebarCollapsed(!isSidebarCollapsed)
        }
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .top) {
                HBPageBackground()
                    .ignoresSafeArea()

                responsiveShell
                .padding(.top, topBarHeight + topBarBottomSpacing + compactTopBarClearance)

                topBar
                    .dynamicTypeSize(.large)
                    .padding(.top, compactTopBarClearance)
                    .frame(height: topBarHeight + compactTopBarClearance, alignment: .bottom)
                    .frame(maxWidth: .infinity, alignment: .bottom)
                    .zIndex(2)
            }
            .onAppear {
                syncNavigationPresentation(for: proxy.size.width)
            }
            .onChange(of: proxy.size.width) { _, newWidth in
                syncNavigationPresentation(for: newWidth)
            }
        }
        .modifier(AmbientHost(eligible: showsDashboardChrome && !dashboardChrome.isEditing && !dashboardChrome.showingLights && !(usesSidebarDrawer && isCompactSidebarVisible), sandbox: previewMode, preview: $ambientPreview))
        .tint(HBPalette.accentBlue)
        .onAppear {
            syncSelectionWithVisibleSections()
            if previewMode {
                selection = uiPreview.selectedSection
                activeDevicesSummary = "75/225"
                resourceStripMetrics = previewResourceStripMetrics()
                resourceStripLoading = false
                resourceStripRefreshing = false
                isRegularSidebarCollapsed = false
            } else {
                voiceAssistant.bind(sessionStore: session)
                notificationTray.bind(sessionStore: session)
            }
            isCompactSidebarVisible = false
        }
        .onChange(of: selection) { _, newValue in
            if previewMode, let newValue {
                uiPreview.updateSection(newValue)
            }
            if newValue != .dashboard {
                dashboardChrome.reset()
            }
        }
        .onChange(of: horizontalSizeClass) { _, sizeClass in
            withAnimation(.easeInOut(duration: 0.25)) {
                isCompactSidebarVisible = sizeClass == .compact ? false : !usesSidebarDrawer
            }
        }
        .onChange(of: session.currentUser?.role) { _, _ in
            if !previewMode {
                syncSelectionWithVisibleSections()
            }
        }
        .onChange(of: session.isAuthenticated) { _, isAuthenticated in
            if !previewMode {
            if !isAuthenticated {
                voiceAssistant.stop()
                notificationTray.clear()
            } else {
                voiceAssistant.bind(sessionStore: session)
                notificationTray.bind(sessionStore: session)
            }
            }
        }
        .onChange(of: session.backendRecoveryGeneration) { _, generation in
            guard !previewMode, generation > 0 else {
                return
            }

            if shouldReloadActiveSectionAfterBackendRecovery {
                detailRefreshGeneration = generation
            }

            if session.isAuthenticated {
                voiceAssistant.bind(sessionStore: session)
            }
        }
        .task(id: overflowNeedsSystemStatusMenu ? systemStatusRefresh : nil) {
            guard overflowNeedsSystemStatusMenu, systemStatusRefresh != nil, await waitForActiveDashboard() else { return }
            await refreshHeaderSummary()
        }
        .task(id: systemStatusRefresh) {
            if previewMode {
                resourceStripMetrics = previewResourceStripMetrics()
                resourceStripLoading = false
                resourceStripRefreshing = false
            } else if session.isAuthenticated {
                guard scenePhase == .active, await waitForActiveDashboard() else { return }
                await runResourceStripLoop()
            } else {
                resourceStripMetrics = Self.defaultResourceStripMetrics()
                resourceStripLoading = false
                resourceStripRefreshing = false
            }
        }
        .task(id: "\(session.currentUser?.id ?? "guest")-\(session.isAuthenticated && scenePhase == .active)") {
            guard !previewMode, session.isAuthenticated else {
                notificationTray.clear()
                return
            }
            guard scenePhase == .active, await waitForActiveDashboard() else { return }
            notificationTray.bind(sessionStore: session)
            await runNotificationTrayLoop()
        }
        .sheet(isPresented: Binding(
            get: { presentedDashboardDeviceID != nil },
            set: { isPresented in
                if !isPresented {
                    presentedDashboardDeviceID = nil
                }
            }
        )) {
            if let deviceID = presentedDashboardDeviceID {
                DevicesView(
                    previewMode: previewMode,
                    embeddedFocusDeviceID: deviceID,
                    onClose: { presentedDashboardDeviceID = nil }
                )
                .environmentObject(deviceFocusState)
                .presentationDragIndicator(.visible)
                .presentationDetents([.large])
            }
        }
        .sheet(isPresented: $isManagingInstances) {
            HomeBrainInstancesView()
                .environmentObject(session)
        }
    }

    private var responsiveShell: some View {
        ZStack(alignment: .leading) {
            HStack(spacing: usesSidebarDrawer ? 0 : shellPadding) {
                sidebar
                    .frame(width: usesSidebarDrawer ? 0 : sidebarWidth)
                    .opacity(usesSidebarDrawer ? 0 : 1)
                    .clipped()
                    .allowsHitTesting(!usesSidebarDrawer)
                    .accessibilityHidden(usesSidebarDrawer)

                detailStack
                    .padding(.horizontal, usesSidebarDrawer ? shellPadding : 0)
            }
            .padding(.horizontal, usesSidebarDrawer ? 0 : shellPadding)

            if usesSidebarDrawer && isCompactSidebarVisible {
                HBPalette.pageBottom.opacity(isSidebarCollapsed ? 0.12 : 0.20)
                    .onTapGesture {
                        withAnimation(.easeInOut(duration: 0.25)) {
                            isCompactSidebarVisible = false
                        }
                    }
                    .transition(.opacity)

                sidebar
                    .frame(width: sidebarWidth)
                    .padding(.leading, shellPadding)
                    .padding(.bottom, shellPadding)
                    .transition(.move(edge: .leading).combined(with: .opacity))
            }
        }
        .padding(.bottom, shellPadding)
        .animation(.easeInOut(duration: 0.25), value: isCompactSidebarVisible)
        .animation(.easeInOut(duration: 0.25), value: sidebarWidth)
    }

    private var topBar: some View {
        ZStack {
            HBGlassBackground(cornerRadius: isCompactHeight ? 24 : 30, variant: .chrome)

            Group {
                if isCompact {
                    compactTopBarContent
                } else {
                    singleLineTopBarContent
                }
            }
        }
        .frame(height: topBarHeight - (isCompactHeight ? 12 : 14))
        .padding(.horizontal, shellPadding)
    }

    @ViewBuilder
    private var tabletDashboardControls: some View {
        if UIDevice.current.userInterfaceIdiom == .pad {
            if showsDashboardChrome {
                DashboardLightsButton(count: dashboardChrome.lightsOn, side: chromeButtonSide) {
                    dashboardChrome.showingLights = true
                }
            }
            AmbientMenu(preview: $ambientPreview, dashboard: showsDashboardChrome)
        }
    }

    private var compactTopBarContent: some View {
        Group {
            if usesPortraitPhoneTopBar {
                portraitPhoneTopBarContent
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: isCompactHeight ? 8 : 10) {
                        compactMenuButton
                        chromeBrandCluster(compact: true)
                        if showsDashboardChrome {
                            dashboardViewMenu(compact: true)
                        }
                        if showsTopBarResourceStrip {
                            resourceUtilizationStrip
                        }
                dashboardTopBarControls(compact: true)
                voiceToggleButton(compact: true)
                HBThemeToggleMenu()
                tabletDashboardControls
                notificationBellButton
                chromeIconButton(systemImage: "gearshape") {
                    selection = .settings
                }
                        if previewMode {
                            chromeIconButton(systemImage: "rectangle.portrait.and.arrow.right") {
                                exitShell()
                            }
                        } else {
                            HomeBrainInstanceSwitcherButton(compact: true) {
                                isManagingInstances = true
                            }
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, isCompactHeight ? 8 : 10)
                }
            }
        }
    }

    private var singleLineTopBarContent: some View {
        let compactDashboard = showsDashboardChrome && usesCondensedRegularTopBar
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: compactDashboard ? 5 : (useCondensedChromeControls ? 6 : 10)) {
                if usesSidebarDrawer {
                    drawerToggleButton
                }

                chromeBrandCluster(compact: true)
                    .frame(width: compactDashboard ? 192 : nil, alignment: .leading)
                if showsDashboardChrome {
                    dashboardViewMenu(compact: compactDashboard)
                        .frame(width: compactDashboard ? 144 : nil, alignment: .leading)
                }
                Spacer(minLength: 0)
                if showsTopBarResourceStrip {
                    resourceUtilizationStrip
                }
            dashboardTopBarControls(compact: useCondensedChromeControls)
            voiceToggleButton(compact: useCondensedChromeControls)
            HBThemeToggleMenu()
            tabletDashboardControls
            notificationBellButton
                .frame(width: compactDashboard ? chromeButtonSide + 16 : nil)
            chromeIconButton(systemImage: "gearshape") {
                selection = .settings
            }
                if previewMode {
                    chromeIconButton(systemImage: "rectangle.portrait.and.arrow.right") {
                        exitShell()
                    }
                } else {
                    HomeBrainInstanceSwitcherButton(compact: true) {
                        isManagingInstances = true
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)

            HStack(spacing: 8) {
                if usesSidebarDrawer {
                    drawerToggleButton
                }

                chromeBrandCluster(compact: true)
                if showsDashboardChrome {
                    dashboardViewMenu(compact: true)
                }
                Spacer(minLength: 0)
                if showsTopBarResourceStrip {
                    resourceUtilizationStrip
                }
                dashboardTopBarControls(compact: true)
                tabletDashboardControls
                notificationBellButton
                    chromeOverflowMenu
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)

            HStack(spacing: 8) {
                if usesSidebarDrawer {
                    drawerToggleButton
                }

                chromeBrandCluster(compact: true, ultraCompact: true)
                Spacer(minLength: 0)
                if showsDashboardChrome {
                    dashboardViewMenu(compact: true, ultraCompact: true)
                }
                if showsDashboardChrome {
                    chromeIconButton(
                        systemImage: "square.grid.3x3",
                        isActive: dashboardChrome.isEditing,
                        isDisabled: !dashboardChrome.canEdit
                    ) {
                        dashboardChrome.send(.toggleEditing)
                    }
                }
                tabletDashboardControls
                notificationBellButton
                chromeOverflowMenu
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
        }
    }

    private var portraitPhoneTopBarContent: some View {
        HStack(spacing: 8) {
            compactMenuButton
            chromeBrandCluster(compact: true, ultraCompact: true)
            Spacer(minLength: 0)
            if showsDashboardChrome {
                chromeIconButton(
                    systemImage: "square.grid.3x3",
                    isActive: dashboardChrome.isEditing,
                    isDisabled: !dashboardChrome.canEdit
                ) {
                    dashboardChrome.send(.toggleEditing)
                }
            }
            tabletDashboardControls
            notificationBellButton
            chromeOverflowMenu
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private var drawerToggleButton: some View {
        Button {
            withAnimation(.easeInOut(duration: 0.25)) {
                isCompactSidebarVisible.toggle()
            }
        } label: {
            if useCondensedChromeControls {
                Image(systemName: isCompactSidebarVisible ? "xmark" : "sidebar.left")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .frame(width: chromeButtonSide, height: chromeButtonSide)
            } else {
                Label(isCompactSidebarVisible ? "Close" : "Menu", systemImage: isCompactSidebarVisible ? "xmark" : "sidebar.left")
                    .font(HBTypography.body(size: 14, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(minHeight: 38)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isCompactSidebarVisible ? "Close main menu" : "Open main menu")
    }

    private var chromeOverflowMenu: some View {
        Menu {
            Menu {
                ForEach(visibleSections) { section in
                    Button {
                        selectSection(section)
                    } label: {
                        Label(
                            section.title,
                            systemImage: selection == section ? "checkmark" : section.icon
                        )
                    }
                }
            } label: {
                Label("Open Section", systemImage: "square.grid.2x2")
            }

            if overflowNeedsSystemStatusMenu {
                Menu {
                    overflowStatusItem(
                        title: "Active Devices",
                        value: activeDevicesSummary,
                        systemImage: "lightbulb"
                    )

                    ForEach(resourceStripMetrics) { metric in
                        overflowStatusItem(
                            title: metric.shortLabel,
                            value: overflowMetricValue(for: metric),
                            systemImage: metric.icon
                        )
                    }

                    Divider()

                    Button {
                        systemStatusRefreshCount += 1
                    } label: {
                        Label("Refresh System Status", systemImage: "arrow.clockwise")
                    }
                } label: {
                    Label("System Status", systemImage: "waveform.path.ecg")
                }
            }

            Divider()

            if showsDashboardChrome {
                Menu {
                    ForEach(dashboardChrome.views) { view in
                        Button {
                            dashboardChrome.send(.selectView(view.id))
                        } label: {
                            if view.id == dashboardChrome.currentViewID {
                                Label("\(view.name) • \(view.widgetCount)", systemImage: "checkmark")
                            } else {
                                Text("\(view.name) • \(view.widgetCount)")
                            }
                        }
                    }
                } label: {
                    Label("Switch Dashboard", systemImage: "rectangle.3.group")
                }

                Button {
                    dashboardChrome.send(.toggleEditing)
                } label: {
                    Label(
                        dashboardChrome.isEditing ? "Exit Layout Editing" : "Edit Layout",
                        systemImage: dashboardChrome.isEditing ? "checkmark.circle" : "square.grid.3x3"
                    )
                }
                .disabled(!dashboardChrome.canEdit)

                if dashboardChrome.isEditing {
                    Button {
                        dashboardChrome.send(.createView)
                    } label: {
                        Label("Create View", systemImage: "rectangle.badge.plus")
                    }
                    .disabled(!dashboardChrome.canEdit)

                    Button {
                        dashboardChrome.send(.renameCurrentView)
                    } label: {
                        Label("Rename Current View", systemImage: "pencil")
                    }
                    .disabled(!dashboardChrome.canEdit || dashboardChrome.currentViewID.isEmpty)

                    Button {
                        dashboardChrome.send(.addWidget)
                    } label: {
                        Label("Add Widget", systemImage: "plus")
                    }
                    .disabled(!dashboardChrome.canEdit)

                    Button {
                        dashboardChrome.send(.save)
                    } label: {
                        Label("Save Layout", systemImage: "square.and.arrow.down")
                    }
                    .disabled(!dashboardChrome.canEdit || !dashboardChrome.isDirty || dashboardChrome.isSaving)
                }
            }

            Button {
                toggleVoiceCommands()
            } label: {
                Label(
                    voiceEnabled ? "Turn Voice Commands Off" : "Turn Voice Commands On",
                    systemImage: voiceEnabled ? "mic.slash" : "mic.fill"
                )
            }

            Picker("Appearance", selection: $themeModeRaw) {
                ForEach(HBThemeMode.allCases) { mode in
                    Label(mode.title, systemImage: mode.symbol)
                        .tag(mode.rawValue)
                }
            }

            Button {
                selection = .settings
            } label: {
                Label("Settings", systemImage: "gearshape")
            }

            if !previewMode {
                Menu {
                    ForEach(session.savedInstances) { instance in
                        Button {
                            session.switchInstance(to: instance.id)
                        } label: {
                            Label(
                                instance.displayName,
                                systemImage: instance.id == session.activeInstanceID ? "checkmark.circle.fill" : "house"
                            )
                        }
                        .disabled(instance.id == session.activeInstanceID)
                    }

                    Divider()

                    Button {
                        session.beginAddingInstance()
                    } label: {
                        Label("Add HomeBrain", systemImage: "plus.circle")
                    }

                    Button {
                        isManagingInstances = true
                    } label: {
                        Label("Manage HomeBrains", systemImage: "slider.horizontal.3")
                    }
                } label: {
                    Label("Switch HomeBrain", systemImage: "rectangle.2.swap")
                }
            }

            Button {
                exitShell()
            } label: {
                Label(
                    previewMode ? "Exit Preview" : "Sign Out of \(session.activeInstance?.displayName ?? "HomeBrain")",
                    systemImage: "rectangle.portrait.and.arrow.right"
                )
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
                .frame(width: chromeButtonSide, height: chromeButtonSide)
                .background(HBGlassBackground(cornerRadius: 14, variant: .panel))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("More")
    }

    private func overflowStatusItem(
        title: String,
        value: String,
        systemImage: String
    ) -> some View {
        Button {} label: {
            Label("\(title): \(value)", systemImage: systemImage)
        }
        .disabled(true)
    }

    private func overflowMetricValue(for metric: ResourceStripMetric) -> String {
        if metric.telemetryAvailable {
            return "\(Int(metric.percent.rounded()))%"
        }
        return metric.detected ? "Detected" : "Unavailable"
    }

    private func chromeBrandCluster(compact: Bool, ultraCompact: Bool = false) -> some View {
        let subtitle = ultraCompact && showsDashboardChrome
            ? dashboardChrome.currentViewName
            : currentSection.title

        return HStack(spacing: compact ? 8 : 10) {
            Image("HomeBrainBrandIcon")
                .resizable()
                .scaledToFit()
                .frame(width: ultraCompact ? 20 : (compact ? 22 : 28), height: ultraCompact ? 20 : (compact ? 22 : 28))

            VStack(alignment: .leading, spacing: compact ? 1 : 2) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(previewMode ? "HomeBrain" : (session.activeInstance?.displayName ?? "HomeBrain"))
                        .font(HBTypography.display(size: ultraCompact ? 13 : (compact ? 14 : 17), weight: .bold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)

                    if !ultraCompact {
                        Text("OS")
                            .font(HBTypography.display(size: 8, weight: .bold))
                            .textCase(.uppercase)
                            .tracking(2.0)
                            .baselineOffset(compact ? 3 : 4)
                            .foregroundStyle(HBPalette.textMuted)
                    }
                }

                Text(subtitle)
                    .font(HBTypography.body(size: ultraCompact ? 11 : (compact ? 12 : 14), weight: .semibold))
                    .foregroundStyle(HBPalette.textSecondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .frame(
            minWidth: ultraCompact ? 0 : (usesPortraitPhoneTopBar ? 132 : (isCompact ? 152 : (compact ? 178 : 208))),
            maxWidth: ultraCompact ? (usesPortraitPhoneTopBar ? 190 : 158) : .infinity,
            alignment: .leading
        )
        .layoutPriority(2)
    }

    private func dashboardViewMenu(compact: Bool, ultraCompact: Bool = false) -> some View {
        Menu {
            ForEach(dashboardChrome.views) { view in
                Button {
                    dashboardChrome.send(.selectView(view.id))
                } label: {
                    if view.id == dashboardChrome.currentViewID {
                        Label("\(view.name) • \(view.widgetCount)", systemImage: "checkmark")
                    } else {
                        Text("\(view.name) • \(view.widgetCount)")
                    }
                }
            }
        } label: {
            HStack(spacing: compact ? 6 : 8) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(dashboardChrome.currentViewName)
                            .font(HBTypography.body(size: ultraCompact ? 12 : (compact ? 13 : 14), weight: .semibold))
                            .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(1)

                        Text(dashboardChromeStatusText)
                            .font(HBTypography.display(size: ultraCompact ? 9 : (compact ? 10 : 11), weight: .bold))
                            .foregroundStyle(dashboardChrome.isDirty ? HBPalette.accentOrange : HBPalette.textMuted)
                        .textCase(.uppercase)
                        .tracking(1.2)
                        .lineLimit(1)
                }

                Image(systemName: "chevron.down")
                    .font(.system(size: compact ? 10 : 11, weight: .bold))
                    .foregroundStyle(HBPalette.textMuted)
            }
            .frame(minWidth: ultraCompact ? 88 : (compact ? 128 : 156), maxWidth: ultraCompact ? 136 : .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func dashboardTopBarControls(compact: Bool) -> some View {
        if showsDashboardChrome {
            HStack(spacing: compact ? 8 : 10) {
                if dashboardChrome.isEditing {
                    chromeIconButton(
                        systemImage: "rectangle.badge.plus",
                        isDisabled: !dashboardChrome.canEdit
                    ) {
                        dashboardChrome.send(.createView)
                    }

                    chromeIconButton(
                        systemImage: "pencil",
                        isDisabled: !dashboardChrome.canEdit || dashboardChrome.currentViewID.isEmpty
                    ) {
                        dashboardChrome.send(.renameCurrentView)
                    }

                    chromeIconButton(
                        systemImage: "plus",
                        isDisabled: !dashboardChrome.canEdit
                    ) {
                        dashboardChrome.send(.addWidget)
                    }

                    chromeIconButton(
                        systemImage: "square.and.arrow.down",
                        isDisabled: !dashboardChrome.canEdit || !dashboardChrome.isDirty || dashboardChrome.isSaving
                    ) {
                        dashboardChrome.send(.save)
                    }
                }

                chromeIconButton(
                    systemImage: "square.grid.3x3",
                    isActive: dashboardChrome.isEditing,
                    isDisabled: !dashboardChrome.canEdit
                ) {
                    dashboardChrome.send(.toggleEditing)
                }
            }
        }
    }

    private func chromeSectionCluster(compact: Bool) -> some View {
        HStack(spacing: compact ? 8 : 10) {
            Circle()
                .fill(HBPalette.accentGreen)
                .frame(width: compact ? 10 : 12, height: compact ? 10 : 12)

            VStack(alignment: .leading, spacing: compact ? 1 : 3) {
                if !compact {
                    Text(currentSection.chromeKicker)
                        .font(HBTypography.display(size: 10, weight: .bold))
                        .textCase(.uppercase)
                        .tracking(2.8)
                        .foregroundStyle(HBPalette.textMuted)
                }

                Text(compact ? currentSection.title : currentSection.chromeLabel)
                    .font(HBTypography.display(size: compact ? 14 : 17, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.78)
            }
        }
        .padding(.horizontal, compact ? 10 : 14)
        .padding(.vertical, compact ? 7 : 10)
        .background(HBGlassBackground(cornerRadius: 22, variant: .panel))
        .layoutPriority(1)
    }

    private func voiceToggleButton(compact: Bool) -> some View {
        Button {
            toggleVoiceCommands()
        } label: {
            if compact {
                Label(
                    voiceEnabled
                    ? (voiceProcessing ? "Processing" : "Voice On")
                    : "Voice Off",
                    systemImage: voiceEnabled ? "mic.fill" : "mic.slash"
                )
                .labelStyle(.iconOnly)
                .font(HBTypography.body(size: 14, weight: .semibold))
            } else {
                Label(
                    voiceEnabled
                    ? (voiceProcessing ? "Processing" : "Voice On")
                    : "Voice Off",
                    systemImage: voiceEnabled ? "mic.fill" : "mic.slash"
                )
                .labelStyle(.titleAndIcon)
                .font(HBTypography.body(size: 15, weight: .semibold))
            }
        }
        .buttonStyle(HBSecondaryButtonStyle(compact: compact))
    }

    private func toggleVoiceCommands() {
        if previewMode {
            previewVoiceEnabled.toggle()
        } else {
            Task { await voiceAssistant.toggle() }
        }
    }

    private var resourceUtilizationStrip: some View {
        let metrics = resourceStripMetricsForChrome

        return resourceUtilizationStripContent(metrics: metrics, compact: true)
            .frame(maxWidth: resourceStripMaxWidth(for: metrics), alignment: .leading)
            .fixedSize(horizontal: true, vertical: false)
    }

    private var resourceStripMetricsForChrome: [ResourceStripMetric] {
        if isCompact && !isCompactHeight {
            return resourceStripMetrics.filter { $0.key == .cpu || $0.key == .ram }
        }

        if isCompactHeight {
            return resourceStripMetrics
        }

        if usesSidebarDrawer || useCondensedChromeControls {
            return resourceStripMetrics.filter { $0.key != .gpu }
        }

        return resourceStripMetrics
    }

    private func resourceStripMaxWidth(for metrics: [ResourceStripMetric]) -> CGFloat {
        if metrics.count <= 2 {
            return 150
        }

        if metrics.count == 3 {
            return resourceStripCondensedMaxWidth
        }

        return 310
    }

    private func resourceUtilizationStripContent(metrics: [ResourceStripMetric], compact: Bool = false) -> some View {
        HStack(spacing: compact ? 8 : 10) {
            ForEach(Array(metrics.enumerated()), id: \.element.id) { index, metric in
                resourceMetricChip(metric, compact: compact)

                if index < metrics.count - 1 {
                    Capsule()
                        .fill(HBPalette.divider.opacity(0.8))
                        .frame(width: 1, height: compact ? 26 : 30)
                }
            }

            HStack(spacing: 5) {
                Circle()
                    .fill(Color.green.opacity((resourceStripLoading || resourceStripRefreshing) ? 0.6 : 0.95))
                    .frame(width: compact ? 5 : 6, height: compact ? 5 : 6)
                if !compact {
                    Text("Live")
                        .font(HBTypography.body(size: 10, weight: .semibold))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            }
            .padding(.horizontal, compact ? 4 : 6)
        }
    }

    private func resourceMetricChip(_ metric: ResourceStripMetric, compact: Bool = false) -> some View {
        let barColors = resourceBarGradient(for: metric.percent)
        let percentLabel = metric.telemetryAvailable ? "\(Int(metric.percent.rounded()))%" : (metric.detected ? "DET" : "N/A")
        let barWidth: CGFloat = compact ? 30 : 36
        let fillRatio = CGFloat(metric.telemetryAvailable ? min(max(metric.percent, 0), 100) / 100 : 0)

        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 2) {
                Text(metric.shortLabel)
                    .font(HBTypography.display(size: compact ? 8 : 9, weight: .bold))
                    .foregroundStyle(HBPalette.textSecondary)

                Spacer(minLength: 2)

                Image(systemName: metric.icon)
                    .font(.system(size: compact ? 8 : 9, weight: .bold))
                    .foregroundStyle(HBPalette.textSecondary)
            }

            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(HBPalette.panelStroke.opacity(0.55))

                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: barColors,
                            startPoint: .leading,
                            endPoint: .trailing
                        )
                    )
                    .frame(width: barWidth * fillRatio)
            }
            .frame(width: barWidth, height: 5)

            HStack {
                Spacer(minLength: 0)
                Text(percentLabel)
                    .font(HBTypography.display(size: compact ? 9 : 10, weight: .bold))
                    .foregroundStyle(metric.telemetryAvailable ? resourceValueColor(for: metric.percent) : HBPalette.textSecondary)
            }
        }
        .frame(width: compact ? 50 : 60)
        .padding(.horizontal, compact ? 5 : 6)
        .padding(.vertical, compact ? 4 : 5)
    }

    private func chromeIconButton(
        systemImage: String,
        isActive: Bool = false,
        isDisabled: Bool = false,
        action: @escaping () -> Void = {}
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(isDisabled ? HBPalette.textMuted : (isActive ? Color.white : HBPalette.textPrimary))
                .frame(width: chromeButtonSide, height: chromeButtonSide)
                .background(
                    Group {
                        if isActive {
                            Circle()
                                .fill(
                                    LinearGradient(
                                        colors: [HBPalette.accentBlue.opacity(0.98), HBPalette.accentPurple.opacity(0.9)],
                                        startPoint: .topLeading,
                                        endPoint: .bottomTrailing
                                    )
                                )
                                .overlay(
                                    Circle()
                                        .stroke(HBPalette.panelStrokeStrong.opacity(0.72), lineWidth: 1)
                                )
                        } else {
                            HBGlassBackground(cornerRadius: 14, variant: .panelSoft)
                                .opacity(isDisabled ? 0.54 : 1)
                        }
                    }
                )
        }
        .buttonStyle(.plain)
        .disabled(isDisabled)
    }

    private var notificationBellButton: some View {
        Button {
            isNotificationTrayOpen.toggle()
        } label: {
            ZStack {
                Image(systemName: notificationTray.counts.total > 0 ? "bell.badge.fill" : "bell")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .frame(width: chromeButtonSide, height: chromeButtonSide)
                    .background(HBGlassBackground(cornerRadius: 14, variant: .panelSoft))

                notificationCountBadges
            }
        }
        .buttonStyle(.plain)
        .popover(isPresented: $isNotificationTrayOpen, attachmentAnchor: .point(.bottom), arrowEdge: .top) {
            notificationTrayPopover
                .task {
                    guard !previewMode else { return }
                    await notificationTray.refresh()
                }
                .frame(width: 340)
                .padding(16)
        }
        .accessibilityLabel("Notifications")
    }

    @ViewBuilder
    private var notificationCountBadges: some View {
        if notificationTray.counts.securityCritical > 0 {
            notificationBadge(
                value: notificationTray.counts.securityCritical,
                color: HBPalette.accentRed,
                alignment: .topTrailing
            )
        }

        if notificationTray.counts.normal > 0 {
            notificationBadge(
                value: notificationTray.counts.normal,
                color: HBPalette.accentOrange,
                alignment: .bottomTrailing
            )
        }
    }

    private func notificationBadge(value: Int, color: Color, alignment: Alignment) -> some View {
        Text(value > 99 ? "99+" : "\(value)")
            .font(HBTypography.body(size: 10, weight: .bold))
            .foregroundStyle(color)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(
                Capsule()
                    .fill(HBPalette.chrome.opacity(0.96))
                    .overlay(Capsule().stroke(color.opacity(0.48), lineWidth: 1))
            )
            .frame(width: chromeButtonSide + 16, height: chromeButtonSide + 12, alignment: alignment)
    }

    private var notificationTrayPopover: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Notifications")
                    .font(HBTypography.body(size: 17, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                Spacer()
                Button {
                    isNotificationTrayOpen = false
                    selection = .notifications
                } label: {
                    Text("Open")
                        .font(HBTypography.body(size: 13, weight: .semibold))
                }
                .buttonStyle(.plain)
            }

            if let error = notificationTray.errorMessage, !error.isEmpty {
                Text(error)
                    .font(HBTypography.body(size: 13))
                    .foregroundStyle(HBPalette.accentRed)
            } else if notificationTray.recentItems.isEmpty {
                Text("No unread notifications")
                    .font(HBTypography.body(size: 13))
                    .foregroundStyle(HBPalette.textSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 16)
            } else {
                ScrollView(.vertical, showsIndicators: true) {
                    VStack(spacing: 8) {
                    ForEach(notificationTray.recentItems) { item in
                        Button {
                            isNotificationTrayOpen = false
                            selection = .notifications
                        } label: {
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: item.isSecurityCritical ? "shield.lefthalf.filled" : "bell")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(item.isSecurityCritical ? HBPalette.accentRed : HBPalette.accentOrange)
                                    .frame(width: 20)

                                VStack(alignment: .leading, spacing: 3) {
                                    Text(item.title)
                                        .font(HBTypography.body(size: 13, weight: .semibold))
                                        .foregroundStyle(HBPalette.textPrimary)
                                        .lineLimit(1)
                                    Text(item.message)
                                        .font(HBTypography.body(size: 12))
                                        .foregroundStyle(HBPalette.textSecondary)
                                        .lineLimit(2)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(10)
                            .background(HBGlassBackground(cornerRadius: 12, variant: .panelSoft))
                        }
                        .buttonStyle(.plain)
                        }
                    }
                }
                .frame(maxHeight: 320)
            }
        }
    }

    private var compactMenuButton: some View {
        Button {
            withAnimation(.easeInOut(duration: 0.25)) {
                isCompactSidebarVisible.toggle()
            }
        } label: {
            Image(systemName: isCompactSidebarVisible ? "xmark" : "line.3.horizontal")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
                .frame(width: chromeButtonSide, height: chromeButtonSide)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isCompactSidebarVisible ? "Close main menu" : "Open main menu")
    }

    private func syncNavigationPresentation(for width: CGFloat) {
        containerWidth = width

        let shouldUseDrawer = isCompact || width < 980
        if shouldUseDrawer {
            if !isCompact {
                isCompactSidebarCollapsed = false
            }
            isCompactSidebarVisible = false
        } else {
            isCompactSidebarVisible = false
        }
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                if !isSidebarCollapsed {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Nav Core")
                                .font(HBTypography.display(size: 11, weight: .bold))
                                .foregroundStyle(HBPalette.textMuted)
                            .textCase(.uppercase)
                            .tracking(2.8)
                            Text(previewMode ? "Residence Systems" : (session.activeInstance?.displayName ?? "Residence Systems"))
                                .font(HBTypography.display(size: 18, weight: .bold))
                                .foregroundStyle(HBPalette.textPrimary)
                    }
                }

                Spacer(minLength: 0)

                Button {
                    toggleSidebarCollapsed()
                } label: {
                    Image(systemName: isSidebarCollapsed ? "chevron.right" : "chevron.left")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .frame(width: 38, height: 38)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isSidebarCollapsed ? "Expand main menu" : "Collapse main menu")
            }

            Rectangle()
                .fill(HBPalette.divider.opacity(0.7))
                .frame(height: 1)

            ScrollView(showsIndicators: false) {
                LazyVStack(spacing: 10) {
                    ForEach(visibleSections) { section in
                        sidebarButton(for: section)
                    }
                }
                .padding(.vertical, 2)
            }

            if !usesSidebarDrawer {
                if isSidebarCollapsed {
                    HBPanel {
                        VStack(spacing: 8) {
                            Circle()
                                .fill(voiceEnabled ? HBPalette.accentGreen : HBPalette.accentSlate)
                                .frame(width: 10, height: 10)

                            Image(systemName: voiceEnabled ? "mic.fill" : "mic.slash")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(voiceEnabled ? HBPalette.accentBlue : HBPalette.textSecondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                    }
                } else {
                    HBPanel {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 8) {
                                Circle()
                                    .fill(voiceEnabled ? HBPalette.accentGreen : HBPalette.accentSlate)
                                    .frame(width: 12, height: 12)

                                Text("Wake Mesh")
                                    .font(HBTypography.display(size: 11, weight: .bold))
                                    .textCase(.uppercase)
                                    .tracking(2.6)
                                    .foregroundStyle(HBPalette.textMuted)
                            }

                            Text(shellVoiceTitle)
                                .font(HBTypography.display(size: 18, weight: .bold))
                                .foregroundStyle(HBPalette.textPrimary)

                            Text(shellVoiceDescription)
                                .font(HBTypography.body(size: 14, weight: .medium))
                                .foregroundStyle(previewMode || voiceAssistant.errorMessage == nil ? HBPalette.textSecondary : HBPalette.accentRed)
                                .lineLimit(3)

                            if !previewMode, let pending = voiceAssistant.pendingWakeWord {
                                HBBadge(
                                    text: "Wake word: \(pending)",
                                    foreground: HBPalette.textPrimary,
                                    background: HBPalette.panelSoft.opacity(0.95),
                                    stroke: HBPalette.panelStrokeStrong
                                )
                            } else {
                                Text(shellVoiceSupplementaryText)
                                    .font(HBTypography.body(size: 12, weight: .medium))
                                    .foregroundStyle(HBPalette.textSecondary)
                                    .lineLimit(2)
                            }

                            if let response = voiceAssistant.lastResponse, !response.isEmpty {
                                Text(response)
                                    .font(HBTypography.body(size: 12, weight: .regular))
                                    .foregroundStyle(HBPalette.textSecondary)
                                    .lineLimit(2)
                            }
                        }
                    }
                }
            }
        }
        .padding(isSidebarCollapsed ? 10 : 14)
        .frame(width: sidebarWidth)
        .background(HBGlassBackground(cornerRadius: 30, variant: .panel))
    }

    private func sidebarButton(for section: AppSection) -> some View {
        let isSelected = selection == section

        return Button {
            selectSection(section)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: section.icon)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(isSelected ? HBPalette.accentBlue : HBPalette.textSecondary)
                    .frame(width: 28, height: 28)

                if !isSidebarCollapsed {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(section.title)
                            .font(HBTypography.body(size: 15, weight: .semibold))
                            .foregroundStyle(HBPalette.textPrimary)
                            .lineLimit(1)
                        Text(section.chromeKicker)
                            .font(HBTypography.display(size: 10, weight: .bold))
                            .foregroundStyle(isSelected ? HBPalette.accentBlue : HBPalette.textMuted)
                            .textCase(.uppercase)
                            .tracking(1.6)
                            .lineLimit(1)
                    }

                    Spacer(minLength: 0)

                    if isSelected {
                        Image(systemName: "chevron.right")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(HBPalette.accentBlue)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: isSidebarCollapsed ? .center : .leading)
            .padding(.horizontal, isSidebarCollapsed ? 0 : 8)
            .padding(.vertical, 10)
            .background {
                if isSelected {
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: [HBPalette.accentBlue.opacity(0.16), HBPalette.accentPurple.opacity(0.10)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                }
            }
            .overlay(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .stroke(HBPalette.panelStrokeStrong.opacity(isSelected ? 0.46 : 0), lineWidth: 1)
            )
            .overlay(alignment: .leading) {
                if isSelected && !isSidebarCollapsed {
                    Capsule()
                        .fill(
                            LinearGradient(
                                colors: [HBPalette.accentBlue, HBPalette.accentPurple],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                        )
                        .frame(width: 4, height: 34)
                        .padding(.leading, 2)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(section.title)
    }

    private func selectSection(_ section: AppSection) {
        if isCompact && isCompactSidebarVisible {
            withAnimation(.easeInOut(duration: 0.22)) {
                isCompactSidebarVisible = false
            }

            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(140))
                selection = section
            }
            return
        }

        selection = section
    }

    private func openDeviceFromDashboard(_ deviceID: String) {
        presentedDashboardDeviceID = deviceID
    }

    private var detailStack: some View {
        detailContent
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var detailContent: AnyView {
        if let current = selection ?? visibleSections.first {
            return AnyView(
                sectionView(current)
                    .id("\(current.rawValue)-\(detailRefreshGeneration)")
            )
        }

        return AnyView(
            EmptyStateView(
                title: "Select a section",
                subtitle: "Use the left sidebar to open a HomeBrain module."
            )
        )
    }

    private var shouldReloadActiveSectionAfterBackendRecovery: Bool {
        !(currentSection == .dashboard && dashboardChrome.isDirty)
    }

    private func sectionView(_ section: AppSection) -> AnyView {
        switch section {
        case .dashboard:
            return AnyView(
                DashboardView(previewMode: previewMode, onOpenDevice: openDeviceFromDashboard)
                    .environmentObject(dashboardChrome)
            )
        case .weather:
            if previewMode {
                return AnyView(WeatherView(previewMode: true))
            }
            return AnyView(WeatherView())
        case .senseEnergy:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(SenseEnergyView())
        case .watchApp:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(WatchAppView())
        case .rainMachine:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(RainMachineView())
        case .dataPlatform:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(DataPlatformView())
        case .views:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(DashboardViewsView())
        case .devices:
            return AnyView(
                DevicesView(previewMode: previewMode)
                    .environmentObject(deviceFocusState)
            )
        case .rooms:
            return AnyView(RoomsView(previewMode: previewMode))
        case .scenes:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(ScenesView())
        case .workflows:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(WorkflowsView())
        case .voiceDevices:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(VoiceDevicesView())
        case .reachy:
            if previewMode { return AnyView(UIPreviewModuleView(section: section)) }
            return AnyView(ReachyRemote(load: {
                let data = try await session.apiClient.get("/api/reachy-mini")
                return try JSONDecoder().decode(ReachyFleet.self, from: JSONSerialization.data(withJSONObject: data))
            }, send: { path, request in
                let body = try JSONSerialization.jsonObject(with: JSONEncoder().encode(request))
                _ = try await session.apiClient.post(path, body: body)
            }))
        case .photoFrames:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(PhotoFramesView())
        case .userProfiles:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(UserProfilesView())
        case .notifications:
            return AnyView(NotificationsView(previewMode: previewMode))
        case .settings:
            if previewMode {
                return AnyView(SettingsView(previewMode: true))
            }
            return AnyView(SettingsView())
        case .operations:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(OperationsView())
        case .platformDeploy:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(PlatformDeployView())
        case .ollama:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(OllamaView())
        case .whisper:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(WhisperView())
        case .ssl:
            if previewMode {
                return AnyView(UIPreviewModuleView(section: section))
            }
            return AnyView(SSLView())
        }
    }

    private func syncSelectionWithVisibleSections() {
        if let current = selection, visibleSections.contains(current) {
            return
        }
        selection = visibleSections.first
    }

    private func refreshHeaderSummary() async {
        do {
            let response = try await session.apiClient.get("/api/devices/stats")
            try Task.checkCancellation()
            let data = JSON.object(JSON.object(response)["data"])
            let stats = JSON.object(data["stats"])
            // Review sandbox instances use "on" for the active device count.
            guard let total = stats["total"] as? Int,
                  let active = (stats["active"] ?? stats["on"]) as? Int else {
                throw APIError.invalidResponse
            }
            activeDevicesSummary = "\(active)/\(total)"
        } catch {
            guard !Task.isCancelled else { return }
            activeDevicesSummary = "--/--"
        }
    }

    private func runResourceStripLoop() async {
        await refreshResourceStrip(initialLoad: true)

        while !Task.isCancelled && session.isAuthenticated {
            try? await Task.sleep(nanoseconds: 12_000_000_000)
            guard !Task.isCancelled && session.isAuthenticated else {
                break
            }
            await refreshResourceStrip(initialLoad: false)
        }
    }

    private func runNotificationTrayLoop() async {
        await notificationTray.refresh()

        while !Task.isCancelled && session.isAuthenticated {
            try? await Task.sleep(nanoseconds: 30_000_000_000)
            guard !Task.isCancelled && session.isAuthenticated else { return }
            await notificationTray.refresh()
        }
    }

    private func refreshResourceStrip(initialLoad: Bool) async {
        if initialLoad {
            resourceStripLoading = true
        } else {
            resourceStripRefreshing = true
        }

        defer {
            if !Task.isCancelled {
                resourceStripLoading = false
                resourceStripRefreshing = false
            }
        }

        do {
            let response = try await session.apiClient.get("/api/resources/utilization")
            try Task.checkCancellation()
            applyResourceSnapshot(response)
        } catch {
            // Keep last known values visible if refresh fails.
        }
    }

    private func applyResourceSnapshot(_ payload: Any) {
        let root = JSON.object(payload)
        let cpu = JSON.object(root["cpu"])
        let gpu = JSON.object(root["gpu"])
        let memory = JSON.object(root["memory"])
        let disk = JSON.object(root["disk"])

        let cpuPercent = normalizedResourcePercent(JSON.double(cpu, "usagePercent"))
        let gpuAvailable = JSON.bool(gpu, "available")
        let gpuDetected = JSON.bool(gpu, "detected", fallback: gpuAvailable)
        let gpuPercent = normalizedResourcePercent(JSON.double(gpu, "usagePercent"))
        let memoryPercent = normalizedResourcePercent(JSON.double(memory, "usagePercent"))
        let diskPercent = normalizedResourcePercent(JSON.double(disk, "usagePercent"))

        resourceStripMetrics = [
            ResourceStripMetric(key: .cpu, shortLabel: "CPU", icon: "cpu", percent: cpuPercent, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .gpu, shortLabel: "GPU", icon: "dial.medium", percent: gpuPercent, detected: gpuDetected, telemetryAvailable: gpuAvailable),
            ResourceStripMetric(key: .ram, shortLabel: "RAM", icon: "memorychip", percent: memoryPercent, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .disk, shortLabel: "DSK", icon: "externaldrive", percent: diskPercent, detected: true, telemetryAvailable: true)
        ]
    }

    private func normalizedResourcePercent(_ value: Double) -> Double {
        min(100, max(0, value))
    }

    private func resourceValueColor(for percent: Double) -> Color {
        if percent >= 90 {
            return Color.red.opacity(0.92)
        }
        if percent >= 70 {
            return HBPalette.accentOrange
        }
        return HBPalette.accentGreen
    }

    private func resourceBarGradient(for percent: Double) -> [Color] {
        if percent >= 90 {
            return [Color.red.opacity(0.9), Color.orange.opacity(0.9)]
        }
        if percent >= 70 {
            return [HBPalette.accentOrange.opacity(0.95), Color.yellow.opacity(0.9)]
        }
        return [HBPalette.accentGreen.opacity(0.95), HBPalette.accentBlue.opacity(0.9)]
    }

    private static func defaultResourceStripMetrics() -> [ResourceStripMetric] {
        [
            ResourceStripMetric(key: .cpu, shortLabel: "CPU", icon: "cpu", percent: 0, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .gpu, shortLabel: "GPU", icon: "dial.medium", percent: 0, detected: false, telemetryAvailable: false),
            ResourceStripMetric(key: .ram, shortLabel: "RAM", icon: "memorychip", percent: 0, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .disk, shortLabel: "DSK", icon: "externaldrive", percent: 0, detected: true, telemetryAvailable: true)
        ]
    }

    private func previewResourceStripMetrics() -> [ResourceStripMetric] {
        [
            ResourceStripMetric(key: .cpu, shortLabel: "CPU", icon: "cpu", percent: 9, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .gpu, shortLabel: "GPU", icon: "dial.medium", percent: 0, detected: false, telemetryAvailable: false),
            ResourceStripMetric(key: .ram, shortLabel: "RAM", icon: "memorychip", percent: 37, detected: true, telemetryAvailable: true),
            ResourceStripMetric(key: .disk, shortLabel: "DSK", icon: "externaldrive", percent: 42, detected: true, telemetryAvailable: true)
        ]
    }

    private func exitShell() {
        if previewMode {
            uiPreview.exit()
        } else {
            session.logout()
        }
    }
}

import SwiftUI

extension DeviceItem {
    var isOnlineLight: Bool { type == "light" && isOnline }
    var isLightOn: Bool { isOnlineLight && status }
}

struct DashboardLightsButton: View {
    let count: Int
    let side: CGFloat
    let show: () -> Void

    var body: some View {
        Button(action: show) {
            HStack(spacing: 5) {
                Image(systemName: count > 0 ? "lightbulb.fill" : "lightbulb")
                    .foregroundStyle(count > 0 ? Color.yellow : HBPalette.textSecondary)
                Text(count, format: .number).monospacedDigit().foregroundStyle(HBPalette.textPrimary)
            }
            .font(.system(size: 16, weight: .semibold, design: .rounded))
            .fixedSize()
            .padding(.horizontal, 10)
            .frame(minWidth: 44, minHeight: side)
            .background(HBGlassBackground(cornerRadius: 14, variant: .panelSoft))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(count == 1 ? "1 light on" : "\(count) lights on")
        .accessibilityIdentifier("dashboard-lights-on")
    }
}

struct DashboardLightsSheet: View {
    let lights: [DeviceItem]
    let offlineCount: Int
    let pending: Set<String>
    let turnOff: (String) async -> Bool
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dismiss) private var dismiss
    @State private var confirmation: [String]?
    @State private var running = false
    @State private var failures: Set<String> = []

    private var title: String { lights.count == 1 ? "1 light on" : "\(lights.count) lights on" }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if lights.isEmpty {
                    ContentUnavailableView("No lights on", systemImage: "lightbulb.slash",
                                           description: Text("No online lights are reporting on."))
                } else {
                    List(lights) { light in
                        HStack(spacing: 14) {
                            Image(systemName: "lightbulb.fill")
                                .foregroundStyle(.orange)
                                .frame(width: 38, height: 38)
                                .background(.orange.opacity(0.12), in: Circle())
                            VStack(alignment: .leading, spacing: 3) {
                                Text(light.name).font(.headline)
                                if !light.room.isEmpty {
                                    Text(light.room).font(.subheadline).foregroundStyle(.secondary)
                                }
                                if failures.contains(light.id) {
                                    Text("Couldn’t confirm off. Try again.").font(.caption).foregroundStyle(.red)
                                }
                            }
                            Spacer(minLength: 4)
                            if pending.contains(light.id) {
                                ProgressView().frame(minHeight: 44)
                            } else {
                                Button("Turn Off") { run([light.id]) }
                                    .buttonStyle(.bordered)
                                    .controlSize(.large)
                                    .fixedSize()
                                    .disabled(running)
                                    .accessibilityLabel("Turn off \(light.name)")
                                    .accessibilityIdentifier("lights-off-\(light.id)")
                            }
                        }
                        .padding(.vertical, 5)
                    }
                    .listStyle(.insetGrouped)
                }
                if offlineCount > 0 {
                    Text(offlineCount == 1 ? "1 offline light excluded" : "\(offlineCount) offline lights excluded")
                        .font(.footnote).foregroundStyle(.secondary).padding(.top, 10)
                }
                if !lights.isEmpty {
                    Button {
                        confirmation = lights.map(\.id)
                    } label: {
                        Label(running ? "Turning off…" : "Turn All Off", systemImage: "power")
                            .foregroundStyle(colorScheme == .dark ? Color.black : Color.white)
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(running || lights.contains { pending.contains($0.id) })
                    .accessibilityIdentifier("lights-off-all")
                    .padding()
                    .alert("Turn off the listed lights?", isPresented: Binding(
                        get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }
                    ), presenting: confirmation) { ids in
                        Button("Turn All Off", role: .destructive) { run(ids) }
                        Button("Cancel", role: .cancel) {}
                    } message: { ids in
                        Text(ids.count == 1 ? "This will turn off 1 light." : "This will turn off \(ids.count) lights.")
                    }
                }
            }
            .padding(.bottom, lights.isEmpty ? 18 : 0)
            .tint(colorScheme == .dark ? HBPalette.accentBlue : Color.blue)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.disabled(running)
                }
            }
            .interactiveDismissDisabled(running)
        }
    }

    private func run(_ ids: [String]) {
        guard !running else { return }
        running = true
        Task {
            defer { running = false }
            for id in ids {
                if Task.isCancelled { return }
                failures.remove(id)
                if !(await turnOff(id)) { failures.insert(id) }
            }
        }
    }
}

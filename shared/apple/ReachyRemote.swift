import SwiftUI

struct ReachyFleet: Decodable {
    struct Robot: Identifiable, Decodable {
        let id: String
        let name: String
        let online: Bool
    }
    let robots: [Robot]
}

struct ReachyRequest: Encodable {
    let command: String?
    let parameters: [String: String]?
    let text: String?

    init(_ command: String, _ parameters: [String: String] = [:], text: String? = nil) {
        self.command = text == nil ? command : nil
        self.parameters = text == nil ? parameters : nil
        self.text = text
    }

    func path(_ robot: ReachyFleet.Robot) -> String {
        let endpoint = text == nil ? (command == "stop" ? "stop" : "commands") : "speak"
        return "/api/reachy-mini/\(robot.id)/\(endpoint)"
    }
}

struct ReachyRemote: View {
    let load: () async throws -> ReachyFleet
    let send: (String, ReachyRequest) async throws -> Void
    @State private var robots: [ReachyFleet.Robot] = []
    @State private var status = "Loading…"
    @State private var text = ""
    @State private var busy = false

    var body: some View {
        List {
            Section {
                Text(status).font(.footnote)
                Button("Refresh") { Task { await refresh() } }.disabled(busy)
            }
            ForEach(robots) { robot in
                Section(robot.name) {
                    if robot.online {
                        controls(robot)
                        Button("Stop", role: .destructive) {
                            Task { await submit(robot, ReachyRequest("stop")) }
                        }
                    } else {
                        Text("Offline")
                    }
                }
            }
        }
        .navigationTitle("Reachy Mini")
        .task { await refresh() }
    }

    @ViewBuilder private func controls(_ robot: ReachyFleet.Robot) -> some View {
        Group {
            TextField("Message to speak", text: $text)
            Button("Speak on " + robot.name) {
                let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
                Task { await submit(robot, ReachyRequest("speak", text: message)) }
            }
            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || text.count > 1000)
            ForEach(["greet", "nod", "shake_head", "celebrate"], id: \.self) { move in
                Button(move.replacingOccurrences(of: "_", with: " ").capitalized) {
                    Task { await submit(robot, ReachyRequest("play_move", ["move": move])) }
                }
            }
            ForEach(["left", "center", "right", "up", "down"], id: \.self) { direction in
                Button("Look " + direction) {
                    Task { await submit(robot, ReachyRequest("look", ["direction": direction])) }
                }
            }
        }.disabled(busy)
    }

    private func refresh() async {
        busy = true
        defer { busy = false }
        do {
            robots = try await load().robots
            status = robots.isEmpty ? "No robots paired." : "Controls require administrator access."
        } catch { status = error.localizedDescription }
    }

    private func submit(_ robot: ReachyFleet.Robot, _ request: ReachyRequest) async {
        guard !busy || request.command == "stop" else { return }
        busy = true
        defer { busy = false }
        do {
            try await send(request.path(robot), request)
            if request.text != nil { text = "" }
            status = "Request sent to " + robot.name
        } catch { status = error.localizedDescription }
    }
}

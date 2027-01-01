import Foundation

/// A read-only observation. Never derive the armed state from locks, sensors or pending commands.
struct AmbientSecurity: Equatable {
    enum State: String {
        case armed = "Armed", stay = "Armed Stay", home = "Armed Home", away = "Armed Away"
        case disarmed = "Disarmed", arming = "Arming", disarming = "Disarming", alarm = "Alarm"
        case unknown = "Unknown", unavailable = "Unavailable", stale = "Stale"
    }

    private let value: State
    private let observed: Date

    static let unavailable = AmbientSecurity(value: .unavailable, observed: .distantPast)

    private init(value: State, observed: Date) {
        self.value = value
        self.observed = observed
    }

    init(response: [String: Any], requestedAt: Date) {
        guard response["success"] as? Bool == true,
              let status = response["status"] as? [String: Any],
              status["isOnline"] as? Bool == true else {
            self = .unavailable
            return
        }
        let raw = (status["alarmState"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let key = raw.lowercased().filter { !" _-".contains($0) }
        let state: State = switch key {
        case "armed": .armed
        case "armedstay": .stay
        case "armedhome": .home
        case "armedaway": .away
        case "disarmed": .disarmed
        case "arming": .arming
        case "disarming": .disarming
        case "triggered", "alarm": .alarm
        case "offline", "unavailable": .unavailable
        default: .unknown
        }
        self.init(value: state, observed: requestedAt)
    }

    func state(at date: Date) -> State {
        guard value != .unavailable else { return .unavailable }
        // Allow two 20-second dashboard refresh intervals plus a small network margin.
        let age = date.timeIntervalSince(observed)
        return (0..<45).contains(age) ? value : .stale
    }
}

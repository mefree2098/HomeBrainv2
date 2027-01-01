import Charts
import AVFoundation
import Combine
import CoreLocation
import SwiftUI
import UIKit

private struct DashboardTempestStationSnapshot {
    var stationID: Int? = nil
    let name: String
    let room: String
    let observedAt: String?
    let lastEventAt: String?
    let temperatureF: Double?
    let feelsLikeF: Double?
    let dewPointF: Double?
    let humidityPct: Double?
    let uvIndex: Double?
    let windAvgMph: Double?
    let windGustMph: Double?
    let windDirectionDeg: Double?
    let pressureInHg: Double?
    let pressureTrend: String
    let rainLastMinuteIn: Double?
    let rainTodayIn: Double?
    let rainRateInPerHr: Double?
    let lightningAvgDistanceMiles: Double?
    let lightningCount: Double?
    let batteryVolts: Double?
    let websocketConnected: Bool

    nonisolated static func from(_ payload: Any?) -> DashboardTempestStationSnapshot? {
        let station = JSON.object(payload)
        guard !station.isEmpty else {
            return nil
        }

        let metrics = JSON.object(station["metrics"])
        let status = JSON.object(station["status"])

        return DashboardTempestStationSnapshot(
            stationID: dashboardOptionalInt(station["stationId"]),
            name: JSON.string(station, "name", fallback: "Tempest Station"),
            room: JSON.string(station, "room", fallback: "Outside"),
            observedAt: JSON.optionalString(station, "observedAt"),
            lastEventAt: JSON.optionalString(station, "lastEventAt"),
            temperatureF: optionalNumber(metrics["temperatureF"]),
            feelsLikeF: optionalNumber(metrics["feelsLikeF"]),
            dewPointF: optionalNumber(metrics["dewPointF"]),
            humidityPct: optionalNumber(metrics["humidityPct"]),
            uvIndex: optionalNumber(metrics["uvIndex"]),
            windAvgMph: optionalNumber(metrics["windAvgMph"]),
            windGustMph: optionalNumber(metrics["windGustMph"]),
            windDirectionDeg: optionalNumber(metrics["windDirectionDeg"]),
            pressureInHg: optionalNumber(metrics["pressureInHg"]),
            pressureTrend: JSON.string(metrics, "pressureTrend", fallback: "steady"),
            rainLastMinuteIn: optionalNumber(metrics["rainLastMinuteIn"]),
            rainTodayIn: optionalNumber(metrics["rainTodayIn"]),
            rainRateInPerHr: optionalNumber(metrics["rainRateInPerHr"]),
            lightningAvgDistanceMiles: optionalNumber(metrics["lightningAvgDistanceMiles"]),
            lightningCount: optionalNumber(metrics["lightningCount"]),
            batteryVolts: optionalNumber(metrics["batteryVolts"]),
            websocketConnected: JSON.bool(status, "websocketConnected")
        )
    }

    nonisolated private static func optionalNumber(_ value: Any?) -> Double? {
        if let number = value as? Double {
            return number
        }
        if let number = value as? NSNumber {
            return number.doubleValue
        }
        if let string = value as? String, let parsed = Double(string) {
            return parsed
        }
        return nil
    }
}

private struct DashboardTempestTelemetryWindowSummary: Identifiable {
    let key: String
    let label: String
    let hours: Int
    let humidityAveragePct: Double?
    let humidityMinPct: Double?
    let humidityMaxPct: Double?
    let humidityAverageDewPointF: Double?
    let windAverageMph: Double?
    let windPeakGustMph: Double?
    let windDirectionLabel: String
    let pressureAverageInHg: Double?
    let pressureMinInHg: Double?
    let pressureMaxInHg: Double?
    let rainTotalIn: Double?
    let rainPeakRateInPerHr: Double?
    let rainObservationCount: Int
    let solarAverageWm2: Double?
    let solarPeakWm2: Double?
    let solarPeakUvIndex: Double?
    let lightningStrikeCount: Int
    let lightningAverageDistanceMiles: Double?
    let lightningLastStrikeAt: String?
    let signalAverageRssiDbm: Double?
    let signalWebsocketConnectedPct: Double?
    let signalUdpListeningPct: Double?

    var id: String { key }

    nonisolated static func from(_ payload: Any?) -> DashboardTempestTelemetryWindowSummary? {
        let object = JSON.object(payload)
        guard !object.isEmpty else {
            return nil
        }

        let humidity = JSON.object(object["humidity"])
        let wind = JSON.object(object["wind"])
        let pressure = JSON.object(object["pressure"])
        let rain = JSON.object(object["rain"])
        let solar = JSON.object(object["solar"])
        let lightning = JSON.object(object["lightning"])
        let signal = JSON.object(object["signal"])

        return DashboardTempestTelemetryWindowSummary(
            key: JSON.string(object, "key", fallback: UUID().uuidString),
            label: JSON.string(object, "label", fallback: "Window"),
            hours: JSON.int(object, "hours", fallback: 24),
            humidityAveragePct: dashboardOptionalDouble(humidity["averagePct"]),
            humidityMinPct: dashboardOptionalDouble(humidity["minPct"]),
            humidityMaxPct: dashboardOptionalDouble(humidity["maxPct"]),
            humidityAverageDewPointF: dashboardOptionalDouble(humidity["averageDewPointF"]),
            windAverageMph: dashboardOptionalDouble(wind["averageMph"]),
            windPeakGustMph: dashboardOptionalDouble(wind["peakGustMph"]),
            windDirectionLabel: JSON.string(wind, "directionLabel"),
            pressureAverageInHg: dashboardOptionalDouble(pressure["averageInHg"]),
            pressureMinInHg: dashboardOptionalDouble(pressure["minInHg"]),
            pressureMaxInHg: dashboardOptionalDouble(pressure["maxInHg"]),
            rainTotalIn: dashboardOptionalDouble(rain["totalIn"]),
            rainPeakRateInPerHr: dashboardOptionalDouble(rain["peakRateInPerHr"]),
            rainObservationCount: JSON.int(rain, "observationCount"),
            solarAverageWm2: dashboardOptionalDouble(solar["averageWm2"]),
            solarPeakWm2: dashboardOptionalDouble(solar["peakWm2"]),
            solarPeakUvIndex: dashboardOptionalDouble(solar["peakUvIndex"]),
            lightningStrikeCount: JSON.int(lightning, "strikeCount"),
            lightningAverageDistanceMiles: dashboardOptionalDouble(lightning["averageDistanceMiles"]),
            lightningLastStrikeAt: JSON.optionalString(lightning, "lastStrikeAt"),
            signalAverageRssiDbm: dashboardOptionalDouble(signal["averageRssiDbm"]),
            signalWebsocketConnectedPct: dashboardOptionalDouble(signal["websocketConnectedPct"]),
            signalUdpListeningPct: dashboardOptionalDouble(signal["udpListeningPct"])
        )
    }
}

private struct DashboardTempestModuleTelemetrySummary {
    let generatedAt: String
    let stationName: String
    let windows: [DashboardTempestTelemetryWindowSummary]

    nonisolated static func from(_ payload: Any?) -> DashboardTempestModuleTelemetrySummary? {
        let object = JSON.object(payload)
        guard !object.isEmpty else {
            return nil
        }

        return DashboardTempestModuleTelemetrySummary(
            generatedAt: JSON.string(object, "generatedAt"),
            stationName: JSON.string(object, "stationName", fallback: "Tempest Station"),
            windows: JSON.array(object["windows"]).compactMap(DashboardTempestTelemetryWindowSummary.from)
        )
    }
}

private struct DashboardIndoorAirSnapshot: Equatable {
    let deviceName: String
    let room: String
    let observedAt: String?
    let temperatureF: Double?
    let humidityPct: Double?
    let pm25UgM3: Double?
    let usAqi: Double?
    let co2Ppm: Double?
    let tvocPpb: Double?
    let qualityLabel: String
    let qualityAdvice: String
    let isOnline: Bool?

    nonisolated static func from(_ payload: Any?) -> DashboardIndoorAirSnapshot? {
        let object = JSON.object(payload)
        guard !object.isEmpty else {
            return nil
        }

        return DashboardIndoorAirSnapshot(
            deviceName: JSON.string(object, "deviceName", fallback: "Indoor Climate"),
            room: JSON.string(object, "room", fallback: "Inside"),
            observedAt: JSON.optionalString(object, "observedAt"),
            temperatureF: dashboardOptionalDouble(object["temperatureF"]),
            humidityPct: dashboardOptionalDouble(object["humidityPct"]),
            pm25UgM3: dashboardOptionalDouble(object["pm25UgM3"]),
            usAqi: dashboardOptionalDouble(object["usAqi"]),
            co2Ppm: dashboardOptionalDouble(object["co2Ppm"]),
            tvocPpb: dashboardOptionalDouble(object["tvocPpb"]),
            qualityLabel: JSON.string(object, "qualityLabel", fallback: "Unknown"),
            qualityAdvice: JSON.string(object, "qualityAdvice", fallback: "Indoor readings are retained for Weather and Data Platform history."),
            isOnline: object["isOnline"] is NSNull ? nil : (object["isOnline"] as? Bool)
        )
    }
}

private struct DashboardClimateSource {
    let moduleName: String
    let provider: String
    let label: String
    let deviceType: String
    let available: Bool
    let live: Bool

    nonisolated static func from(_ payload: Any?) -> DashboardClimateSource? {
        let object = JSON.object(payload)
        guard !object.isEmpty else {
            return nil
        }

        return DashboardClimateSource(
            moduleName: JSON.string(object, "moduleName"),
            provider: JSON.string(object, "provider"),
            label: JSON.string(object, "label"),
            deviceType: JSON.string(object, "deviceType"),
            available: JSON.bool(object, "available"),
            live: JSON.bool(object, "live")
        )
    }
}

private struct DashboardWeatherSnapshot {
    var code: Int? = nil
    let fetchedAt: String
    let locationName: String
    let source: DashboardWeatherLocationMode
    let temperatureF: Double?
    let apparentTemperatureF: Double?
    let humidity: Double?
    let windSpeedMph: Double?
    let precipitationIn: Double?
    let airQualityIndex: Double?
    let isDay: Bool
    let condition: String
    let icon: String
    let highF: Double?
    let lowF: Double?
    let precipitationChance: Double?
    let todayCondition: String
    let sunrise: String?
    let sunset: String?
    let tempest: DashboardTempestStationSnapshot?
    let moduleTelemetry: DashboardTempestModuleTelemetrySummary?
    let indoorAir: DashboardIndoorAirSnapshot?
    let outdoorClimateSource: DashboardClimateSource?
    let indoorClimateSource: DashboardClimateSource?

    nonisolated static func from(_ payload: Any?) -> DashboardWeatherSnapshot? {
        let root = JSON.object(payload)
        let location = JSON.object(root["location"])
        let current = JSON.object(root["current"])
        let today = JSON.object(root["today"])
        let tempest = JSON.object(root["tempest"])
        let indoorAir = JSON.object(root["indoorAir"])
        let sources = JSON.object(root["sources"])
        let climate = JSON.object(root["climate"])
        let source = DashboardWeatherLocationMode(rawValue: JSON.string(location, "source")) ?? .saved

        guard !location.isEmpty, !current.isEmpty, !today.isEmpty else {
            return nil
        }

        return DashboardWeatherSnapshot(
            code: dashboardOptionalInt(current["weatherCode"]),
            fetchedAt: JSON.string(root, "fetchedAt"),
            locationName: JSON.string(location, "name", fallback: "Saved location"),
            source: source,
            temperatureF: Self.optionalNumber(current["temperatureF"]),
            apparentTemperatureF: Self.optionalNumber(current["apparentTemperatureF"]),
            humidity: Self.optionalNumber(current["humidity"]),
            windSpeedMph: Self.optionalNumber(current["windSpeedMph"]),
            precipitationIn: Self.optionalNumber(current["precipitationIn"]),
            airQualityIndex: Self.optionalNumber(current["airQualityIndex"]),
            isDay: JSON.bool(current, "isDay", fallback: true),
            condition: JSON.string(current, "condition", fallback: "Unknown"),
            icon: JSON.string(current, "icon", fallback: "cloudy"),
            highF: Self.optionalNumber(today["highF"]),
            lowF: Self.optionalNumber(today["lowF"]),
            precipitationChance: Self.optionalNumber(today["precipitationChance"]),
            todayCondition: JSON.string(today, "condition", fallback: JSON.string(current, "condition", fallback: "Unknown")),
            sunrise: JSON.optionalString(today, "sunrise"),
            sunset: JSON.optionalString(today, "sunset"),
            tempest: JSON.bool(tempest, "available") ? DashboardTempestStationSnapshot.from(tempest["station"]) : nil,
            moduleTelemetry: DashboardTempestModuleTelemetrySummary.from(tempest["moduleTelemetry"]),
            indoorAir: JSON.bool(indoorAir, "available") ? DashboardIndoorAirSnapshot.from(indoorAir["monitor"]) : nil,
            outdoorClimateSource: DashboardClimateSource.from(sources["outdoorClimate"]) ?? DashboardClimateSource.from(climate["outdoor"]),
            indoorClimateSource: DashboardClimateSource.from(sources["indoorClimate"]) ?? DashboardClimateSource.from(climate["indoor"])
        )
    }

    static func preview(mode: DashboardWeatherLocationMode, query: String?, includeTempest: Bool = false) -> DashboardWeatherSnapshot {
        let trimmedQuery = query?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let previewDate = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-2 * 60))

        return DashboardWeatherSnapshot(
            fetchedAt: previewDate,
            locationName: mode == .custom ? (trimmedQuery.isEmpty ? "Denver, CO" : trimmedQuery) : (mode == .auto ? "Current location" : "Saved location"),
            source: mode,
            temperatureF: 67,
            apparentTemperatureF: 65,
            humidity: 42,
            windSpeedMph: 8,
            precipitationIn: 0,
            airQualityIndex: 38,
            isDay: true,
            condition: "Partly Cloudy",
            icon: "partly-cloudy",
            highF: 74,
            lowF: 49,
            precipitationChance: 20,
            todayCondition: "Overcast",
            sunrise: "2026-03-23T07:01:00-06:00",
            sunset: "2026-03-23T19:14:00-06:00",
            tempest: includeTempest ? DashboardTempestStationSnapshot(
                name: "Lehi",
                room: "Outside",
                observedAt: previewDate,
                lastEventAt: previewDate,
                temperatureF: 59,
                feelsLikeF: 52,
                dewPointF: 36,
                humidityPct: 39,
                uvIndex: 0,
                windAvgMph: 0,
                windGustMph: 1,
                windDirectionDeg: 0,
                pressureInHg: 25.16,
                pressureTrend: "steady",
                rainLastMinuteIn: 0,
                rainTodayIn: 0.29,
                rainRateInPerHr: 0,
                lightningAvgDistanceMiles: nil,
                lightningCount: 0,
                batteryVolts: 2.78,
                websocketConnected: true
            ) : nil,
            moduleTelemetry: nil,
            indoorAir: DashboardIndoorAirSnapshot(
                deviceName: "Govee Indoor Air",
                room: "Inside",
                observedAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(-2 * 60)),
                temperatureF: 71,
                humidityPct: 44,
                pm25UgM3: 7,
                usAqi: 39,
                co2Ppm: nil,
                tvocPpb: nil,
                qualityLabel: "Good",
                qualityAdvice: "Indoor particulate levels look comfortable.",
                isOnline: true
            ),
            outdoorClimateSource: DashboardClimateSource(
                moduleName: "Tempest Weather Station",
                provider: "WeatherFlow Tempest",
                label: "Backyard Tempest",
                deviceType: "weather_station",
                available: true,
                live: true
            ),
            indoorClimateSource: DashboardClimateSource(
                moduleName: "Govee Indoor Air",
                provider: "Govee",
                label: "Govee Indoor Air",
                deviceType: "air_quality_monitor",
                available: true,
                live: true
            )
        )
    }

    var sourceLabel: String {
        switch source {
        case .saved:
            return "Saved Address"
        case .custom:
            return "Custom Address"
        case .auto:
            return "Auto Detect"
        }
    }

    var sourceBadgeLabel: String {
        switch source {
        case .saved:
            return "Saved"
        case .custom:
            return "Custom"
        case .auto:
            return "Auto"
        }
    }

    var outdoorProviderBadgeLabel: String {
        let provider = outdoorClimateSource?.moduleName.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if provider.localizedCaseInsensitiveContains("tempest") {
            return "Tempest"
        }
        return provider.isEmpty ? "Tempest" : provider
    }

    var displayTemperatureF: Double? {
        tempest?.temperatureF ?? temperatureF
    }

    var displayFeelsLikeF: Double? {
        tempest?.feelsLikeF ?? apparentTemperatureF
    }

    var displayHumidityPct: Double? {
        tempest?.humidityPct ?? humidity
    }

    var displayWindMph: Double? {
        tempest?.windAvgMph ?? windSpeedMph
    }

    var livePrecipitationNowIn: Double? {
        tempest?.rainLastMinuteIn ?? precipitationIn
    }

    var liveRainRateInPerHr: Double? {
        if let liveRate = tempest?.rainRateInPerHr {
            return liveRate
        }

        guard let lastMinuteRain = tempest?.rainLastMinuteIn else {
            return nil
        }

        return (lastMinuteRain * 60 * 100).rounded() / 100
    }

    var isTempestRainingNow: Bool {
        if let liveRainRateInPerHr, liveRainRateInPerHr > 0 {
            return true
        }

        if let livePrecipitationNowIn, livePrecipitationNowIn > 0 {
            return true
        }

        return false
    }

    var displayedRainTotalIn: Double? {
        moduleTelemetry?.windows.first(where: { $0.key == "day" })?.rainTotalIn ?? tempest?.rainTodayIn
    }

    var lastSyncedAt: String? {
        weatherMostRecentTimestamp(
            tempest?.observedAt,
            tempest?.lastEventAt,
            indoorAir?.observedAt,
            fetchedAt.isEmpty ? nil : fetchedAt
        )
    }

    nonisolated private static func optionalNumber(_ value: Any?) -> Double? {
        if let number = value as? Double {
            return number
        }
        if let number = value as? NSNumber {
            return number.doubleValue
        }
        if let string = value as? String, let parsed = Double(string) {
            return parsed
        }
        return nil
    }
}

private final class DashboardLocationManager: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var coordinate: CLLocationCoordinate2D?
    @Published private(set) var errorMessage: String?
    @Published private(set) var isRequesting = false

    private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    func requestLocation() {
        errorMessage = nil
        isRequesting = true
        handleAuthorizationStatus(manager.authorizationStatus)
    }

    private func handleAuthorizationStatus(_ status: CLAuthorizationStatus) {
        switch status {
        case .authorizedAlways, .authorizedWhenInUse:
            manager.requestLocation()
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        case .denied, .restricted:
            isRequesting = false
            errorMessage = "Allow location access in Settings to use auto-detected weather."
        @unknown default:
            isRequesting = false
            errorMessage = "Location permission is unavailable."
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard isRequesting else { return }
        handleAuthorizationStatus(manager.authorizationStatus)
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        coordinate = locations.last?.coordinate
        errorMessage = nil
        isRequesting = false
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        isRequesting = false
        if let error = error as? CLError {
            switch error.code {
            case .denied:
                errorMessage = "Allow location access in Settings to use auto-detected weather."
            case .locationUnknown:
                errorMessage = "HomeBrain couldn't determine the current location yet. Try again in a moment."
            default:
                errorMessage = error.localizedDescription
            }
        } else {
            errorMessage = error.localizedDescription
        }
    }
}

nonisolated private func dashboardOptionalInt(_ value: Any?) -> Int? {
    if let raw = value as? Int {
        return raw
    }
    if let raw = value as? NSNumber {
        return raw.intValue
    }
    if let raw = value as? String, let parsed = Int(raw) {
        return parsed
    }
    return nil
}

nonisolated private func dashboardOptionalDouble(_ value: Any?) -> Double? {
    if let raw = value as? Double {
        return raw
    }
    if let raw = value as? NSNumber {
        return raw.doubleValue
    }
    if let raw = value as? String, let parsed = Double(raw) {
        return parsed
    }
    return nil
}

private func dashboardNormalizeStringArray(_ values: [String]?) -> [String]? {
    guard let values else {
        return nil
    }

    var seen = Set<String>()
    var normalized: [String] = []
    normalized.reserveCapacity(values.count)

    for value in values {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !seen.contains(trimmed) else {
            continue
        }

        seen.insert(trimmed)
        normalized.append(trimmed)
    }

    return normalized
}

private func dashboardStringArray(from rawValue: Any?) -> [String]? {
    guard let rawArray = rawValue as? [Any] else {
        return nil
    }

    let values = rawArray.compactMap { value -> String? in
        guard let stringValue = value as? String else {
            return nil
        }
        return stringValue
    }

    return dashboardNormalizeStringArray(values)
}

private struct DashboardDeviceEnergyMeasurement {
    let value: Double
    let unit: String
    let timestamp: Date?
}

private struct DashboardDeviceEnergySample: Identifiable {
    let id: String
    let recordedAt: Date
    let power: DashboardDeviceEnergyMeasurement?
    let energy: DashboardDeviceEnergyMeasurement?

    static func from(_ payload: [String: Any]) -> DashboardDeviceEnergySample? {
        let recordedAtValue = JSON.optionalString(payload, "recordedAt") ?? JSON.string(payload, "recordedAt")
        guard let recordedAt = JSON.date(from: recordedAtValue) else {
            return nil
        }

        let powerObject = JSON.object(payload["power"])
        let energyObject = JSON.object(payload["energy"])

        return DashboardDeviceEnergySample(
            id: recordedAtValue.isEmpty ? ISO8601DateFormatter().string(from: recordedAt) : recordedAtValue,
            recordedAt: recordedAt,
            power: Self.measurement(from: powerObject),
            energy: Self.measurement(from: energyObject)
        )
    }

    private static func measurement(from payload: [String: Any]) -> DashboardDeviceEnergyMeasurement? {
        guard !payload.isEmpty,
              let value = dashboardOptionalDouble(payload["value"]) else {
            return nil
        }

        return DashboardDeviceEnergyMeasurement(
            value: value,
            unit: JSON.string(payload, "unit", fallback: ""),
            timestamp: JSON.date(from: JSON.optionalString(payload, "timestamp"))
        )
    }
}

private struct DashboardLiveEnergySnapshot {
    let supportsEnergyMonitoring: Bool
    let powerValue: Double?
    let powerUnit: String
    let powerTimestamp: Date?
    let energyValue: Double?
    let energyUnit: String
    let energyTimestamp: Date?
}

private struct DashboardDeviceEnergyPoint: Identifiable {
    let id: String
    let recordedAt: Date
    let powerValue: Double
}

private struct DashboardSecuritySensorItem: Identifiable {
    let id: String
    var localDeviceId: String?
    var smartThingsDeviceId: String?
    var source: String?
    var name: String
    var room: String?
    var sensorType: String
    var sensorTypeLabel: String
    var stateLabel: String
    var isActive: Bool
    var isAvailable: Bool
    var isOnline: Bool
    var isMonitored: Bool
    var isBypassed: Bool
    var monitorState: String
    var batteryLevel: Int?
    var batteryState: String
    var lastSeen: String
    var requiresAttention: Bool

    static func from(_ payload: [String: Any]) -> DashboardSecuritySensorItem? {
        let resolvedID = JSON.optionalString(payload, "localDeviceId")
            ?? JSON.optionalString(payload, "deviceId")
            ?? JSON.id(payload)

        return DashboardSecuritySensorItem(
            id: resolvedID,
            localDeviceId: JSON.optionalString(payload, "localDeviceId"),
            smartThingsDeviceId: JSON.optionalString(payload, "smartThingsDeviceId"),
            source: JSON.optionalString(payload, "source"),
            name: JSON.string(payload, "name", fallback: "Unnamed security sensor"),
            room: JSON.optionalString(payload, "room"),
            sensorType: JSON.string(payload, "sensorType", fallback: "security"),
            sensorTypeLabel: JSON.string(payload, "sensorTypeLabel", fallback: "Security"),
            stateLabel: JSON.string(payload, "stateLabel", fallback: "Unknown"),
            isActive: JSON.bool(payload, "isActive"),
            isAvailable: JSON.bool(payload, "isAvailable", fallback: true),
            isOnline: JSON.bool(payload, "isOnline", fallback: true),
            isMonitored: JSON.bool(payload, "isMonitored"),
            isBypassed: JSON.bool(payload, "isBypassed"),
            monitorState: JSON.string(payload, "monitorState", fallback: "Available"),
            batteryLevel: dashboardOptionalInt(payload["batteryLevel"]),
            batteryState: JSON.string(payload, "batteryState", fallback: "unknown"),
            lastSeen: JSON.displayDate(from: payload["lastSeen"]),
            requiresAttention: JSON.bool(payload, "requiresAttention")
        )
    }
}

private struct DashboardSecurityDoorLockItem: Identifiable {
    let id: String
    var localDeviceId: String?
    var smartThingsDeviceId: String?
    var source: String?
    var name: String
    var room: String?
    var isLocked: Bool
    var isOnline: Bool
    var stateLabel: String
    var lastSeen: String

    static func from(_ payload: [String: Any]) -> DashboardSecurityDoorLockItem? {
        let resolvedID = JSON.optionalString(payload, "localDeviceId")
            ?? JSON.optionalString(payload, "deviceId")
            ?? JSON.id(payload)

        return DashboardSecurityDoorLockItem(
            id: resolvedID,
            localDeviceId: JSON.optionalString(payload, "localDeviceId"),
            smartThingsDeviceId: JSON.optionalString(payload, "smartThingsDeviceId"),
            source: JSON.optionalString(payload, "source"),
            name: JSON.string(payload, "name", fallback: "Unnamed door lock"),
            room: JSON.optionalString(payload, "room"),
            isLocked: JSON.bool(payload, "isLocked"),
            isOnline: JSON.bool(payload, "isOnline", fallback: true),
            stateLabel: JSON.string(payload, "stateLabel", fallback: "Unknown"),
            lastSeen: JSON.displayDate(from: payload["lastSeen"])
        )
    }
}

private struct DashboardSecuritySirenOutputItem: Identifiable {
    let id: String
    var localDeviceId: String?
    var smartThingsDeviceId: String?
    var source: String?
    var name: String
    var room: String?
    var isSelected: Bool
    var isEnabled: Bool
    var isOnline: Bool
    var isActive: Bool
    var stateLabel: String
    var lastSeen: String

    static func from(_ payload: [String: Any]) -> DashboardSecuritySirenOutputItem? {
        let resolvedID = JSON.optionalString(payload, "localDeviceId")
            ?? JSON.optionalString(payload, "deviceId")
            ?? JSON.id(payload)

        return DashboardSecuritySirenOutputItem(
            id: resolvedID,
            localDeviceId: JSON.optionalString(payload, "localDeviceId"),
            smartThingsDeviceId: JSON.optionalString(payload, "smartThingsDeviceId"),
            source: JSON.optionalString(payload, "source"),
            name: JSON.string(payload, "name", fallback: "Unnamed alarm siren"),
            room: JSON.optionalString(payload, "room"),
            isSelected: JSON.bool(payload, "isSelected"),
            isEnabled: JSON.bool(payload, "isEnabled", fallback: true),
            isOnline: JSON.bool(payload, "isOnline", fallback: true),
            isActive: JSON.bool(payload, "isActive"),
            stateLabel: JSON.string(payload, "stateLabel", fallback: "Ready"),
            lastSeen: JSON.displayDate(from: payload["lastSeen"])
        )
    }
}

struct DashboardView: View {
    let previewMode: Bool
    @Environment(\.dynamicTypeSize) private var dashboardDynamicTypeSize
    @ScaledMetric(relativeTo: .headline) private var minimumDeviceCardWidth: CGFloat = 200
    @ScaledMetric(relativeTo: .subheadline) private var minimumSecurityControlWidth: CGFloat = 170
    @ScaledMetric(relativeTo: .body) private var weatherSummaryColumnMinimumWidth: CGFloat = 148
    @ScaledMetric(relativeTo: .caption) private var minimumWeatherMetricWidth: CGFloat = 124
    let onOpenDevice: ((String) -> Void)?

    private enum DashboardNameAction {
        case create
        case rename(String)
    }

    private enum DashboardWeatherInfoTopic: Equatable, Identifiable {
        case aqi(widgetID: String, value: Double?)
        case uv(widgetID: String, value: Double?)
        case liveWind(widgetID: String, speed: Double?, gust: Double?, direction: Double?)
        case rainfall(widgetID: String, total: Double?, rate: Double?)
        case pressure(widgetID: String, value: Double?, trend: String)
        case station(widgetID: String, name: String, room: String, websocketConnected: Bool)
        case today(widgetID: String, high: Double?, low: Double?, condition: String)
        case indoorAir(widgetID: String, snapshot: DashboardIndoorAirSnapshot)
        case humidity(widgetID: String, value: Double?)
        case dewPoint(widgetID: String, value: Double?)
        case lightning(widgetID: String, count: Double?, averageDistanceMiles: Double?)
        case sunCycle(widgetID: String, sunrise: String?, sunset: String?)
        case rainChance(widgetID: String, chance: Double?, precipitationNow: Double?)

        var id: String {
            switch self {
            case let .aqi(widgetID, _):
                return "aqi-\(widgetID)"
            case let .uv(widgetID, _):
                return "uv-\(widgetID)"
            case let .liveWind(widgetID, _, _, _):
                return "wind-\(widgetID)"
            case let .rainfall(widgetID, _, _):
                return "rain-\(widgetID)"
            case let .pressure(widgetID, _, _):
                return "pressure-\(widgetID)"
            case let .station(widgetID, _, _, _):
                return "station-\(widgetID)"
            case let .today(widgetID, _, _, _):
                return "today-\(widgetID)"
            case let .indoorAir(widgetID, _):
                return "indoor-air-\(widgetID)"
            case let .humidity(widgetID, _):
                return "humidity-\(widgetID)"
            case let .dewPoint(widgetID, _):
                return "dew-point-\(widgetID)"
            case let .lightning(widgetID, _, _):
                return "lightning-\(widgetID)"
            case let .sunCycle(widgetID, _, _):
                return "sun-cycle-\(widgetID)"
            case let .rainChance(widgetID, _, _):
                return "rain-chance-\(widgetID)"
            }
        }
    }

    private enum DashboardWeatherTelemetryModuleKey {
        case wind
        case rain
        case pressure
        case humidity
        case lightning
        case signal
        case solar
    }

    private struct DashboardWidgetRow: Identifiable {
        let id: String
        let items: [DashboardWidgetRowItem]
    }

    private struct DashboardWidgetRowItem: Identifiable {
        let widget: DashboardWidgetItem
        let index: Int
        let span: Int

        var id: String { widget.id }
    }

    private enum DashboardSecurityPinAction {
        case armStay
        case armAway
        case disarm
        case dismiss
    }

    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var dashboardChrome: DashboardChromeState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.verticalSizeClass) private var verticalSizeClass

    @State private var isLoading = true
    @State private var isDashboardLoadInFlight = false
    @State private var activeSecurityRefresh: Int?
    @State private var securityStatusRefreshSequence = 0
    @State private var errorMessage: String?

    @State private var inventory = DeviceInventory()
    @State private var scenes: [SceneItem] = []
    @State private var voiceDevices: [VoiceDeviceItem] = []
    @State private var securityStatus = "Unknown"
    @State private var securityZonesTotal = 0
    @State private var securityZonesActive = 0
    @State private var securitySensors: [DashboardSecuritySensorItem] = []
    @State private var securityDoorLocks: [DashboardSecurityDoorLockItem] = []
    @State private var securitySirenOutputs: [DashboardSecuritySirenOutputItem] = []
    @State private var securityAudioPrompts: [String: String] = [:]
    @State private var securityExitDelaySeconds = 30
    @State private var securitySecondsUntilArmed = 0
    @State private var securityHomeBrainPlatformEnabled = true
    @State private var securitySmartThingsPlatformEnabled = true
    @State private var securityRequirePinForArm = false
    @State private var securityRequirePinForDisarm = false
    @State private var securityPinAction: DashboardSecurityPinAction?
    @State private var securityPinEntry = ""
    @State private var isSubmittingSecurityPin = false
    @State private var systemStatus = "Online"
    @State private var favoriteDeviceIds: Set<String> = []
    @State private var favoritesProfileId: String?
    @State private var dashboardProfileId: String?
    @State private var dashboardViews: [DashboardViewItem] = [DashboardSupport.defaultView()]
    @State private var selectedDashboardViewID = ""
    @State private var dashboardDirty = false
    @State private var isEditingDashboard = false
    @State private var isSavingDashboard = false
    @State private var showingAddWidgetSheet = false
    @State private var pendingWidgetType: DashboardWidgetType = .hero
    @State private var pendingWidgetTitle = DashboardWidgetType.hero.title
    @State private var pendingWidgetSize: DashboardWidgetSize = .full
    @State private var pendingWidgetDeviceID = ""
    @State private var pendingWidgetDeviceIDs: [String] = []
    @State private var pendingWidgetDeviceSearch = ""
    @State private var pendingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
    @State private var editingDevicesWidgetID: String?
    @State private var editingWidgetDeviceIDs: [String] = []
    @State private var editingWidgetDeviceSearch = ""
    @State private var editingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
    @State private var pendingWeatherLocationMode: DashboardWeatherLocationMode = .saved
    @State private var pendingWeatherLocationQuery = ""
    @State private var dashboardNameAction: DashboardNameAction?
    @State private var pendingDashboardName = ""
    @State private var infoMessage: String?
    @State private var pendingFavoriteDeviceIds: Set<String> = []
    @State private var dashboardLightBrightnessDrafts: [String: Double] = [:]
    @State private var dashboardLightColorDrafts: [String: String] = [:]
    @State private var thermostatTemperatureDrafts: [String: Double] = [:]
    @State private var pendingControlDeviceIds: Set<String> = []
    @State private var deviceEnergySamplesByDeviceID: [String: [DashboardDeviceEnergySample]] = [:]
    @State private var deviceEnergyLoadingDeviceIDs: Set<String> = []
    @Environment(AmbientFeed.self) private var ambientFeed: AmbientFeed?
    @State private var ambientSecurity = AmbientSecurity.unavailable
    @State private var ambientWeather: DashboardWeatherSnapshot?
    @AppStorage("ambient.scene") private var ambientScene = AmbientScene.earth
    @State private var weatherByWidgetID: [String: DashboardWeatherSnapshot] = [:]
    @State private var weatherErrorsByWidgetID: [String: String] = [:]
    @State private var weatherRequestKeyByWidgetID: [String: String] = [:]
    @State private var weatherLoadingWidgetIDs: Set<String> = []
    @State private var weatherInfoTopic: DashboardWeatherInfoTopic?
    @State private var weatherInfoPresentationKey = 0

    @State private var commandText = ""
    @State private var commandResponse = ""
    @State private var isSendingCommand = false
    @State private var contentWidth: CGFloat = 0
    @State private var securityVisibleSensorIDs: [String]? = nil
    @State private var securitySensorSelectionProfileId: String? = nil
    @State private var isPresentingSecuritySensorPicker = false
    @State private var securityVisibleLockIDs: Set<String>?
    @State private var securityLockSelectionProfileID: String?
    @State private var securityLockDraftIDs: Set<String>?
    @State private var isPresentingSecurityLockPicker = false
    @State private var isSavingSecurityLockSelection = false
    @State private var isPresentingSecuritySirenPicker = false
    @State private var isSavingSecuritySirenSelection = false
    @State private var securityAudioPlayer: AVPlayer?
    @State private var securityEffectPlayer: AVPlayer?
    @State private var securitySpeechSynthesizer = AVSpeechSynthesizer()
    @State private var lastSecurityCountdownEffectSecond: Int?
    @State private var playedSecurityFinalBeeps = false
    @State private var lastSecurityAlarmEffectState: String?

    @StateObject private var locationManager = DashboardLocationManager()

    init(previewMode: Bool = false, onOpenDevice: ((String) -> Void)? = nil) {
        self.previewMode = previewMode
        self.onOpenDevice = onOpenDevice
    }

    private var isCompact: Bool { horizontalSizeClass == .compact }
    private var isCompactHeight: Bool { verticalSizeClass == .compact }
    private var useLandscapeCompactLayout: Bool { isCompact && isCompactHeight }
    private var usesPortraitCompactLayout: Bool { isCompact && !isCompactHeight }
    private var effectiveDashboardProfileID: String? { dashboardProfileId ?? favoritesProfileId }
    private var dashboardOuterPadding: CGFloat {
        if usesPortraitCompactLayout {
            return 10
        }
        return useLandscapeCompactLayout ? 8 : 12
    }
    private var dashboardWidgetPanelHorizontalPadding: CGFloat {
        useLandscapeCompactLayout ? 14 : 18
    }
    private var layoutWidth: CGFloat {
        max(contentWidth - (dashboardOuterPadding * 2), 0)
    }
    private var usesHeroSplitLayout: Bool { !usesPortraitCompactLayout && (useLandscapeCompactLayout || layoutWidth >= 860) }
    private var supportsTwoColumnCards: Bool { !usesPortraitCompactLayout && (useLandscapeCompactLayout || layoutWidth >= 820) }
    private var usesCompactWidgetToolbar: Bool { usesPortraitCompactLayout || layoutWidth < 440 }
    private var usesTabletDashboard: Bool {
        UIDevice.current.userInterfaceIdiom == .pad && !isCompact && !dashboardDynamicTypeSize.isAccessibilitySize
    }

    @ViewBuilder
    private func dashboardInset(cornerRadius: CGFloat, variant: HBGlassVariant = .panelSoft) -> some View {
        if usesTabletDashboard {
            HBGlassBackground(cornerRadius: cornerRadius, variant: variant)
        } else {
            HBDeviceSurface(cornerRadius: cornerRadius, inset: true)
        }
    }

    private var expandsDashboardLists: Bool { usesPortraitCompactLayout || dashboardDynamicTypeSize.isAccessibilitySize }
    private var isPresentingWeatherInfoSheet: Binding<Bool> {
        Binding(
            get: { weatherInfoTopic != nil },
            set: { presented in
                if !presented {
                    weatherInfoTopic = nil
                }
            }
        )
    }
    private var isPresentingSecurityPinSheet: Binding<Bool> {
        Binding(
            get: { securityPinAction != nil },
            set: { presented in
                if !presented {
                    securityPinAction = nil
                    securityPinEntry = ""
                    isSubmittingSecurityPin = false
                }
            }
        )
    }
    private var isPresentingDevicesWidgetEditorSheet: Binding<Bool> {
        Binding(
            get: { editingDevicesWidgetID != nil },
            set: { presented in
                if !presented {
                    resetDevicesWidgetEditor()
                }
            }
        )
    }
    private var weatherInfoDetailWidth: CGFloat {
        if usesPortraitCompactLayout {
            let availableWidth = max((contentWidth > 0 ? contentWidth : 390) - 28, 0)
            return min(max(availableWidth, 320), 430)
        }

        if useLandscapeCompactLayout {
            let availableWidth = max((contentWidth > 0 ? contentWidth : 480) - 40, 0)
            return min(max(availableWidth, 340), 460)
        }

        let availableWidth = max((contentWidth > 0 ? contentWidth : 1024) - 88, 0)
        return min(max(availableWidth * 0.58, 520), 720)
    }
    private var weatherInfoDetailMaxHeight: CGFloat {
        if useLandscapeCompactLayout {
            return 460
        }

        if isCompact {
            return 660
        }

        return 520
    }
    private var weatherInfoDetailTopPadding: CGFloat {
        isCompact ? 12 : 20
    }
    private var weatherInfoSheetHeaderTopPadding: CGFloat {
        isCompact ? 18 : 30
    }
    private var devices: [DeviceItem] { inventory.ordered }
    private var currentDashboardView: DashboardViewItem? {
        dashboardViews.first(where: { $0.id == selectedDashboardViewID }) ?? dashboardViews.first
    }
    private var currentDashboardWidgets: [DashboardWidgetItem] {
        currentDashboardView?.widgets ?? []
    }
    private var visibleWeatherWidgets: [DashboardWidgetItem] {
        currentDashboardWidgets.filter { $0.type == .weather }
    }
    private var visibleDevicesWidgets: [DashboardWidgetItem] {
        currentDashboardWidgets.filter { $0.type == .devices }
    }

    private var filteredPendingDevices: [DeviceItem] {
        filteredDevices(
            searchText: pendingWidgetDeviceSearch,
            sourceFilter: pendingWidgetDeviceSource,
            pinnedDeviceIDs: [pendingWidgetDeviceID].filter { !$0.isEmpty } + pendingWidgetDeviceIDs
        )
    }

    private var filteredEditingDevices: [DeviceItem] {
        filteredDevices(
            searchText: editingWidgetDeviceSearch,
            sourceFilter: editingWidgetDeviceSource,
            pinnedDeviceIDs: editingWidgetDeviceIDs
        )
    }

    private var onlineDevices: Int {
        devices.filter { $0.status }.count
    }

    private var onlineVoiceDevices: Int {
        voiceDevices.filter { $0.status == "online" }.count
    }

    private var visibleDevicesWidgetDeviceIDs: [String] {
        dashboardNormalizeStringArray(
            visibleDevicesWidgets.flatMap { $0.settings.deviceIds }
        ) ?? []
    }

    private var securityAttentionSensorCount: Int {
        securitySensors.filter(\.requiresAttention).count
    }

    private var selectedSecuritySensorIDs: [String]? {
        dashboardNormalizeStringArray(securityVisibleSensorIDs)
    }

    private var selectedSecuritySensorIDSet: Set<String>? {
        guard let selectedSecuritySensorIDs else { return nil }
        return Set(selectedSecuritySensorIDs)
    }

    private var hasCustomSecuritySensorSelection: Bool {
        selectedSecuritySensorIDs != nil
    }

    private var visibleSecuritySensors: [DashboardSecuritySensorItem] {
        guard let selectedSecuritySensorIDSet else {
            return securitySensors
        }

        return securitySensors.filter { selectedSecuritySensorIDSet.contains(securitySensorSelectionKey($0)) }
    }

    private var securitySensorRoomNames: [String] {
        Array(Set(securitySensors.map(securitySensorRoomName)))
            .sorted { left, right in
                if left == "Unassigned" { return false }
                if right == "Unassigned" { return true }
                return left.localizedCaseInsensitiveCompare(right) == .orderedAscending
            }
    }

    private var securityMonitoredSensorCount: Int {
        securitySensors.filter { $0.isMonitored && !$0.isBypassed }.count
    }

    private var securityOfflineSensorCount: Int {
        securitySensors.filter { !$0.isOnline }.count
    }

    private var securityLowBatterySensorCount: Int {
        securitySensors.filter { $0.batteryState == "low" || $0.batteryState == "critical" }.count
    }

    private var securityDoorLockCount: Int {
        securityDoorLocks.count
    }

    private var securityLockedDoorCount: Int {
        securityDoorLocks.filter(\.isLocked).count
    }

    private var selectedSecurityLockIDs: Set<String>? {
        guard previewMode || securityLockSelectionProfileID == effectiveDashboardProfileID else {
            return nil
        }
        return securityVisibleLockIDs
    }

    private var visibleSecurityDoorLocks: [DashboardSecurityDoorLockItem] {
        guard let selectedSecurityLockIDs else { return securityDoorLocks }
        return securityDoorLocks.filter { selectedSecurityLockIDs.contains($0.id) }
    }

    private var selectedSecuritySirenOutputs: [DashboardSecuritySirenOutputItem] {
        securitySirenOutputs.filter { $0.isSelected && $0.isEnabled }
    }

    private var selectedSecuritySirenOutputCount: Int {
        selectedSecuritySirenOutputs.count
    }

    private var selectedSecuritySirenOutputIDSet: Set<String> {
        Set(selectedSecuritySirenOutputs.map(securitySirenOutputSelectionKey))
    }

    private var dashboardGridColumnCount: Int {
        if usesPortraitCompactLayout {
            return 1
        }
        if useLandscapeCompactLayout || contentWidth >= 1160 {
            return 4
        }
        if layoutWidth >= 820 {
            return 2
        }
        return 1
    }

    private var metricColumns: [GridItem] {
        if useLandscapeCompactLayout {
            return Array(repeating: GridItem(.flexible(), spacing: 10), count: 4)
        }
        if layoutWidth >= 1060 {
            return Array(repeating: GridItem(.flexible(), spacing: 12), count: 4)
        }
        if layoutWidth >= 620 {
            return [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
        }
        return [GridItem(.flexible(), spacing: 12)]
    }

    private var featuredHalfColumns: [GridItem] {
        if layoutWidth >= 720 {
            return [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
        }
        return [GridItem(.flexible(), spacing: 12)]
    }

    private var commandSuggestionColumns: [GridItem] {
        if layoutWidth >= 720 {
            return [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]
        }
        return [GridItem(.flexible(), spacing: 8)]
    }

    private var dashboardWidgetRows: [DashboardWidgetRow] {
        let columnCount = dashboardGridColumnCount
        guard columnCount > 1 else {
            return currentDashboardWidgets.enumerated().map { entry in
                DashboardWidgetRow(
                    id: "row-\(entry.offset)-\(entry.element.id)",
                    items: [DashboardWidgetRowItem(widget: entry.element, index: entry.offset, span: 1)]
                )
            }
        }

        var rows: [DashboardWidgetRow] = []
        var currentRow: [DashboardWidgetRowItem] = []
        var usedColumns = 0

        for (index, widget) in currentDashboardWidgets.enumerated() {
            let span = columnSpan(for: widget.size, columnCount: columnCount)

            if usedColumns + span > columnCount, !currentRow.isEmpty {
                rows.append(
                    DashboardWidgetRow(
                        id: "row-\(rows.count)-\(currentRow.first?.widget.id ?? UUID().uuidString)",
                        items: currentRow
                    )
                )
                currentRow = []
                usedColumns = 0
            }

            currentRow.append(DashboardWidgetRowItem(widget: widget, index: index, span: span))
            usedColumns += span

            if usedColumns >= columnCount {
                rows.append(
                    DashboardWidgetRow(
                        id: "row-\(rows.count)-\(currentRow.first?.widget.id ?? UUID().uuidString)",
                        items: currentRow
                    )
                )
                currentRow = []
                usedColumns = 0
            }
        }

        if !currentRow.isEmpty {
            rows.append(
                DashboardWidgetRow(
                    id: "row-\(rows.count)-\(currentRow.first?.widget.id ?? UUID().uuidString)",
                    items: currentRow
                )
            )
        }

        return rows
    }

    private var featuredDevices: [DeviceItem] {
        devices.filter { favoriteDeviceIds.contains($0.id) }
    }

    private var featuredFullWidthDevices: [DeviceItem] {
        featuredDevices.filter { $0.type == "thermostat" }
    }

    private var featuredHalfWidthDevices: [DeviceItem] {
        featuredDevices.filter { $0.type != "thermostat" }
    }

    private var quickScenes: [SceneItem] {
        Array(scenes.prefix(useLandscapeCompactLayout ? 4 : (isCompact ? 3 : 5)))
    }

    private var commandSuggestions: [String] {
        [
            "Turn on the patio lights at sunset",
            "Set the upstairs thermostat to 70",
            "Run movie night in the living room",
            "Create a bedtime shutdown workflow"
        ]
    }

    private var addableWidgetTypes: [DashboardWidgetType] {
        [.hero, .summary, .security, .favoriteScenes, .weather, .voiceCommand, .devices, .device]
    }

    private var dashboardChromeSyncToken: String {
        let viewToken = dashboardViews
            .map { "\($0.id):\($0.name):\($0.widgets.count)" }
            .joined(separator: "|")

        return [
            favoritesProfileId ?? "none",
            selectedDashboardViewID,
            currentDashboardView?.name ?? "Dashboard",
            String(currentDashboardWidgets.count),
            String(dashboardDirty),
            String(isEditingDashboard),
            String(isSavingDashboard),
            viewToken
        ].joined(separator: "||")
    }

    private var dashboardWeatherRefreshTaskKey: String {
        [
            String(describing: scenePhase),
            selectedDashboardViewID,
            visibleWeatherWidgets
                .map { "\($0.id):\(weatherTaskKey(for: $0))" }
                .joined(separator: "|")
        ].joined(separator: "||")
    }

    private var dashboardEnergyRefreshTaskKey: String {
        [
            String(describing: scenePhase),
            selectedDashboardViewID,
            visibleDevicesWidgetDeviceIDs.joined(separator: "|")
        ].joined(separator: "||")
    }

    private var dashboardDeviceStreamTaskKey: String {
        [
            String(describing: scenePhase),
            session.serverURLString,
            String(session.credentialTaskIdentity)
        ].joined(separator: "||")
    }

    private var dashboardDeviceFallbackRefreshTaskKey: String {
        [
            String(describing: scenePhase),
            session.serverURLString,
            String(session.credentialTaskIdentity),
            selectedDashboardViewID,
            visibleDevicesWidgetDeviceIDs.joined(separator: "|")
        ].joined(separator: "||")
    }

    private var dashboardSecurityRefreshTaskKey: String {
        [
            String(describing: scenePhase),
            session.serverURLString,
            String(session.credentialTaskIdentity)
        ].joined(separator: "||")
    }

    private var heroBadgeTexts: [String] {
        ["\(onlineDevices) devices on", "\(onlineVoiceDevices) voice \(onlineVoiceDevices == 1 ? "hub" : "hubs")", "\(favoriteDeviceIds.count) favorites"]
    }

    var body: some View {
        GeometryReader { proxy in
            let dashboardContentWidth = max(proxy.size.width - (dashboardOuterPadding * 2), 1)

            Group {
                if isLoading {
                    LoadingView(title: "Loading dashboard...")
                        .padding(dashboardOuterPadding)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: useLandscapeCompactLayout ? 10 : 14) {
                            if let errorMessage {
                                InlineErrorView(message: errorMessage) {
                                    Task { await loadDashboard() }
                                }
                            }

                            if let infoMessage, !infoMessage.isEmpty {
                                HBBadge(
                                    text: infoMessage,
                                    foreground: HBPalette.textPrimary,
                                    background: HBPalette.panelSoft.opacity(0.96),
                                    stroke: HBPalette.panelStrokeStrong
                                )
                            }

                            if currentDashboardWidgets.isEmpty {
                                EmptyStateView(
                                    title: "No widgets in this view",
                                    subtitle: "Enter layout editing mode and add the controls you want for this screen."
                                )
                            } else if dashboardGridColumnCount == 1 {
                                VStack(alignment: .leading, spacing: 12) {
                                    ForEach(Array(currentDashboardWidgets.enumerated()), id: \.element.id) { index, widget in
                                        dashboardWidgetPanel(widget, index: index, availableWidth: dashboardContentWidth)
                                            .frame(maxWidth: .infinity, alignment: .topLeading)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            } else {
                                Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 12) {
                                    ForEach(dashboardWidgetRows) { row in
                                        GridRow(alignment: .top) {
                                            ForEach(row.items) { item in
                                                dashboardWidgetPanel(
                                                    item.widget,
                                                    index: item.index,
                                                    availableWidth: dashboardGridItemWidth(
                                                        totalWidth: dashboardContentWidth,
                                                        span: item.span,
                                                        columnCount: dashboardGridColumnCount
                                                    )
                                                )
                                                    .gridCellColumns(item.span)
                                            }
                                        }
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            }
                            // Rebuild retired grid children when rotation changes the row structure.
                            // Otherwise SwiftUI can retain invisible controls in the accessibility tree.
                            .id(dashboardGridColumnCount)
                            .frame(width: dashboardContentWidth, alignment: .topLeading)
                            .padding(dashboardOuterPadding)
                            .padding(.bottom, 8)
                        }
                        .scrollIndicators(.hidden)
                        .refreshable {
                            await loadDashboard()
                    }
                }
            }
            .onAppear {
                contentWidth = proxy.size.width
            }
            .onChange(of: proxy.size.width) { _, newWidth in
                contentWidth = newWidth
            }
        }
        .task {
            await loadDashboard()
        }
        .onChange(of: devices.count(where: \.isLightOn), initial: true) { _, count in
            dashboardChrome.lightsOn = count
        }
        .sheet(isPresented: $dashboardChrome.showingLights) {
            lightsOnSheet
        }
        .onChange(of: ambientReadings, initial: true) { _, value in ambientFeed?.readings = value }
        .task(id: "\(ambientScene.rawValue)-\(scenePhase)-\(visibleWeatherWidgets.isEmpty)") {
            guard UIDevice.current.userInterfaceIdiom == .pad, ambientScene != .off,
                  scenePhase == .active, visibleWeatherWidgets.isEmpty else { return }
            if previewMode {
                ambientWeather = .preview(mode: .saved, query: nil, includeTempest: true)
                return
            }
            while !Task.isCancelled {
                if let response = try? await session.apiClient.post("/api/weather/current", body: [:]) {
                    let root = JSON.object(response)
                    ambientWeather = DashboardWeatherSnapshot.from(root["weather"] ?? JSON.object(root["data"])["weather"])
                }
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .task(id: dashboardWeatherRefreshTaskKey) {
            guard !previewMode, scenePhase == .active, !visibleWeatherWidgets.isEmpty else { return }

            guard await waitForActiveDashboard() else { return }
            await refreshVisibleWeatherWidgets(force: true, forceTempestSync: false)

            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                guard !Task.isCancelled else { break }
                await refreshVisibleWeatherWidgets(force: true, forceTempestSync: false)
            }
        }
        .task(id: dashboardEnergyRefreshTaskKey) {
            guard !previewMode, scenePhase == .active, !visibleDevicesWidgetDeviceIDs.isEmpty else { return }
            await refreshVisibleDeviceEnergyHistories()
        }
        .task(id: dashboardDeviceStreamTaskKey) {
            guard !previewMode, scenePhase == .active, session.accessToken != nil else { return }
            guard await waitForActiveDashboard() else { return }
            await listenForDashboardDeviceUpdates()
        }
        .task(id: dashboardDeviceFallbackRefreshTaskKey) {
            guard !previewMode, scenePhase == .active, session.accessToken != nil else { return }

            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(12))
                guard !Task.isCancelled else { break }
                await refreshDashboardDevicesFromAPI()
            }
        }
        .onChange(of: dashboardSecurityRefreshTaskKey) {
            if !previewMode { ambientSecurity = .unavailable }
        }
        .task(id: dashboardSecurityRefreshTaskKey) {
            guard !previewMode, scenePhase == .active, session.accessToken != nil else { return }

            // The full dashboard load owns the cold-launch security request. Starting a
            // second request here can supersede it just as credential-bound tasks restart.
            if !isLoading {
                await refreshSecurityStatus()
            }

            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(20))
                guard !Task.isCancelled else { break }
                await refreshSecurityStatus()
            }
        }
        .sheet(isPresented: isPresentingWeatherInfoSheet) {
            if let topic = weatherInfoTopic {
                VStack(spacing: 0) {
                    weatherInfoSheetHeader(for: topic)
                    weatherInfoDetailContainer(for: topic, presentationKey: weatherInfoPresentationKey)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .id("weather-info-sheet-\(weatherInfoPresentationKey)-\(topic.id)")
                .presentationDetents(weatherInfoPresentationDetents(for: topic))
                .presentationDragIndicator(.visible)
            }
        }
        .sheet(isPresented: $showingAddWidgetSheet) {
            dashboardAddWidgetSheet
        }
        .sheet(isPresented: isPresentingDevicesWidgetEditorSheet) {
            dashboardDevicesWidgetEditorSheet
        }
        .sheet(isPresented: isPresentingSecurityPinSheet) {
            securityPinSheet
                .presentationDetents([.height(280)])
                .presentationDragIndicator(.visible)
        }
        .alert(dashboardNameAlertTitle, isPresented: dashboardNameAlertBinding(), actions: {
            TextField("Dashboard name", text: $pendingDashboardName)
            Button("Cancel", role: .cancel) {
                dashboardNameAction = nil
            }
            Button("Save") {
                submitDashboardNameAction()
            }
            .disabled(pendingDashboardName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }, message: {
            Text(dashboardNameAlertMessage)
        })
        .onAppear {
            syncDashboardChrome()
        }
        .onChange(of: dashboardChromeSyncToken) { _, _ in
            syncDashboardChrome()
        }
        .onChange(of: selectedDashboardViewID) { _, _ in
            persistSelectedDashboardViewPreference()
        }
        .onChange(of: effectiveDashboardProfileID ?? "") { _, _ in
            persistSelectedDashboardViewPreference()
        }
        .onChange(of: dashboardChrome.commandToken) { _, _ in
            handleDashboardChromeCommand()
        }
        .onDisappear {
            dashboardChrome.reset()
        }
    }

    private func dashboardWidgetDisplayTitle(_ widget: DashboardWidgetItem) -> String {
        if widget.type == .weather,
           widget.title.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "weather" {
            return "Climate"
        }

        return widget.title
    }

    private func dashboardWidgetPanel(_ widget: DashboardWidgetItem, index: Int, availableWidth: CGFloat? = nil) -> some View {
        let bare = !usesTabletDashboard && !isEditingDashboard && !widget.minimized && (widget.type == .summary || widget.type == .device)
        let constrainedContentWidth = availableWidth.map {
            max($0 - (bare ? 0 : dashboardWidgetPanelHorizontalPadding * 2), 1)
        }

        return HBDevicePanel(bare: bare, glass: usesTabletDashboard, inset: dashboardWidgetPanelHorizontalPadding) {
            VStack(alignment: .leading, spacing: 12) {
            if usesTabletDashboard || isEditingDashboard || widget.minimized || (widget.type != .hero && widget.type != .summary && widget.type != .device) {
            if usesCompactWidgetToolbar {
                VStack(alignment: .leading, spacing: 10) {
                    Label(dashboardWidgetDisplayTitle(widget), systemImage: widgetSystemImage(widget.type))
                        .font(usesTabletDashboard ? HBTypography.display(size: 18, weight: .bold) : HBTypography.body(.headline, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)

                        if usesTabletDashboard || isEditingDashboard {
                        HStack(spacing: 8) {
                            HBBadge(
                                text: widget.size.title,
                                foreground: HBPalette.textPrimary,
                                background: HBPalette.panelSoft.opacity(0.92),
                                stroke: HBPalette.panelStrokeStrong
                            )

                            Spacer(minLength: 8)

                            if isEditingDashboard {
                                compactWidgetToolbarMenu(widget: widget, index: index)
                            }
                        }
                        }
                    }
            } else {
                HStack(alignment: .top, spacing: 12) {
                    Label(dashboardWidgetDisplayTitle(widget), systemImage: widgetSystemImage(widget.type))
                        .font(usesTabletDashboard ? HBTypography.display(size: 18, weight: .bold) : HBTypography.body(.headline, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)

                        Spacer(minLength: 8)

                        if usesTabletDashboard && !isEditingDashboard {
                            HBBadge(text: widget.size.title, foreground: HBPalette.textPrimary,
                                    background: HBPalette.panelSoft.opacity(0.92), stroke: HBPalette.panelStrokeStrong)
                        } else if isEditingDashboard {
                            HStack(spacing: 8) {
                                if widget.type == .devices {
                                    widgetToolbarButton(systemImage: "checklist") {
                                        prepareEditDevicesWidgetSheet(widget)
                                    }
                                }

                                widgetSizeMenu(widget)

                                widgetToolbarButton(
                                    systemImage: widget.minimized ? "arrow.down.left.and.arrow.up.right" : "arrow.up.left.and.arrow.down.right"
                                ) {
                                    updateWidget(widget.id) { current in
                                        current.minimized.toggle()
                                    }
                                }

                                widgetToolbarButton(systemImage: "arrow.up", isDisabled: index == 0) {
                                    moveWidget(widget.id, offset: -1)
                                }

                                widgetToolbarButton(systemImage: "arrow.down", isDisabled: index == currentDashboardWidgets.count - 1) {
                                    moveWidget(widget.id, offset: 1)
                                }

                                widgetToolbarButton(systemImage: "trash", tint: HBPalette.accentRed) {
                                    removeWidget(widget.id)
                                }
                            }
                        }
                    }
                }

                }
                if widget.minimized {
                    Text("This widget is minimized. Turn on layout editing to expand it again.")
                        .font(HBTypography.body(size: 14, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                        .padding(.vertical, 10)
                } else {
                    dashboardWidgetContent(widget, availableWidth: constrainedContentWidth ?? layoutWidth)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .frame(minHeight: minimumHeight(for: widget.size), alignment: .topLeading)
                }
            }
            .frame(width: constrainedContentWidth, alignment: .leading)
            .frame(maxWidth: constrainedContentWidth == nil ? .infinity : nil, alignment: .leading)
        }
    }

    private func dashboardGridItemWidth(totalWidth: CGFloat, span: Int, columnCount: Int) -> CGFloat {
        let safeColumnCount = max(columnCount, 1)
        let safeSpan = min(max(span, 1), safeColumnCount)
        let horizontalSpacing: CGFloat = 12
        let columnWidth = max((totalWidth - (CGFloat(safeColumnCount - 1) * horizontalSpacing)) / CGFloat(safeColumnCount), 1)
        return max((columnWidth * CGFloat(safeSpan)) + (CGFloat(safeSpan - 1) * horizontalSpacing), 1)
    }

    private func widgetSizeMenu(_ widget: DashboardWidgetItem) -> some View {
        Menu {
            ForEach(DashboardWidgetSize.allCases) { size in
                Button {
                    updateWidget(widget.id) { current in
                        current.size = size
                    }
                } label: {
                    if widget.size == size {
                        Label(size.title, systemImage: "checkmark")
                    } else {
                        Text(size.title)
                    }
                }
            }
        } label: {
            HBBadge(
                text: widget.size.title,
                foreground: HBPalette.textPrimary,
                background: HBPalette.panelSoft.opacity(0.92),
                stroke: HBPalette.panelStrokeStrong
            )
        }
        .buttonStyle(.plain)
    }

    private func widgetToolbarButton(
        systemImage: String,
        isDisabled: Bool = false,
        tint: Color = HBPalette.textPrimary,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(isDisabled ? HBPalette.textMuted : tint)
                .frame(width: 30, height: 30)
        }
        .buttonStyle(.plain)
        .background(HBGlassBackground(cornerRadius: 12, variant: .panelSoft))
        .disabled(isDisabled)
    }

    private func compactWidgetToolbarMenu(widget: DashboardWidgetItem, index: Int) -> some View {
        Menu {
            Section("Widget Size") {
                ForEach(DashboardWidgetSize.allCases) { size in
                    Button {
                        updateWidget(widget.id) { current in
                            current.size = size
                        }
                    } label: {
                        if widget.size == size {
                            Label(size.title, systemImage: "checkmark")
                        } else {
                            Text(size.title)
                        }
                    }
                }
            }

            if widget.type == .devices {
                Button {
                    prepareEditDevicesWidgetSheet(widget)
                } label: {
                    Label("Edit Devices", systemImage: "checklist")
                }
            }

            Button(widget.minimized ? "Expand Widget" : "Minimize Widget") {
                updateWidget(widget.id) { current in
                    current.minimized.toggle()
                }
            }

            Button("Move Up") {
                moveWidget(widget.id, offset: -1)
            }
            .disabled(index == 0)

            Button("Move Down") {
                moveWidget(widget.id, offset: 1)
            }
            .disabled(index == currentDashboardWidgets.count - 1)

            Button("Remove Widget", role: .destructive) {
                removeWidget(widget.id)
            }
        } label: {
            Image(systemName: "ellipsis.circle")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
                .frame(width: 34, height: 34)
                .background(HBGlassBackground(cornerRadius: 12, variant: .panelSoft))
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func dashboardWidgetContent(_ widget: DashboardWidgetItem, availableWidth: CGFloat) -> some View {
        switch widget.type {
        case .hero:
            dashboardHeader(for: widget)
        case .summary:
            LazyVGrid(columns: summaryColumns(for: widget.size), spacing: 12) {
                metricCard(
                    title: "Devices on",
                    value: "\(onlineDevices)/\(devices.count)",
                    subtitle: "Devices currently switched on",
                    icon: "power",
                    colors: [HBPalette.accentBlue.opacity(0.24), HBPalette.accentPurple.opacity(0.14)],
                    accent: HBPalette.accentGreen,
                    compact: widget.size == .small
                )
                metricCard(
                    title: "Voice hubs",
                    value: "\(onlineVoiceDevices)/\(voiceDevices.count)",
                    subtitle: "Wake hubs currently connected",
                    icon: "mic",
                    colors: [HBPalette.accentGreen.opacity(0.22), HBPalette.accentBlue.opacity(0.12)],
                    accent: HBPalette.accentPurple,
                    compact: widget.size == .small
                )
                metricCard(
                    title: "Scenes",
                    value: "\(scenes.count)",
                    subtitle: "Pinned atmospheres available",
                    icon: "square.3.layers.3d",
                    colors: [HBPalette.accentPurple.opacity(0.24), HBPalette.panelSoft.opacity(0.18)],
                    accent: HBPalette.accentBlue,
                    compact: widget.size == .small
                )
                metricCard(
                    title: "Favorites",
                    value: "\(favoriteDeviceIds.count)",
                    subtitle: "Devices pinned for quick access",
                    icon: "star",
                    colors: [HBPalette.accentOrange.opacity(0.22), HBPalette.panelSoft.opacity(0.16)],
                    accent: HBPalette.accentOrange,
                    compact: widget.size == .small
                )
            }
        case .security:
            securityPanel(for: widget, availableWidth: availableWidth)
        case .favoriteScenes:
            quickScenePanel(for: widget)
        case .favoriteDevices:
            favoriteDevicesWidget(for: widget)
        case .weather:
            weatherWidget(for: widget, availableWidth: availableWidth)
        case .voiceCommand:
            voiceCommandPanel
        case .devices:
            devicesWidget(for: widget, availableWidth: availableWidth)
        case .device:
            singleDeviceWidget(for: widget)
        }
    }

    private var dashboardAddWidgetSheet: some View {
        NavigationStack {
            Form {
                Section("Widget Type") {
                    Picker("Type", selection: $pendingWidgetType) {
                        ForEach(addableWidgetTypes) { type in
                            Text(type.title).tag(type)
                        }
                    }
                    .pickerStyle(.navigationLink)

                    Text(pendingWidgetType.details)
                        .font(HBTypography.body(size: 13, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }

                Section("Widget Details") {
                    TextField("Title", text: $pendingWidgetTitle)

                    Picker("Size", selection: $pendingWidgetSize) {
                        ForEach(DashboardWidgetSize.allCases) { size in
                            Text(size.title).tag(size)
                        }
                    }
                }

                if pendingWidgetType == .device {
                    Section("Device") {
                        TextField("Search devices", text: $pendingWidgetDeviceSearch)
                            .textInputAutocapitalization(.never)
                            .disableAutocorrection(true)

                        Picker("Source", selection: $pendingWidgetDeviceSource) {
                            ForEach(DeviceItem.selectionSourceOptions(for: devices)) { option in
                                Text(option.label).tag(option.value)
                            }
                        }

                        Picker("Device", selection: $pendingWidgetDeviceID) {
                            Text("Select a device").tag("")
                            ForEach(filteredPendingDevices) { device in
                                Text("\(device.name) · \(device.displayRoom) · \(device.selectionSourceLabel)").tag(device.id)
                            }
                        }

                        if filteredPendingDevices.isEmpty {
                            Text("No devices match your search.")
                                .font(HBTypography.body(size: 13, weight: .medium))
                                .foregroundStyle(HBPalette.textSecondary)
                        }
                    }
                }

                if pendingWidgetType == .devices {
                    Section("Devices") {
                        TextField("Search devices", text: $pendingWidgetDeviceSearch)
                            .textInputAutocapitalization(.never)
                            .disableAutocorrection(true)

                        Picker("Source", selection: $pendingWidgetDeviceSource) {
                            ForEach(DeviceItem.selectionSourceOptions(for: devices)) { option in
                                Text(option.label).tag(option.value)
                            }
                        }

                        Text("\(pendingWidgetDeviceIDs.count) selected")
                            .font(HBTypography.body(size: 13, weight: .medium))
                            .foregroundStyle(HBPalette.textSecondary)

                        if filteredPendingDevices.isEmpty {
                            Text("No devices match your search.")
                                .font(HBTypography.body(size: 13, weight: .medium))
                                .foregroundStyle(HBPalette.textSecondary)
                        } else {
                            ForEach(filteredPendingDevices) { device in
                                Button {
                                    togglePendingWidgetDeviceSelection(device.id)
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: pendingWidgetDeviceIDs.contains(device.id) ? "checkmark.circle.fill" : "circle")
                                            .foregroundStyle(
                                                pendingWidgetDeviceIDs.contains(device.id)
                                                    ? HBPalette.accentBlue
                                                    : HBPalette.textMuted
                                            )
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(device.name)
                                                .foregroundStyle(HBPalette.textPrimary)
                                            Text("\(device.displayRoom) • \(device.type)")
                                                .font(HBTypography.body(size: 12, weight: .medium))
                                                .foregroundStyle(HBPalette.textSecondary)
                                            Text(device.selectionSourceLabel)
                                                .font(HBTypography.body(size: 11, weight: .semibold))
                                                .foregroundStyle(HBPalette.textMuted)
                                        }
                                        Spacer()
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }

                if pendingWidgetType == .weather {
                    Section("Climate Location") {
                        Picker("Source", selection: $pendingWeatherLocationMode) {
                            ForEach(DashboardWeatherLocationMode.allCases) { mode in
                                Text(mode.title).tag(mode)
                            }
                        }

                        if pendingWeatherLocationMode == .custom {
                            TextField("Address", text: $pendingWeatherLocationQuery)
                                .textInputAutocapitalization(.words)
                                .disableAutocorrection(true)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(HBPageBackground().ignoresSafeArea())
            .navigationTitle("Add Widget")
            .onChange(of: pendingWidgetType) { _, newValue in
                pendingWidgetTitle = newValue.title
                pendingWidgetSize = defaultWidgetSize(for: newValue)
                if newValue != .device {
                    pendingWidgetDeviceID = ""
                }
                if newValue != .devices {
                    pendingWidgetDeviceIDs = []
                    }
                    pendingWidgetDeviceSearch = ""
                    pendingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
                    if newValue != .weather {
                    pendingWeatherLocationMode = .saved
                    pendingWeatherLocationQuery = ""
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        showingAddWidgetSheet = false
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        addWidgetToCurrentDashboard()
                    }
                    .disabled(
                        (pendingWidgetType == .device && pendingWidgetDeviceID.isEmpty)
                        || (pendingWidgetType == .devices && pendingWidgetDeviceIDs.isEmpty)
                        || (pendingWidgetType == .weather && pendingWeatherLocationMode == .custom && pendingWeatherLocationQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    )
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private var dashboardDevicesWidgetEditorSheet: some View {
        NavigationStack {
            Form {
                Section("Devices") {
                    TextField("Search devices", text: $editingWidgetDeviceSearch)
                        .textInputAutocapitalization(.never)
                        .disableAutocorrection(true)

                    Picker("Source", selection: $editingWidgetDeviceSource) {
                        ForEach(DeviceItem.selectionSourceOptions(for: devices)) { option in
                            Text(option.label).tag(option.value)
                        }
                    }

                    HStack {
                        Text("\(editingWidgetDeviceIDs.count) selected")
                            .font(HBTypography.body(size: 13, weight: .medium))
                            .foregroundStyle(HBPalette.textSecondary)

                        Spacer()

                        Button("Select Visible") {
                            selectFilteredEditingDevices()
                        }
                        .buttonStyle(.borderless)
                        .disabled(filteredEditingDevices.isEmpty)

                        Button("Clear") {
                            editingWidgetDeviceIDs = []
                        }
                        .buttonStyle(.borderless)
                        .disabled(editingWidgetDeviceIDs.isEmpty)
                    }

                    if filteredEditingDevices.isEmpty {
                        Text("No devices match your search.")
                            .font(HBTypography.body(size: 13, weight: .medium))
                            .foregroundStyle(HBPalette.textSecondary)
                    } else {
                        ForEach(filteredEditingDevices) { device in
                            Button {
                                toggleEditingWidgetDeviceSelection(device.id)
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: editingWidgetDeviceIDs.contains(device.id) ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(
                                            editingWidgetDeviceIDs.contains(device.id)
                                                ? HBPalette.accentBlue
                                                : HBPalette.textMuted
                                        )
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(device.name)
                                            .foregroundStyle(HBPalette.textPrimary)
                                        Text("\(device.displayRoom) • \(device.type)")
                                            .font(HBTypography.body(size: 12, weight: .medium))
                                            .foregroundStyle(HBPalette.textSecondary)
                                        Text(device.selectionSourceLabel)
                                            .font(HBTypography.body(size: 11, weight: .semibold))
                                            .foregroundStyle(HBPalette.textMuted)
                                    }
                                    Spacer()
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(HBPageBackground().ignoresSafeArea())
            .navigationTitle("Edit Devices")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        resetDevicesWidgetEditor()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        applyDevicesWidgetEdits()
                    }
                    .disabled(editingWidgetDeviceIDs.isEmpty)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func widgetSystemImage(_ type: DashboardWidgetType) -> String {
        switch type {
        case .hero: return "house"
        case .summary: return "square.grid.2x2"
        case .security: return "shield"
        case .favoriteScenes: return "play.fill"
        case .favoriteDevices: return "heart.fill"
        case .weather: return "cloud.sun.fill"
        case .voiceCommand: return "waveform"
        case .devices: return "square.grid.3x2.fill"
        case .device: return "lightbulb.max"
        }
    }

    private func defaultWidgetSize(for type: DashboardWidgetType) -> DashboardWidgetSize {
        switch type {
        case .hero, .summary:
            return .full
        case .devices:
            return .full
        case .device:
            return .small
        case .weather:
            return .medium
        default:
            return .medium
        }
    }

    private func columnSpan(for size: DashboardWidgetSize, columnCount: Int) -> Int {
        switch columnCount {
        case 4:
            switch size {
            case .small: return 1
            case .medium: return 2
            case .large: return 3
            case .full: return 4
            }
        case 3:
            switch size {
            case .small: return 1
            case .medium: return 2
            case .large, .full: return 3
            }
        case 2:
            switch size {
            case .small, .medium: return 1
            case .large, .full: return 2
            }
        default:
            return 1
        }
    }

    private func summaryColumns(for size: DashboardWidgetSize) -> [GridItem] {
        if dashboardDynamicTypeSize.isAccessibilitySize { return [GridItem(.flexible(), spacing: 10)] }
        switch size {
        case .small:
            return [GridItem(.flexible(), spacing: 10)]
        case .medium:
            return [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]
        case .large:
            return Array(repeating: GridItem(.flexible(), spacing: 10), count: min(3, dashboardGridColumnCount))
        case .full:
            return Array(repeating: GridItem(.flexible(), spacing: 10), count: min(4, max(2, dashboardGridColumnCount)))
        }
    }

    private func favoriteDeviceColumns(for widget: DashboardWidgetItem) -> [GridItem] {
        let count: Int
        switch widget.size {
        case .small:
            count = 1
        case .medium:
            count = min(2, max(1, dashboardGridColumnCount))
        case .large:
            count = min(3, max(1, dashboardGridColumnCount))
        case .full:
            count = min(4, max(1, dashboardGridColumnCount))
        }

        return Array(repeating: GridItem(.flexible(), spacing: 10), count: max(1, count))
    }

    private func devicesWidgetColumns(availableWidth: CGFloat) -> [GridItem] {
        // The widget can occupy only a fraction of an iPad or desktop-width dashboard.
        // Keep controls readable using its actual content width, not the screen width.
        let count = dashboardDynamicTypeSize.isAccessibilitySize
            ? 1 : max(1, Int((availableWidth + 10) / (minimumDeviceCardWidth + 10)))
        return Array(repeating: GridItem(.flexible(minimum: 0), spacing: 10, alignment: .top), count: count)
    }

    private func favoriteDeviceCardSize(for widget: DashboardWidgetItem, device: DeviceItem) -> DashboardFavoriteDeviceCardSize {
        if let size = widget.settings.favoriteDeviceSizes[device.id] {
            return size
        }

        return device.type == "thermostat" ? .medium : .small
    }

    private func setFavoriteDeviceCardSize(widgetID: String, deviceID: String, size: DashboardFavoriteDeviceCardSize) {
        updateWidget(widgetID) { current in
            current.settings.favoriteDeviceSizes[deviceID] = size
        }
    }

    private func deviceCardSize(for widgetSize: DashboardWidgetSize) -> DashboardFavoriteDeviceCardSize {
        switch widgetSize {
        case .small:
            return .small
        case .medium:
            return .medium
        case .large, .full:
            return .large
        }
    }

    private func weatherTaskKey(for widget: DashboardWidgetItem) -> String {
        let mode = widget.settings.weatherLocationMode
        switch mode {
        case .saved:
            return "saved"
        case .custom:
            return "custom:\(widget.settings.weatherLocationQuery?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "")"
        case .auto:
            if let coordinate = locationManager.coordinate {
                return String(format: "auto:%.2f:%.2f", coordinate.latitude, coordinate.longitude)
            }
            if let error = locationManager.errorMessage, !error.isEmpty {
                return "auto:error:\(error)"
            }
            return "auto:pending"
        }
    }

    private func refreshWeather(
        for widget: DashboardWidgetItem,
        forceTempestSync: Bool = true,
        refreshIndoorAir: Bool = true,
        forceIndoorAirSync: Bool = true
    ) async {
        weatherRequestKeyByWidgetID.removeValue(forKey: widget.id)
        await loadWeather(
            for: widget,
            force: true,
            forceTempestSync: forceTempestSync,
            refreshIndoorAir: refreshIndoorAir,
            forceIndoorAirSync: forceIndoorAirSync
        )
    }

    private func refreshVisibleWeatherWidgets(
        force: Bool,
        forceTempestSync: Bool = false,
        refreshIndoorAir: Bool = true
    ) async {
        for widget in visibleWeatherWidgets {
            if force {
                await refreshWeather(
                    for: widget,
                    forceTempestSync: forceTempestSync,
                    refreshIndoorAir: refreshIndoorAir,
                    forceIndoorAirSync: false
                )
            } else {
                await loadWeather(for: widget, force: false, refreshIndoorAir: refreshIndoorAir)
            }
        }
    }

    private func loadWeather(
        for widget: DashboardWidgetItem,
        force: Bool = false,
        forceTempestSync: Bool = false,
        refreshIndoorAir: Bool = true,
        forceIndoorAirSync: Bool = false
    ) async {
        let taskKey = weatherTaskKey(for: widget)

        if !force,
           weatherRequestKeyByWidgetID[widget.id] == taskKey,
           weatherByWidgetID[widget.id] != nil {
            return
        }

        if previewMode {
            weatherByWidgetID[widget.id] = DashboardWeatherSnapshot.preview(
                mode: widget.settings.weatherLocationMode,
                query: widget.settings.weatherLocationQuery,
                includeTempest: Self.previewWeatherSource() == "tempest"
            )
            weatherErrorsByWidgetID[widget.id] = nil
            weatherRequestKeyByWidgetID[widget.id] = taskKey
            return
        }

        if widget.settings.weatherLocationMode == .auto && locationManager.coordinate == nil {
            if !locationManager.isRequesting, locationManager.errorMessage == nil {
                locationManager.requestLocation()
            }
            return
        }

        if weatherLoadingWidgetIDs.contains(widget.id) {
            return
        }

        weatherLoadingWidgetIDs.insert(widget.id)
        defer { weatherLoadingWidgetIDs.remove(widget.id) }

        do {
            var query: [URLQueryItem] = []

            switch widget.settings.weatherLocationMode {
            case .saved:
                break
            case .custom:
                let trimmedQuery = widget.settings.weatherLocationQuery?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !trimmedQuery.isEmpty {
                    query.append(URLQueryItem(name: "address", value: trimmedQuery))
                }
            case .auto:
                guard let coordinate = locationManager.coordinate else {
                    return
                }

                let approximateLatitude = (coordinate.latitude * 100).rounded() / 100
                let approximateLongitude = (coordinate.longitude * 100).rounded() / 100
                query.append(URLQueryItem(name: "latitude", value: String(approximateLatitude)))
                query.append(URLQueryItem(name: "longitude", value: String(approximateLongitude)))
                query.append(URLQueryItem(name: "label", value: "Current location"))
            }

            if forceTempestSync {
                query.append(URLQueryItem(name: "forceTempestSync", value: "true"))
            }
            if forceIndoorAirSync {
                query.append(URLQueryItem(name: "forceIndoorAirSync", value: "true"))
            }
            if refreshIndoorAir {
                query.append(URLQueryItem(name: "refreshIndoorAir", value: "true"))
            }

            let requestBody = Dictionary(
                uniqueKeysWithValues: query.compactMap { item in
                    item.value.map { (item.name, $0) }
                }
            )
            let response = try await session.apiClient.post("/api/weather/current", body: requestBody)
            let root = JSON.object(response)
            let weatherPayload = root["weather"] ?? JSON.object(root["data"])["weather"]

            guard let snapshot = DashboardWeatherSnapshot.from(weatherPayload) else {
                throw APIError.parsingFailed
            }

            try Task.checkCancellation()
            weatherByWidgetID[widget.id] = snapshot
            weatherErrorsByWidgetID[widget.id] = nil
            weatherRequestKeyByWidgetID[widget.id] = taskKey
        } catch {
            guard !Task.isCancelled, !isExpectedCancellation(error) else { return }
            weatherErrorsByWidgetID[widget.id] = error.localizedDescription
        }
    }

    private func refreshVisibleDeviceEnergyHistories() async {
        for deviceID in visibleDevicesWidgetDeviceIDs {
            await loadDeviceEnergyHistory(for: deviceID, force: false)
        }
    }

    private func loadDeviceEnergyHistory(for deviceID: String, force: Bool = false) async {
        guard !deviceID.isEmpty else {
            return
        }

        guard let device = inventory[deviceID], supportsEnergyMonitoring(device) else {
            deviceEnergySamplesByDeviceID[deviceID] = []
            return
        }

        if !force, deviceEnergySamplesByDeviceID[deviceID] != nil {
            return
        }

        if deviceEnergyLoadingDeviceIDs.contains(deviceID) {
            return
        }

        deviceEnergyLoadingDeviceIDs.insert(deviceID)
        defer { deviceEnergyLoadingDeviceIDs.remove(deviceID) }

        do {
            let response = try await session.apiClient.get(
                "/api/devices/\(deviceID)/energy-history",
                query: [
                    URLQueryItem(name: "hours", value: "6"),
                    URLQueryItem(name: "limit", value: "72")
                ]
            )
            let root = JSON.object(response)
            let data = JSON.object(root["data"])
            let samples = JSON.array(data["samples"])
                .compactMap { DashboardDeviceEnergySample.from(JSON.object($0)) }
                .sorted { $0.recordedAt < $1.recordedAt }
            deviceEnergySamplesByDeviceID[deviceID] = samples
        } catch {
            deviceEnergySamplesByDeviceID[deviceID] = []
        }
    }

    private func minimumHeight(for size: DashboardWidgetSize) -> CGFloat? {
        switch size {
        case .small: return 120
        case .medium: return 180
        case .large: return 240
        case .full: return nil
        }
    }

    private func dashboardHeader(for widget: DashboardWidgetItem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Home overview")
                .font(HBTypography.body(.caption2, weight: .bold))
                .textCase(.uppercase)
                .tracking(2.5)
                .foregroundStyle(HBPalette.textSecondary)
            HBDashboardWelcomeTitle()
            Text("Your home, at a glance.")
                .font(HBTypography.body(.subheadline))
                .foregroundStyle(HBPalette.textSecondary)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    ForEach(Array(heroBadgeTexts.enumerated()), id: \.offset) { index, text in dashboardOverviewBadge(text, symbol: ["power", "mic", "heart"][index]) }
                }
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(heroBadgeTexts.enumerated()), id: \.offset) { index, text in dashboardOverviewBadge(text, symbol: ["power", "mic", "heart"][index]) }
                }
            }
            .padding(.top, 4)

        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func dashboardOverviewBadge(_ text: String, symbol: String) -> some View {
        Label(text, systemImage: symbol)
            .font(HBTypography.body(.caption2, weight: .medium))
            .foregroundStyle(HBPalette.textPrimary)
            .padding(.horizontal, 9)
            .padding(.vertical, 7)
            .background(HBPalette.panelSoft.opacity(0.5), in: Capsule())
            .overlay(Capsule().stroke(HBPalette.panelStrokeStrong.opacity(0.5), lineWidth: 1))
    }

    private func metricCard(
        title: String, value: String, subtitle: String, icon: String,
        colors: [Color], accent: Color, compact: Bool
    ) -> some View {
        HBDashboardMetric(title: title, value: value, detail: subtitle, symbol: icon, accent: accent)
    }

    private func securityPanel(for widget: DashboardWidgetItem, availableWidth: CGFloat) -> some View {
        let compact = widget.size == .small
        let stackedHeaders = expandsDashboardLists || availableWidth < (usesTabletDashboard ? 420 : 440)
        let insetWidth = max(availableWidth - (compact ? 24 : 28), 1)
        let sensorColumns = securityColumns(availableWidth: availableWidth, minimumWidth: usesTabletDashboard ? 132 : minimumDeviceCardWidth, maximumCount: 3)
        let sensorWidth = (availableWidth - CGFloat(sensorColumns.count - 1) * 8) / CGFloat(sensorColumns.count)
        let sensorFooterParts = [
            securityZonesTotal > 0 ? "\(securityZonesActive)/\(securityZonesTotal) active" : "No sensors detected",
            securityMonitoredSensorCount > 0 ? "\(securityMonitoredSensorCount) monitored" : nil,
            securityOfflineSensorCount > 0 ? "\(securityOfflineSensorCount) offline" : nil,
            securityLowBatterySensorCount > 0 ? "\(securityLowBatterySensorCount) low battery" : nil
        ].compactMap { $0 }

        return VStack(alignment: .leading, spacing: compact ? 10 : 12) {
            securityAlarmStateTile(compact: compact, stacked: stackedHeaders)

            VStack(alignment: .leading, spacing: 12) {
                if stackedHeaders {
                    VStack(alignment: .leading, spacing: 8) {
                        securitySensorHeaderText()
                        securitySensorHeaderControls()
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        securitySensorHeaderText()

                        Spacer(minLength: 8)

                        securitySensorHeaderControls()
                    }
                }

                HBDashboardList(expanded: expandsDashboardLists, maximumHeight: securityListHeight(for: widget.size)) {
                    VStack(alignment: .leading, spacing: 10) {
                        if visibleSecuritySensors.isEmpty && !securitySensors.isEmpty {
                            securityEmptyStateRow(
                                title: "No sensors selected",
                                subtitle: "Use the sensor menu to choose which security sensors appear here."
                            )
                        } else if securitySensors.isEmpty {
                            securityEmptyStateRow(
                                title: "No security sensors found yet",
                    subtitle: securitySmartThingsPlatformEnabled
                        ? "Add security sensors or sync SmartThings devices to populate this panel."
                        : "Add security sensors to populate this panel."
                            )
                        } else {
                            LazyVGrid(columns: sensorColumns, spacing: 8) {
                                ForEach(visibleSecuritySensors) { sensor in
                                    securitySensorRow(sensor, availableWidth: sensorWidth)
                                }
                            }
                        }
                    }
                }

                Text(sensorFooterParts.joined(separator: " • "))
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(dashboardInset(cornerRadius: compact ? 14 : 16))
            }

            VStack(alignment: .leading, spacing: 10) {
                if stackedHeaders {
                    VStack(alignment: .leading, spacing: 8) {
                        securitySirenOutputHeaderText()
                        securitySirenOutputHeaderControls()
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        securitySirenOutputHeaderText()
                            .frame(maxWidth: .infinity, alignment: .leading)

                        Spacer(minLength: 8)

                        securitySirenOutputHeaderControls()
                    }
                }

                if selectedSecuritySirenOutputs.isEmpty {
                    securityEmptyStateRow(
                        title: "No sirens selected",
                        subtitle: "Use the siren menu to choose alarm sirens."
                    )
                } else {
                    LazyVGrid(columns: securityColumns(availableWidth: insetWidth, minimumWidth: minimumSecurityControlWidth, maximumCount: min(3, selectedSecuritySirenOutputCount)), spacing: 8) {
                        ForEach(selectedSecuritySirenOutputs) { siren in
                            securitySirenOutputTile(siren, compact: compact)
                        }
                    }
                }
            }
            .padding(compact ? 12 : 14)
            .background(dashboardInset(cornerRadius: compact ? 16 : 18))

            VStack(alignment: .leading, spacing: 12) {
                if stackedHeaders {
                    VStack(alignment: .leading, spacing: 8) {
                        securityDoorLocksHeaderText()
                        securityDoorLocksHeaderControls()
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        securityDoorLocksHeaderText()

                        Spacer(minLength: 8)

                        securityDoorLocksHeaderControls()
                    }
                }

                if securityDoorLocks.isEmpty {
                    securityEmptyStateRow(
                        title: "No door locks found yet",
                        subtitle: securitySmartThingsPlatformEnabled
                            ? "Add lock devices or sync SmartThings to populate this section."
                            : "Add lock devices to populate this section."
                    )
                } else if visibleSecurityDoorLocks.isEmpty {
                    securityEmptyStateRow(
                        title: "No door locks selected",
                        subtitle: "Use Edit to choose which locks appear here."
                    )
                } else {
                    HBDashboardList(expanded: expandsDashboardLists, maximumHeight: securityDoorLockListHeight(for: widget.size)) {
                        LazyVGrid(columns: securityColumns(availableWidth: insetWidth, minimumWidth: minimumSecurityControlWidth, maximumCount: 4), spacing: 8) {
                            ForEach(visibleSecurityDoorLocks) { doorLock in
                                securityDoorLockTile(doorLock, compact: compact)
                            }
                        }
                    }
                }
            }
            .padding(compact ? 12 : 14)
            .background(dashboardInset(cornerRadius: compact ? 16 : 18))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func securityAlarmStateTile(compact: Bool, stacked: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: compact ? 16 : 18, style: .continuous)

        return VStack(alignment: .leading, spacing: compact ? 8 : 3) {
            if stacked {
                securityAlarmStateLabels(compact: compact)

                securityAlarmHeaderActions(compact: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(alignment: .top, spacing: 10) {
                    securityAlarmStateLabels(compact: compact)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    securityAlarmHeaderActions(compact: true)
                }
            }
            if usesTabletDashboard {
                Capsule().fill(securityStatusAccent).frame(width: compact ? 38 : 46, height: 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(compact ? 12 : 14)
        .background(
            ZStack {
                dashboardInset(cornerRadius: compact ? 16 : 18, variant: securityStateBackgroundVariant)
                shape
                    .fill(securityStateBackgroundTint.opacity(securityStateBackgroundOpacity))
            }
        )
        .overlay(
            shape
                .stroke(
                    securityStatusAccent.opacity(securityStateBackgroundOpacity > 0 ? 0.72 : 0.22),
                    lineWidth: securityStateBackgroundOpacity > 0 ? 1.4 : 1
                )
        )
    }

    private func securityAlarmStateLabels(compact: Bool) -> some View {
        VStack(alignment: .leading, spacing: compact ? 0 : 1) {
            Text("Alarm State")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(usesTabletDashboard ? 2.4 : 1.0)
                .foregroundStyle(securityStateTitleColor)

            Text(securityStatusLabel)
                .font(usesTabletDashboard ? HBTypography.display(size: compact ? 24 : 28, weight: .bold) : .system(.largeTitle, design: .rounded, weight: .bold))
                .foregroundStyle(securityStateValueColor)
                .lineLimit(1)
                .minimumScaleFactor(0.7)

            Text(usesTabletDashboard ? "\(securityStatusDetail) • \(securityPlatformStatusText) • \(systemStatus)" : "\(securityStatusDetail) • \(systemStatus)")
                .font(HBTypography.body(size: compact ? 12 : 13, weight: .medium))
                .foregroundStyle(securityStateDetailColor)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func securitySensorHeaderText() -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Security Sensors")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(usesTabletDashboard ? 2.4 : 1.0)
                .foregroundStyle(HBPalette.textMuted)

            Text("Tap a sensor to open its device page.")
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func securitySirenOutputHeaderText() -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Alarm Sirens")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .tracking(0.7)
                .textCase(.uppercase)
                .foregroundStyle(HBPalette.textSecondary)
            Text("Selected sirens sound when the alarm is triggered.")
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func securityDoorLocksHeaderText() -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Door Locks")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(usesTabletDashboard ? 2.4 : 1.0)
                .foregroundStyle(HBPalette.textMuted)

            Text("Tap a lock tile to toggle locked or unlocked.")
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func securityDoorLocksHeaderBadges() -> some View {
        if selectedSecurityLockIDs != nil {
            HBBadge(
                text: "\(visibleSecurityDoorLocks.count)/\(securityDoorLockCount) shown",
                foreground: HBPalette.textPrimary,
                background: HBPalette.panelSoft.opacity(0.9),
                stroke: HBPalette.panelStrokeStrong
            )
            .fixedSize(horizontal: true, vertical: false)
        }
        if securityDoorLockCount > 0 {
            HBBadge(
                text: "\(securityLockedDoorCount)/\(securityDoorLockCount) locked",
                foreground: HBPalette.textPrimary,
                background: HBPalette.panelSoft.opacity(0.9),
                stroke: HBPalette.panelStrokeStrong
            )
            .fixedSize(horizontal: true, vertical: false)
        }
    }

    private func securityDoorLocksHeaderControls() -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                securityDoorLocksHeaderBadges()
                securityLockPickerButton()
            }

            VStack(alignment: .leading, spacing: 8) {
                securityDoorLocksHeaderBadges()
                securityLockPickerButton()
            }
        }
    }

    private func securityLockPickerButton() -> some View {
        Button {
            securityLockDraftIDs = selectedSecurityLockIDs
            isPresentingSecurityLockPicker = true
        } label: {
            Label("Edit", systemImage: "line.3.horizontal.decrease.circle")
                .font(HBTypography.body(size: 12, weight: .semibold))
                .foregroundStyle(HBPalette.textSecondary)
                .padding(.horizontal, 8)
                .frame(height: 32)
                .background(HBDeviceSurface(cornerRadius: 12, inset: true))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Edit visible door locks")
        .disabled(!previewMode && (securityLockSelectionProfileID == nil || securityLockSelectionProfileID != effectiveDashboardProfileID))
        .popover(isPresented: $isPresentingSecurityLockPicker, attachmentAnchor: .rect(.bounds), arrowEdge: .top) {
            securityLockPickerCard()
                .presentationCompactAdaptation(.popover)
                .interactiveDismissDisabled(isSavingSecurityLockSelection)
        }
    }

    private func securityLockPickerCard() -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Visible Door Locks")
                .font(HBTypography.display(size: 12, weight: .bold))
                .textCase(.uppercase)
                .tracking(1.0)
                .foregroundStyle(HBPalette.textMuted)

            Button("Show all door locks") {
                securityLockDraftIDs = nil
            }
            .buttonStyle(.bordered)

            if securityDoorLocks.isEmpty {
                Text("No door locks available.")
                    .font(HBTypography.body(size: 13, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(securityDoorLocks.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }) { lock in
                            securityLockPickerRow(lock)
                        }
                    }
                }
                .frame(maxHeight: 260)
            }

            HStack {
                Spacer()
                Button("Cancel") { isPresentingSecurityLockPicker = false }
                    .buttonStyle(.bordered)
                Button(isSavingSecurityLockSelection ? "Saving…" : "Save") {
                    Task { await persistVisibleSecurityLocks() }
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .disabled(isSavingSecurityLockSelection)
        .tint(HBPalette.accentBlue)
        .frame(width: 280, alignment: .leading)
        .padding(14)
    }

    private func securityLockPickerRow(_ lock: DashboardSecurityDoorLockItem) -> some View {
        let isSelected = securityLockDraftIDs?.contains(lock.id) ?? true

        return Button {
            let allLockIDs = Set(securityDoorLocks.map(\.id))
            var draft = securityLockDraftIDs ?? allLockIDs
            if draft.remove(lock.id) == nil {
                draft.insert(lock.id)
            }
            securityLockDraftIDs = allLockIDs.isSubset(of: draft) ? nil : draft
        } label: {
            HStack(spacing: 8) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(isSelected ? HBPalette.accentBlue : HBPalette.textMuted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(lock.name)
                        .font(HBTypography.body(size: 13, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                    if let room = lock.room {
                        Text(room)
                            .font(HBTypography.body(.caption, weight: .medium))
                            .foregroundStyle(HBPalette.textSecondary)
                    }
                }
                Spacer()
            }
            .padding(10)
            .background(HBDeviceSurface(cornerRadius: 12, inset: true))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var securityAlarmStateKey: String {
        securityStatus
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: " ", with: "")
            .replacingOccurrences(of: "_", with: "")
            .replacingOccurrences(of: "-", with: "")
    }

    private var isSecurityStayArmed: Bool {
        securityAlarmStateKey == "armedstay" || securityAlarmStateKey == "armedhome"
    }

    private var isSecurityAwayArmed: Bool {
        securityAlarmStateKey == "armedaway"
    }

    private var isSecurityArmed: Bool {
        isSecurityStayArmed || isSecurityAwayArmed || securityAlarmStateKey == "arming"
    }

    private var isSecurityTriggered: Bool {
        securityAlarmStateKey == "triggered"
    }

    private var securityStatusLabel: String {
        switch securityAlarmStateKey {
        case "disarmed":
            return "Disarmed"
        case "armedstay", "armedhome":
            return "Armed Stay"
        case "armedaway":
            return "Armed Away"
        case "triggered":
            return "Triggered"
        case "arming":
            return "Arming"
        case "disarming":
            return "Disarming"
        default:
            let trimmed = securityStatus.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "Unknown" : trimmed
        }
    }

    private var securityStatusDetail: String {
        switch securityAlarmStateKey {
        case "armedstay", "armedhome":
            return "Home perimeter mode is active"
        case "armedaway":
            return "Away mode is active"
        case "triggered":
            return "Immediate attention required"
        case "arming":
            return securitySecondsUntilArmed > 0
                ? "Arms away in \(securitySecondsUntilArmed) seconds"
                : "System is arming"
        case "disarming":
            return "System is disarming"
        default:
            return "System currently disarmed"
        }
    }

    private var securityPlatformStatusText: String {
        switch (securityHomeBrainPlatformEnabled, securitySmartThingsPlatformEnabled) {
        case (true, true):
            return "HomeBrain + SmartThings"
        case (true, false):
            return "HomeBrain native"
        case (false, true):
            return "SmartThings"
        default:
            return "No security platform"
        }
    }

    private var securityStatusAccent: Color {
        switch securityAlarmStateKey {
        case "armedstay", "armedhome":
            return HBPalette.accentYellow
        case "armedaway", "arming", "triggered":
            return HBPalette.accentRed
        default:
            return HBPalette.accentSlate
        }
    }

    private var securityStateTitleColor: Color {
        if isSecurityAwayArmed || isSecurityTriggered {
            return Color.white.opacity(0.84)
        }
        if isSecurityStayArmed {
            return Color.black.opacity(0.72)
        }
        return HBPalette.textMuted
    }

    private var securityStateValueColor: Color {
        if isSecurityAwayArmed || isSecurityTriggered {
            return .white
        }
        if isSecurityStayArmed {
            return Color.black.opacity(0.86)
        }
        return HBPalette.textPrimary
    }

    private var securityStateDetailColor: Color {
        if isSecurityAwayArmed || isSecurityTriggered {
            return Color.white.opacity(0.92)
        }
        if isSecurityStayArmed {
            return Color.black.opacity(0.76)
        }
        return HBPalette.textSecondary
    }

    private var securityStateBackgroundVariant: HBGlassVariant {
        isSecurityArmed || isSecurityTriggered ? .panelStrong : .panelSoft
    }

    private var securityStateBackgroundTint: Color {
        if isSecurityStayArmed {
            return HBPalette.accentYellow
        }
        if isSecurityAwayArmed || isSecurityTriggered {
            return HBPalette.accentRed
        }
        return .clear
    }

    private var securityStateBackgroundOpacity: Double {
        if isSecurityStayArmed {
            return 0.5
        }
        if isSecurityAwayArmed {
            return 0.58
        }
        if isSecurityTriggered {
            return 0.62
        }
        return 0
    }

    @ViewBuilder
    private func securityAlarmHeaderActions(compact: Bool) -> some View {
        if dashboardDynamicTypeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 8) {
                securityPrimaryActionSlot(compact: compact)
                if securitySmartThingsPlatformEnabled {
                    securitySyncAction(compact: compact)
                }
            }
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) {
                    securityPrimaryActionSlot(compact: compact)
                    if securitySmartThingsPlatformEnabled {
                        securitySyncAction(compact: compact)
                    }
                }

                VStack(alignment: .leading, spacing: 6) {
                    securityPrimaryActionSlot(compact: compact)
                    if securitySmartThingsPlatformEnabled {
                        securitySyncAction(compact: compact)
                    }
                }
            }
        }
    }

    private var securityPinSheet: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text(securityPinPromptTitle)
                    .font(usesTabletDashboard ? HBTypography.display(size: 20, weight: .bold) : .system(.title2, design: .rounded, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
                Text(securityPinPromptMessage)
                    .font(HBTypography.body(.subheadline))
                    .foregroundStyle(HBPalette.textSecondary)
            }

            SecureField("PIN", text: $securityPinEntry)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .font(HBTypography.display(size: 24, weight: .bold))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
                .frame(height: 54)
                .background(dashboardInset(cornerRadius: 18))
                .onChange(of: securityPinEntry) { _, newValue in
                    let filtered = String(newValue.filter(\.isNumber).prefix(8))
                    if filtered != newValue {
                        securityPinEntry = filtered
                    }
                }

            HStack(spacing: 12) {
                Button("Cancel") {
                    securityPinAction = nil
                    securityPinEntry = ""
                }
                .buttonStyle(HBSecondaryButtonStyle(compact: true))

                Button {
                    Task { await submitSecurityPinAction() }
                } label: {
                    if isSubmittingSecurityPin {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                    } else {
                        Text("Continue")
                            .frame(maxWidth: .infinity)
                    }
                }
                .buttonStyle(HBPrimaryButtonStyle(compact: true))
                .disabled(securityPinEntry.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isSubmittingSecurityPin)
            }
        }
        .padding(22)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(dashboardInset(cornerRadius: 0))
    }

    private var securityPinPromptTitle: String {
        switch securityPinAction {
        case .armStay, .armAway:
            return "Enter Security PIN"
        case .disarm:
            return "Disarm Security System"
        case .dismiss:
            return "Dismiss Alarm"
        case nil:
            return "Enter Security PIN"
        }
    }

    private var securityPinPromptMessage: String {
        switch securityPinAction {
        case .armStay:
            return "A PIN is required to arm stay."
        case .armAway:
            return "A PIN is required to arm away."
        case .disarm:
            return "A PIN is required to disarm the security system."
        case .dismiss:
            return "A PIN is required to dismiss and silence a triggered alarm."
        case nil:
            return "Enter a security PIN to continue."
        }
    }

    @ViewBuilder
    private func securityPrimaryActionSlot(compact: Bool) -> some View {
        if isSecurityTriggered {
            securityDismissAction(compact: compact)
                .frame(width: securityPrimaryActionSlotWidth(compact: compact))
        } else if isSecurityArmed {
            securityDisarmAction(compact: compact)
                .frame(width: securityPrimaryActionSlotWidth(compact: compact))
        } else {
            let layout = dashboardDynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                : AnyLayout(HStackLayout(spacing: 6))
            layout {
                securityArmStayAction(compact: compact)
                    .frame(maxWidth: .infinity)
                securityArmAwayAction(compact: compact)
                    .frame(maxWidth: .infinity)
            }
            .frame(width: securityPrimaryActionSlotWidth(compact: compact))
        }
    }

    private func securityPrimaryActionSlotWidth(compact: Bool) -> CGFloat? {
        if dashboardDynamicTypeSize.isAccessibilitySize { return nil }
        if usesPortraitCompactLayout {
            return compact ? 178 : 200
        }
        return compact ? 188 : 214
    }

    private func securityArmStayAction(compact: Bool) -> some View {
        securityAlarmActionButton(
            title: "Arm Stay",
            systemImage: "house",
            compact: compact,
            foreground: HBPalette.textPrimary,
            background: isSecurityStayArmed ? HBPalette.accentYellow.opacity(0.36) : HBPalette.accentYellow.opacity(0.18),
            stroke: isSecurityStayArmed ? HBPalette.accentYellow.opacity(0.78) : HBPalette.accentYellow.opacity(0.46),
            active: isSecurityStayArmed,
            fillsWidth: true,
            enabled: securityAlarmStateKey == "disarmed"
        ) {
            Task { await armSecurity(stay: true) }
        }
    }

    private func securityArmAwayAction(compact: Bool) -> some View {
        securityAlarmActionButton(
            title: "Arm Away",
            systemImage: "car",
            compact: compact,
            foreground: HBPalette.textPrimary,
            background: isSecurityAwayArmed ? HBPalette.accentRed.opacity(0.36) : HBPalette.accentRed.opacity(0.2),
            stroke: isSecurityAwayArmed ? HBPalette.accentRed.opacity(0.78) : HBPalette.accentRed.opacity(0.46),
            active: isSecurityAwayArmed,
            fillsWidth: true,
            enabled: securityAlarmStateKey == "disarmed"
        ) {
            Task { await armSecurity(stay: false) }
        }
    }

    private func securityDisarmAction(compact: Bool) -> some View {
        securityAlarmActionButton(
            title: "Disarm",
            systemImage: "shield.slash",
            compact: compact,
            foreground: .white,
            background: HBPalette.accentRed,
            stroke: Color.white.opacity(0.22),
            fillsWidth: true,
            prominent: true
        ) {
            Task { await disarmSecurity() }
        }
    }

    private func securityDismissAction(compact: Bool) -> some View {
        securityAlarmActionButton(
            title: "Dismiss",
            systemImage: "exclamationmark.triangle",
            compact: compact,
            foreground: .white,
            background: HBPalette.accentRed,
            stroke: Color.white.opacity(0.22),
            fillsWidth: true,
            prominent: true
        ) {
            Task { await dismissSecurityAlarm() }
        }
    }

    private func securitySyncAction(compact: Bool) -> some View {
        securityAlarmActionButton(
            title: "Sync",
            systemImage: "arrow.clockwise",
            compact: compact,
            foreground: HBPalette.textSecondary,
            background: Color.white.opacity(0.08),
            stroke: HBPalette.panelStroke.opacity(0.5)
        ) {
            Task { await syncSecurity() }
        }
    }

    private func securityAlarmActionButton(
        title: String,
        systemImage: String,
        compact: Bool,
        foreground: Color,
        background: Color,
        stroke: Color,
        active: Bool = false,
        fillsWidth: Bool = false,
        prominent: Bool = false,
        enabled: Bool = true,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            guard enabled else { return }
            action()
        } label: {
            HStack(alignment: .center, spacing: 5) {
                Image(systemName: systemImage)
                    .font(.system(size: compact ? 11 : 12, weight: .semibold))
                    .frame(width: compact ? 12 : 13, height: compact ? 12 : 13, alignment: .center)

                Text(title)
                    .font(HBTypography.body(size: compact ? 11 : 12, weight: .semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
            }
            .foregroundStyle(foreground)
            .padding(.horizontal, compact ? 10 : 12)
            .frame(maxWidth: fillsWidth ? .infinity : nil, minHeight: usesTabletDashboard && compact ? (prominent ? 34 : 30) : 44)
            .background(
                Capsule()
                    .fill(
                        prominent
                            ? LinearGradient(
                                colors: [
                                    background.opacity(0.98),
                                    background.opacity(0.86)
                                ],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                            : LinearGradient(
                                colors: [background, background],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                    )
            )
            .overlay(
                Capsule()
                    .stroke(stroke, lineWidth: 1)
            )
            .overlay(
                Capsule()
                    .stroke(Color.white.opacity(prominent ? 0.16 : 0), lineWidth: prominent ? 1 : 0)
            )
            .shadow(color: prominent ? background.opacity(0.44) : .clear, radius: prominent ? 14 : 0, x: 0, y: prominent ? 8 : 0)
            .frame(minHeight: 44, alignment: .top)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .allowsHitTesting(enabled)
        .opacity(enabled ? 1 : (active ? 1 : 0.68))
    }

    private func securityListHeight(for size: DashboardWidgetSize) -> CGFloat {
        switch size {
        case .small:
            return 220
        case .medium:
            return 250
        case .large:
            return 300
        case .full:
            return 360
        }
    }

    private func securityDoorLockListHeight(for size: DashboardWidgetSize) -> CGFloat {
        switch size {
        case .small:
            return 104
        case .medium:
            return 120
        case .large:
            return 146
        case .full:
            return 170
        }
    }

    private func securityColumns(availableWidth: CGFloat, minimumWidth: CGFloat, maximumCount: Int) -> [GridItem] {
        // A regular-size iPad can still give this widget only half (or a quarter) of its width.
        let fittingCount = max(1, Int((availableWidth + 8) / (minimumWidth + 8)))
        let count = expandsDashboardLists ? 1 : min(max(1, maximumCount), fittingCount)
        return Array(repeating: GridItem(.flexible(minimum: 0), spacing: 8, alignment: .top), count: count)
    }

    private func securitySensorHeaderControls() -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                securitySensorHeaderBadges()
                securitySensorPickerButton()
            }

            VStack(alignment: .trailing, spacing: 8) {
                HStack(spacing: 8) {
                    securitySensorHeaderBadges()
                }
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    securitySensorPickerButton()
                }
            }
        }
    }

    private func securitySirenOutputHeaderControls() -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                securitySirenOutputHeaderBadge()
                securitySirenOutputPickerButton()
            }

            VStack(alignment: .leading, spacing: 8) {
                securitySirenOutputHeaderBadge()
                securitySirenOutputPickerButton()
            }
        }
    }

    private func securitySirenOutputHeaderBadge() -> some View {
        HBBadge(
            text: "\(selectedSecuritySirenOutputCount)/\(securitySirenOutputs.count) selected",
            foreground: HBPalette.accentRed,
            background: HBPalette.accentRed.opacity(0.14),
            stroke: HBPalette.accentRed.opacity(0.26)
        )
        .fixedSize(horizontal: true, vertical: false)
    }

    private func securitySirenOutputPickerButton() -> some View {
        Button {
            isPresentingSecuritySirenPicker.toggle()
        } label: {
            Image(systemName: isSavingSecuritySirenSelection ? "arrow.triangle.2.circlepath" : "speaker.wave.2.circle")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(HBPalette.textSecondary)
                .frame(width: 32, height: 32)
                .background(dashboardInset(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .disabled(isSavingSecuritySirenSelection)
        .popover(isPresented: $isPresentingSecuritySirenPicker, attachmentAnchor: .rect(.bounds), arrowEdge: .top) {
            securitySirenOutputPickerCard()
                .presentationCompactAdaptation(.popover)
        }
    }

    private func securitySirenOutputPickerCard() -> some View {
        let preferredWidth = min(max(contentWidth > 0 ? contentWidth * 0.44 : 300, 280), 360)

        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Alarm Sirens")
                        .font(HBTypography.display(size: 12, weight: .bold))
                        .textCase(.uppercase)
                        .tracking(usesTabletDashboard ? 2.4 : 1.0)
                        .foregroundStyle(HBPalette.textMuted)

                    Text("Selected sirens sound when the alarm is triggered.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }

                Spacer(minLength: 8)

                Button("Done") {
                    isPresentingSecuritySirenPicker = false
                }
                .font(HBTypography.body(size: 12, weight: .semibold))
                .foregroundStyle(HBPalette.accentBlue)
                .buttonStyle(.plain)
            }

            if securitySirenOutputs.isEmpty {
                Text("No alarm sirens available for this security platform.")
                    .font(HBTypography.body(size: 13, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(dashboardInset(cornerRadius: 14))
            } else {
                ScrollView(.vertical, showsIndicators: false) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(securitySirenOutputs) { siren in
                            securitySirenOutputPickerRow(siren)
                        }
                    }
                }
                .frame(maxHeight: 260)
            }
        }
        .frame(width: preferredWidth, alignment: .leading)
        .padding(14)
    }

    private func securitySirenOutputSelectionKey(_ siren: DashboardSecuritySirenOutputItem) -> String {
        siren.localDeviceId ?? siren.id
    }

    private func securitySirenOutputStatusText(for siren: DashboardSecuritySirenOutputItem) -> String {
        if !siren.isOnline {
            return "Offline"
        }
        if siren.isActive {
            return "Sounding"
        }
        return siren.stateLabel.isEmpty ? "Ready" : siren.stateLabel
    }

    private func toggleSecuritySirenOutput(_ siren: DashboardSecuritySirenOutputItem) {
        let sirenKey = securitySirenOutputSelectionKey(siren)
        var selectedKeys = selectedSecuritySirenOutputIDSet

        if selectedKeys.contains(sirenKey) {
            selectedKeys.remove(sirenKey)
        } else {
            selectedKeys.insert(sirenKey)
        }

        let nextSelectedKeys = selectedKeys
        securitySirenOutputs = securitySirenOutputs.map { output in
            var mutableOutput = output
            let outputKey = securitySirenOutputSelectionKey(output)
            let shouldSelect = nextSelectedKeys.contains(outputKey)
            mutableOutput.isSelected = shouldSelect
            mutableOutput.isEnabled = shouldSelect
            return mutableOutput
        }

        Task {
            await persistSecuritySirenOutputs(Array(nextSelectedKeys).sorted())
        }
    }

    @ViewBuilder
    private func securitySensorHeaderBadges() -> some View {
        if hasCustomSecuritySensorSelection {
            HBBadge(
                text: "\(visibleSecuritySensors.count)/\(securitySensors.count) shown",
                foreground: HBPalette.textPrimary,
                background: HBPalette.panelSoft.opacity(0.9),
                stroke: HBPalette.panelStrokeStrong
            )
            .fixedSize(horizontal: true, vertical: false)
        }

        if securityAttentionSensorCount > 0 {
            HBBadge(
                text: "\(securityAttentionSensorCount) alerts",
                foreground: HBPalette.accentOrange,
                background: HBPalette.accentOrange.opacity(0.14),
                stroke: HBPalette.accentOrange.opacity(0.65)
            )
            .fixedSize(horizontal: true, vertical: false)
        }
    }

    private func securitySensorPickerButton() -> some View {
        Button {
            isPresentingSecuritySensorPicker.toggle()
        } label: {
            Image(systemName: "line.3.horizontal.decrease.circle")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(HBPalette.textSecondary)
                .frame(width: 32, height: 32)
                .background(dashboardInset(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .popover(isPresented: $isPresentingSecuritySensorPicker, attachmentAnchor: .rect(.bounds), arrowEdge: .top) {
            securitySensorPickerCard()
                .presentationCompactAdaptation(.popover)
        }
    }

    private func securitySensorPickerCard() -> some View {
        let preferredWidth = min(max(contentWidth > 0 ? contentWidth * 0.44 : 300, 280), 340)

        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Visible Sensors")
                        .font(HBTypography.display(size: 12, weight: .bold))
                        .textCase(.uppercase)
                        .tracking(usesTabletDashboard ? 2.4 : 1.0)
                        .foregroundStyle(HBPalette.textMuted)

                    Text("Grouped by assigned room.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }

                Spacer(minLength: 8)

                Button("Done") {
                    isPresentingSecuritySensorPicker = false
                }
                .font(HBTypography.body(size: 12, weight: .semibold))
                .foregroundStyle(HBPalette.accentBlue)
                .buttonStyle(.plain)
            }

            Button {
                resetVisibleSecuritySensors()
            } label: {
                Text("Show all security sensors")
                    .font(HBTypography.body(size: 13, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(dashboardInset(cornerRadius: 14))
                    .overlay(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .stroke(HBPalette.panelStrokeStrong, lineWidth: 1)
                    )
            }
            .buttonStyle(.plain)

            if securitySensors.isEmpty {
                Text("No security sensors available.")
                    .font(HBTypography.body(size: 13, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(dashboardInset(cornerRadius: 14))
            } else {
                ScrollView(.vertical, showsIndicators: false) {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(securitySensorRoomNames, id: \.self) { room in
                            let roomSensors = securitySensors
                                .filter { securitySensorRoomName($0) == room }
                                .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }

                            VStack(alignment: .leading, spacing: 7) {
                                securitySensorRoomPickerRow(room: room, sensors: roomSensors)

                                VStack(alignment: .leading, spacing: 7) {
                                    ForEach(roomSensors) { sensor in
                                        securitySensorPickerRow(sensor)
                                    }
                                }
                                .padding(.leading, 8)
                                .overlay(alignment: .leading) {
                                    Rectangle()
                                        .fill(HBPalette.panelStrokeStrong)
                                        .frame(width: 1)
                                }
                            }
                        }
                    }
                }
                .frame(maxHeight: 300)
            }
        }
        .frame(width: preferredWidth, alignment: .leading)
        .padding(14)
    }

    private func securitySensorSelectionKey(_ sensor: DashboardSecuritySensorItem) -> String {
        sensor.localDeviceId ?? sensor.id
    }

    private func securitySensorRoomName(_ sensor: DashboardSecuritySensorItem) -> String {
        let room = sensor.room?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return room.isEmpty ? "Unassigned" : room
    }

    private func resetVisibleSecuritySensors() {
        securityVisibleSensorIDs = nil
        Task {
            await persistVisibleSecuritySensors(nil)
        }
    }

    private func toggleVisibleSecuritySensor(_ sensor: DashboardSecuritySensorItem) {
        let sensorKey = securitySensorSelectionKey(sensor)
        let allSensorKeys = Array(Set(securitySensors.map(securitySensorSelectionKey))).sorted()
        var currentSelection = Set(selectedSecuritySensorIDs ?? allSensorKeys)

        if currentSelection.contains(sensorKey) {
            currentSelection.remove(sensorKey)
        } else {
            currentSelection.insert(sensorKey)
        }

        applyVisibleSecuritySensorSelection(currentSelection, allSensorKeys: allSensorKeys)
    }

    private func toggleVisibleSecuritySensorRoom(_ sensors: [DashboardSecuritySensorItem]) {
        let allSensorKeys = Array(Set(securitySensors.map(securitySensorSelectionKey))).sorted()
        let roomSensorKeys = Set(sensors.map(securitySensorSelectionKey))
        var currentSelection = Set(selectedSecuritySensorIDs ?? allSensorKeys)
        let roomIsSelected = roomSensorKeys.allSatisfy { currentSelection.contains($0) }

        roomSensorKeys.forEach { sensorKey in
            if roomIsSelected {
                currentSelection.remove(sensorKey)
            } else {
                currentSelection.insert(sensorKey)
            }
        }

        applyVisibleSecuritySensorSelection(currentSelection, allSensorKeys: allSensorKeys)
    }

    private func applyVisibleSecuritySensorSelection(_ currentSelection: Set<String>, allSensorKeys: [String]) {
        if currentSelection.count == allSensorKeys.count && allSensorKeys.allSatisfy({ currentSelection.contains($0) }) {
            securityVisibleSensorIDs = nil
            Task {
                await persistVisibleSecuritySensors(nil)
            }
            return
        }

        let nextSelection = allSensorKeys.filter { currentSelection.contains($0) }
        securityVisibleSensorIDs = nextSelection
        Task {
            await persistVisibleSecuritySensors(nextSelection)
        }
    }

    private func securitySensorRoomPickerRow(room: String, sensors: [DashboardSecuritySensorItem]) -> some View {
        let selectedSet = selectedSecuritySensorIDSet ?? Set(securitySensors.map(securitySensorSelectionKey))
        let selectedCount = sensors.filter { selectedSet.contains(securitySensorSelectionKey($0)) }.count
        let roomIsSelected = selectedCount == sensors.count

        return Button {
            toggleVisibleSecuritySensorRoom(sensors)
        } label: {
            HStack(spacing: 9) {
                Image(systemName: roomIsSelected ? "checkmark.square.fill" : "square")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(roomIsSelected ? HBPalette.accentBlue : HBPalette.textMuted)

                Image(systemName: "house")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(HBPalette.textSecondary)

                Text(room)
                    .font(HBTypography.body(size: 12, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(1)

                Spacer(minLength: 8)

                Text("\(selectedCount)/\(sensors.count)")
                    .font(HBTypography.body(size: 10, weight: .semibold))
                    .foregroundStyle(HBPalette.textSecondary)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func securitySensorIconName(_ sensorType: String) -> String {
        switch sensorType {
        case "motion":
            return "waveform.path.ecg"
        case "flood":
            return "drop.fill"
        case "co":
            return "bolt.fill"
        case "smoke", "glass", "panic":
            return "exclamationmark.triangle.fill"
        case "doorWindow":
            return "door.left.hand.open"
        default:
            return "shield"
        }
    }

    private func compactSecurityStatusText(for sensor: DashboardSecuritySensorItem) -> String {
        if !sensor.isOnline {
            return "Offline"
        }
        if sensor.isBypassed {
            return "Bypassed"
        }
        return sensor.stateLabel
    }

    private func compactSecurityStatusTint(for sensor: DashboardSecuritySensorItem) -> Color {
        if !sensor.isOnline || !sensor.isAvailable {
            return .red.opacity(0.95)
        }
        if sensor.isBypassed || sensor.isActive {
            return HBPalette.accentOrange
        }
        return HBPalette.accentGreen
    }

    private func compactSecurityBatterySymbolName(for sensor: DashboardSecuritySensorItem) -> String {
        guard let batteryLevel = sensor.batteryLevel else {
            return "battery.0"
        }

        switch batteryLevel {
        case 88...:
            return "battery.100"
        case 63...87:
            return "battery.75"
        case 38...62:
            return "battery.50"
        case 13...37:
            return "battery.25"
        default:
            return "battery.0"
        }
    }

    private func securityStateLabel(sensorType: String, isActive: Bool, isAvailable: Bool) -> String {
        guard isAvailable else {
            return "Unavailable"
        }

        switch sensorType {
        case "doorWindow":
            return isActive ? "Open" : "Closed"
        case "motion":
            return isActive ? "Motion" : "Clear"
        case "flood":
            return isActive ? "Wet" : "Dry"
        case "glass":
            return isActive ? "Alert" : "Clear"
        default:
            return isActive ? "Alert" : "Normal"
        }
    }

    private func securitySensorTypeLabel(for sensorType: String) -> String {
        switch sensorType {
        case "doorWindow":
            return "Door / Window"
        case "motion":
            return "Motion"
        case "flood":
            return "Flood"
        case "glass":
            return "Glass"
        case "smoke":
            return "Smoke"
        case "co":
            return "CO"
        case "panic":
            return "Panic"
        default:
            return "Security"
        }
    }

    private func securitySensorBadgeColors(for sensor: DashboardSecuritySensorItem) -> (foreground: Color, background: Color, stroke: Color) {
        if !sensor.isAvailable || !sensor.isOnline {
            return (.red.opacity(0.95), Color.red.opacity(0.12), Color.red.opacity(0.58))
        }
        if sensor.isActive {
            return (HBPalette.accentOrange, HBPalette.accentOrange.opacity(0.14), HBPalette.accentOrange.opacity(0.6))
        }
        return (HBPalette.accentGreen, HBPalette.accentGreen.opacity(0.14), HBPalette.accentGreen.opacity(0.58))
    }

    private func securitySensorIconColors(for sensor: DashboardSecuritySensorItem) -> (foreground: Color, background: Color) {
        let badgeColors = securitySensorBadgeColors(for: sensor)
        return (badgeColors.foreground, badgeColors.background)
    }

    private func securityBatteryTint(_ sensor: DashboardSecuritySensorItem) -> Color {
        switch sensor.batteryState {
        case "critical":
            return .red.opacity(0.92)
        case "low":
            return HBPalette.accentOrange
        default:
            return HBPalette.textSecondary
        }
    }

    private func securityDoorLockBadgeColors(for doorLock: DashboardSecurityDoorLockItem) -> (foreground: Color, background: Color, stroke: Color) {
        if !doorLock.isOnline {
            return (.red.opacity(0.95), Color.red.opacity(0.12), Color.red.opacity(0.58))
        }
        if doorLock.isLocked {
            return (HBPalette.accentGreen, HBPalette.accentGreen.opacity(0.14), HBPalette.accentGreen.opacity(0.58))
        }
        return (HBPalette.accentOrange, HBPalette.accentOrange.opacity(0.14), HBPalette.accentOrange.opacity(0.6))
    }

    private func securitySirenOutputTile(_ siren: DashboardSecuritySirenOutputItem, compact: Bool) -> some View {
        let tint = siren.isOnline ? HBPalette.accentRed : HBPalette.textMuted

        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Text(siren.name)
                    .font(HBTypography.body(size: compact ? 11 : 12, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)

                Spacer(minLength: 4)

                Image(systemName: siren.isActive ? "speaker.wave.3.fill" : "speaker.wave.2.fill")
                    .font(.system(size: compact ? 12 : 13, weight: .semibold))
                    .foregroundStyle(tint)
            }

            Text(siren.isOnline ? siren.stateLabel : "Offline")
                .font(HBTypography.body(size: 10, weight: .semibold))
                .foregroundStyle(tint)
                .lineLimit(1)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, compact ? 8 : 9)
        .frame(maxWidth: .infinity, minHeight: compact ? 60 : 66, alignment: .leading)
        .background(dashboardInset(cornerRadius: compact ? 12 : 14))
        .overlay(
            RoundedRectangle(cornerRadius: compact ? 12 : 14, style: .continuous)
                .stroke(tint.opacity(0.32), lineWidth: 1)
        )
    }

    private func securitySirenOutputPickerRow(_ siren: DashboardSecuritySirenOutputItem) -> some View {
        let sirenKey = securitySirenOutputSelectionKey(siren)
        let isSelected = selectedSecuritySirenOutputIDSet.contains(sirenKey)
        let statusText = securitySirenOutputStatusText(for: siren)
        let statusTint = siren.isOnline ? HBPalette.accentGreen : HBPalette.textMuted

        return Button {
            toggleSecuritySirenOutput(siren)
        } label: {
            HStack(spacing: 10) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(isSelected ? HBPalette.accentRed : HBPalette.textMuted)

                VStack(alignment: .leading, spacing: 3) {
                    Text(siren.name)
                        .font(HBTypography.body(size: 13, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(1)

                    Text([siren.room, siren.source].compactMap { $0 }.joined(separator: " • "))
                        .font(HBTypography.body(size: 11, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                        .lineLimit(1)
                }

                Spacer(minLength: 8)

                Text(statusText)
                    .font(HBTypography.body(size: 11, weight: .semibold))
                    .foregroundStyle(statusTint)
                    .lineLimit(1)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(dashboardInset(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(isSelected ? HBPalette.accentRed.opacity(0.5) : HBPalette.panelStrokeStrong, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .disabled(isSavingSecuritySirenSelection)
    }

    private func securityEmptyStateRow(title: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(HBTypography.body(size: 15, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
            Text(subtitle)
                .font(HBTypography.body(size: 13, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(dashboardInset(cornerRadius: 16))
    }

    private func securitySensorPickerRow(_ sensor: DashboardSecuritySensorItem) -> some View {
        let sensorKey = securitySensorSelectionKey(sensor)
        let isVisible = selectedSecuritySensorIDSet?.contains(sensorKey) ?? true

        return Button {
            toggleVisibleSecuritySensor(sensor)
        } label: {
            HStack(spacing: 10) {
                Image(systemName: isVisible ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(isVisible ? HBPalette.accentBlue : HBPalette.textMuted)

                Text(sensor.name)
                    .font(HBTypography.body(size: 13, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(1)

                Spacer(minLength: 8)

                Text(compactSecurityStatusText(for: sensor))
                    .font(HBTypography.body(size: 11, weight: .semibold))
                    .foregroundStyle(HBPalette.textSecondary)
                    .lineLimit(1)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(dashboardInset(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(isVisible ? HBPalette.accentBlue.opacity(0.45) : HBPalette.panelStrokeStrong, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func securitySensorRow(_ sensor: DashboardSecuritySensorItem, availableWidth: CGFloat) -> some View {
        let canOpenDevice = sensor.localDeviceId != nil
        let tone = compactSecurityStatusTint(for: sensor)
        let rowLayout = availableWidth >= minimumDeviceCardWidth
            ? AnyLayout(HStackLayout(alignment: .center, spacing: 12))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))

        return Button {
            guard let deviceID = sensor.localDeviceId else { return }
            onOpenDevice?(deviceID)
        } label: {
            if usesTabletDashboard {
                let compact = availableWidth < 135
                ViewThatFits(in: .horizontal) {
                    tabletSensorDetails(sensor, compact: compact, batteryBelow: false, tone: tone)
                    tabletSensorDetails(sensor, compact: compact, batteryBelow: true, tone: tone)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, compact ? 8 : 9)
                .frame(maxWidth: .infinity, minHeight: compact ? 64 : 70, alignment: .leading)
                .background(HBGlassBackground(cornerRadius: compact ? 12 : 14, variant: .panelSoft))
                .overlay(
                    RoundedRectangle(cornerRadius: compact ? 12 : 14, style: .continuous)
                        .stroke(
                            canOpenDevice
                                ? tone.opacity(0.32)
                                : HBPalette.panelStroke.opacity(0.45),
                            lineWidth: 1
                        )
                )
                .opacity(canOpenDevice ? 1 : 0.84)
            } else {
                rowLayout {
                    HBDeviceSymbol(
                        symbol: sensor.sensorType == "motion" ? "sensor.tag.radiowaves.forward" : "door.left.hand.closed",
                        accent: tone,
                        glowingLight: false
                    )
                    VStack(alignment: .leading, spacing: 4) {
                        Text(sensor.name)
                            .font(HBTypography.body(.subheadline, weight: .semibold))
                            .foregroundStyle(HBPalette.textPrimary)
                            .fixedSize(horizontal: false, vertical: true)
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 6) {
                                securitySensorStatus(sensor, tone: tone)
                                Spacer(minLength: 0)
                                if let batteryLevel = sensor.batteryLevel {
                                    HBBatteryIndicator(percent: batteryLevel, compact: true)
                                        .fixedSize()
                                }
                            }
                            VStack(alignment: .leading, spacing: 4) {
                                securitySensorStatus(sensor, tone: tone)
                                if let batteryLevel = sensor.batteryLevel {
                                    HBBatteryIndicator(percent: batteryLevel, compact: true)
                                }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(12)
                .frame(maxWidth: .infinity, minHeight: 76, alignment: .leading)
                .background(dashboardInset(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(tone.opacity(0.22), lineWidth: 1))
            }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("dashboard-sensor-\(sensor.id)")
        .disabled(!canOpenDevice)
    }

    private func tabletSensorDetails(_ sensor: DashboardSecuritySensorItem, compact: Bool, batteryBelow: Bool, tone: Color) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .top, spacing: 6) {
                Text(sensor.name)
                    .font(HBTypography.body(size: compact ? 12 : 13.5, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: !batteryBelow, vertical: true)
                if !batteryBelow, let battery = sensor.batteryLevel {
                    Spacer(minLength: 0)
                    HBBatteryIndicator(percent: battery, compact: true).fixedSize()
                }
            }
            HStack(spacing: 4) {
                Text(compactSecurityStatusText(for: sensor))
                    .font(HBTypography.body(size: 10, weight: .semibold))
                    .foregroundStyle(tone)
                    .lineLimit(1)
                if batteryBelow, let battery = sensor.batteryLevel {
                    Spacer(minLength: 0)
                    HBBatteryIndicator(percent: battery, compact: true).fixedSize()
                }
            }
        }
    }

    private func securitySensorStatus(_ sensor: DashboardSecuritySensorItem, tone: Color) -> some View {
        Text(compactSecurityStatusText(for: sensor))
            .font(HBTypography.body(.caption))
            .foregroundStyle(tone)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func securityDoorLockTile(_ doorLock: DashboardSecurityDoorLockItem, compact: Bool) -> some View {
        let badgeColors = securityDoorLockBadgeColors(for: doorLock)
        let controlDeviceID = doorLock.localDeviceId ?? doorLock.id
        let isPending = pendingControlDeviceIds.contains(controlDeviceID)
        let canToggle = (doorLock.localDeviceId != nil) && doorLock.isOnline && !isPending
        let action = doorLock.isLocked ? "unlock" : "lock"

        return Button {
            guard canToggle, let deviceID = doorLock.localDeviceId else { return }
            Task { await handleDeviceControl(deviceId: deviceID, action: action) }
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top, spacing: 8) {
                    Text(doorLock.name)
                        .font(usesTabletDashboard ? HBTypography.body(size: compact ? 11 : 12, weight: .semibold) : HBTypography.body(.subheadline, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)

                    Spacer(minLength: 4)

                    if isPending {
                        ProgressView()
                            .controlSize(.small)
                    } else {
                        Image(systemName: doorLock.isLocked ? "lock.fill" : "lock.open.fill")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(badgeColors.foreground)
                    }
                }

                Text(!doorLock.isOnline ? "Offline" : doorLock.stateLabel)
                    .font(usesTabletDashboard ? HBTypography.body(size: 10, weight: .semibold) : HBTypography.body(.caption))
                    .foregroundStyle(badgeColors.foreground)
                    .lineLimit(1)
            }
            .padding(.horizontal, 9)
            .padding(.vertical, compact ? 9 : 10)
            .frame(maxWidth: .infinity, minHeight: compact ? 66 : 72, alignment: .leading)
            .background(dashboardInset(cornerRadius: compact ? 14 : 16))
            .overlay(
                RoundedRectangle(cornerRadius: compact ? 14 : 16, style: .continuous)
                    .stroke(canToggle ? HBPalette.panelStrokeStrong : HBPalette.panelStroke.opacity(0.45), lineWidth: 1)
            )
            .opacity(canToggle || !doorLock.isOnline || isPending ? 1 : 0.9)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("dashboard-lock-\(doorLock.id)")
        .disabled(!canToggle)
    }

    private func weatherWidget(for widget: DashboardWidgetItem, availableWidth: CGFloat) -> some View {
        let compact = widget.size == .small
        let condensed = widget.size == .small || widget.size == .medium
        let tabletCompactWeatherGrid = widget.size == .medium && dashboardGridColumnCount == 2 && !usesPortraitCompactLayout
        let compactWeatherHeader = compact || tabletCompactWeatherGrid
        let stackedHeroLayout = availableWidth < 600 || expandsDashboardLists
        let headlineFontSize: CGFloat = usesTabletDashboard ? (compact ? 34 : (tabletCompactWeatherGrid ? 38 : 42)) : (compact ? 44 : 56)
        let weatherGlyphSize: CGFloat = compact ? 36 : (tabletCompactWeatherGrid ? 38 : 44)
        let weatherGlyphFrame: CGFloat = compact ? 50 : (tabletCompactWeatherGrid ? 54 : 58)
        let snapshot = weatherByWidgetID[widget.id]
        let error = weatherErrorsByWidgetID[widget.id]

        return VStack(alignment: .leading, spacing: condensed ? 12 : 14) {
            if let snapshot {
                Group {
                    if usesTabletDashboard && tabletCompactWeatherGrid && availableWidth >= 410 {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .top, spacing: 12) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Local Forecast")
                                        .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                                        .textCase(.uppercase)
                                        .tracking(usesTabletDashboard ? 2.4 : 1.0)
                                        .foregroundStyle(HBPalette.textMuted)

                                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                                        Text(formattedTemperature(snapshot.displayTemperatureF))
                                            .font(HBTypography.body(size: headlineFontSize, weight: .bold))
                                            .foregroundStyle(HBPalette.textPrimary)
                                            .lineLimit(1)
                                            .minimumScaleFactor(0.78)

                                        Text("Feels like \(formattedTemperature(snapshot.displayFeelsLikeF))")
                                            .font(HBTypography.body(size: 14, weight: .medium))
                                            .foregroundStyle(HBPalette.textSecondary)
                                            .lineLimit(1)
                                            .minimumScaleFactor(0.82)
                                    }
                                }

                                Spacer(minLength: 8)

                                VStack(alignment: .trailing, spacing: 6) {
                                    weatherOutdoorClimateRow(
                                        snapshot: snapshot,
                                        widgetID: widget.id,
                                        compact: true,
                                        includeIcon: true,
                                        weatherGlyphSize: weatherGlyphSize,
                                        weatherGlyphFrame: weatherGlyphFrame
                                    )

                                    weatherIndoorClimateRow(
                                        widgetID: widget.id,
                                        indoorAir: snapshot.indoorAir,
                                        compact: true
                                    )
                                }
                            }

                            HStack(alignment: .top, spacing: 12) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(snapshot.condition)
                                        .font(HBTypography.body(size: 15, weight: .semibold))
                                        .foregroundStyle(HBPalette.textPrimary)

                                    Label(snapshot.locationName, systemImage: "mappin.and.ellipse")
                                        .font(HBTypography.body(size: 13, weight: .medium))
                                        .foregroundStyle(HBPalette.textSecondary)
                                        .lineLimit(1)

                                    HBWeatherSyncCaption(value: snapshot.lastSyncedAt)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }

                                Spacer(minLength: 8)

                                HStack(spacing: 5) {
                                    if let tempest = snapshot.tempest {
                                        HBTempestBatteryBadge(volts: tempest.batteryVolts)
                                            .fixedSize(horizontal: true, vertical: false)

                                        HBBadge(
                                            text: tempest.websocketConnected ? "Tempest Live" : "Tempest Snapshot",
                                            foreground: HBPalette.textPrimary,
                                            background: HBPalette.heroCore.opacity(0.22),
                                            stroke: HBPalette.heroCore.opacity(0.42)
                                        )
                                        .fixedSize(horizontal: true, vertical: false)
                                    }

                                    weatherSourceBadge(text: snapshot.sourceBadgeLabel, compact: true)
                                        .fixedSize(horizontal: true, vertical: false)
                                }
                            }
                        }
                    } else if stackedHeroLayout {
                        weatherAdaptiveSummary(snapshot: snapshot, widgetID: widget.id, compact: compact, availableWidth: availableWidth)
                    } else {
                        HStack(alignment: .top, spacing: 12) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Local Forecast")
                                    .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                                    .textCase(.uppercase)
                                    .tracking(usesTabletDashboard ? 2.4 : 1.0)
                                    .foregroundStyle(HBPalette.textMuted)

                                HStack(alignment: .firstTextBaseline, spacing: 10) {
                                    Text(formattedTemperature(snapshot.displayTemperatureF))
                                        .font(HBTypography.body(size: headlineFontSize, weight: .bold))
                                        .foregroundStyle(HBPalette.textPrimary)

                                    if !compact {
                                        Text("Feels like \(formattedTemperature(snapshot.displayFeelsLikeF))")
                                            .font(HBTypography.body(size: 14, weight: .medium))
                                            .foregroundStyle(HBPalette.textSecondary)
                                    }
                                }

                                if compact {
                                    Text("Feels like \(formattedTemperature(snapshot.displayFeelsLikeF))")
                                        .font(HBTypography.body(size: 13, weight: .medium))
                                        .foregroundStyle(HBPalette.textSecondary)
                                }

                                Text(snapshot.condition)
                                    .font(HBTypography.body(size: compactWeatherHeader ? 15 : 17, weight: .semibold))
                                    .foregroundStyle(HBPalette.textPrimary)

                                Label(snapshot.locationName, systemImage: "mappin.and.ellipse")
                                    .font(HBTypography.body(size: 13, weight: .medium))
                                    .foregroundStyle(HBPalette.textSecondary)
                                    .lineLimit(condensed ? 1 : 2)
                            }

                            Spacer(minLength: 10)

                            VStack(alignment: .trailing, spacing: 10) {
                                weatherOutdoorClimateRow(
                                    snapshot: snapshot,
                                    widgetID: widget.id,
                                    compact: compactWeatherHeader,
                                    includeIcon: true,
                                    weatherGlyphSize: weatherGlyphSize,
                                    weatherGlyphFrame: weatherGlyphFrame
                                )

                                weatherIndoorClimateRow(
                                    widgetID: widget.id,
                                    indoorAir: snapshot.indoorAir,
                                    compact: compactWeatherHeader
                                )

                                weatherStatusBadges(snapshot: snapshot, compact: tabletCompactWeatherGrid)
                            }
                        }
                    }
                }

                let metricGridSpacing: CGFloat = tabletCompactWeatherGrid ? 8 : 10
                let metricColumns: [GridItem] = {
                    if dashboardDynamicTypeSize.isAccessibilitySize { return [GridItem(.flexible(minimum: 0))] }
                    let maximumCount = tabletCompactWeatherGrid ? 3 : (condensed ? 2 : 4)
                    let fittingCount = max(1, Int((availableWidth + metricGridSpacing) / (minimumWeatherMetricWidth + metricGridSpacing)))
                    return Array(repeating: GridItem(.flexible(minimum: 0), spacing: metricGridSpacing, alignment: .top), count: min(maximumCount, fittingCount))
                }()

                if tabletCompactWeatherGrid {
                    LazyVGrid(columns: metricColumns, spacing: metricGridSpacing) {
                        if let tempest = snapshot.tempest {
                            weatherInfoPopoverTrigger(
                                topic: .liveWind(
                                    widgetID: widget.id,
                                    speed: tempest.windAvgMph,
                                    gust: tempest.windGustMph,
                                    direction: tempest.windDirectionDeg
                                )
                            ) {
                                weatherCompactMetricTile(
                                    title: "Wind",
                                    value: formattedWind(tempest.windAvgMph),
                                    detail: formattedCompactLiveWindDetail(gust: tempest.windGustMph, direction: tempest.windDirectionDeg),
                                    accent: HBPalette.accentBlue,
                                    iconSystemName: "wind",
                                    iconColor: HBPalette.accentBlue,
                                    backgroundTint: HBPalette.heroCore,
                                    backgroundOpacity: 0.22
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .rainfall(
                                    widgetID: widget.id,
                                    total: snapshot.displayedRainTotalIn,
                                    rate: snapshot.liveRainRateInPerHr
                                )
                            ) {
                                weatherCompactMetricTile(
                                    title: "Rain",
                                    value: formattedRain(snapshot.displayedRainTotalIn),
                                    detail: snapshot.moduleTelemetry == nil
                                        ? "\(formattedRain(snapshot.liveRainRateInPerHr))/hr"
                                        : "24h total • \(formattedRain(snapshot.liveRainRateInPerHr))/hr",
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "drop",
                                    iconColor: HBPalette.accentBlue
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .pressure(
                                    widgetID: widget.id,
                                    value: tempest.pressureInHg,
                                    trend: tempestsPressureTrend(tempest.pressureTrend)
                                )
                            ) {
                                weatherCompactMetricTile(
                                    title: "Pressure",
                                    value: formattedPressure(tempest.pressureInHg),
                                    detail: formattedPressureMeaning(tempest.pressureTrend),
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "gauge",
                                    iconColor: HBPalette.accentGreen
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .station(
                                    widgetID: widget.id,
                                    name: tempest.name,
                                    room: tempest.room,
                                    websocketConnected: tempest.websocketConnected
                                )
                            ) {
                                weatherCompactMetricTile(
                                    title: "Station",
                                    value: tempest.name,
                                    detail: tempest.websocketConnected ? "Live feed" : "Snapshot",
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "waveform.path.ecg",
                                    iconColor: HBPalette.accentPurple
                                )
                            }
                        }

                        weatherInfoPopoverTrigger(
                            topic: .today(
                                widgetID: widget.id,
                                high: snapshot.highF,
                                low: snapshot.lowF,
                                condition: snapshot.todayCondition
                            )
                        ) {
                            weatherCompactMetricTile(
                                title: "Today",
                                value: "\(formattedTemperature(snapshot.highF)) / \(formattedTemperature(snapshot.lowF))",
                                detail: snapshot.todayCondition,
                                accent: HBPalette.accentBlue
                            )
                        }

                        if let indoorAir = snapshot.indoorAir {
                            weatherInfoPopoverTrigger(topic: .indoorAir(widgetID: widget.id, snapshot: indoorAir)) {
                                weatherCompactMetricTile(
                                    title: "Inside",
                                    value: formattedTemperature(indoorAir.temperatureF),
                                    detail: "\(formattedPercent(indoorAir.humidityPct)) • \(indoorAir.qualityLabel)",
                                    accent: HBPalette.accentGreen,
                                    iconSystemName: "house.fill",
                                    iconColor: HBPalette.accentGreen
                                )
                            }
                        } else {
                            weatherInfoPopoverTrigger(topic: .humidity(widgetID: widget.id, value: snapshot.displayHumidityPct)) {
                                weatherCompactMetricTile(
                                    title: "Humidity",
                                    value: formattedPercent(snapshot.displayHumidityPct),
                                    detail: formattedHumidityMeaning(snapshot.displayHumidityPct),
                                    accent: HBPalette.accentGreen
                                )
                            }
                        }

                        weatherInfoPopoverTrigger(
                            topic: .sunCycle(
                                widgetID: widget.id,
                                sunrise: snapshot.sunrise,
                                sunset: snapshot.sunset
                            )
                        ) {
                            weatherCompactSunCycleTile(sunrise: snapshot.sunrise, sunset: snapshot.sunset, accent: HBPalette.accentPurple)
                        }

                        weatherInfoPopoverTrigger(
                            topic: .rainChance(
                                widgetID: widget.id,
                                chance: snapshot.precipitationChance,
                                precipitationNow: snapshot.livePrecipitationNowIn
                            )
                        ) {
                            weatherCompactMetricTile(
                                title: "Rain %",
                                value: formattedPercent(snapshot.precipitationChance),
                                detail: rainChanceTileDetail(snapshot: snapshot),
                                accent: HBPalette.accentOrange
                            )
                        }

                        if let tempest = snapshot.tempest {
                            weatherInfoPopoverTrigger(
                                topic: .lightning(
                                    widgetID: widget.id,
                                    count: tempest.lightningCount,
                                    averageDistanceMiles: tempest.lightningAvgDistanceMiles
                                )
                            ) {
                                weatherCompactMetricTile(
                                    title: "Lightning",
                                    value: formattedLightningCount(tempest.lightningCount),
                                    detail: formattedLightningDetail(count: tempest.lightningCount, averageDistanceMiles: tempest.lightningAvgDistanceMiles),
                                    accent: HBPalette.accentPurple,
                                    iconSystemName: "bolt.fill",
                                    iconColor: HBPalette.accentPurple
                                )
                            }
                        }
                    }

                    weatherCompactSummaryStrip(snapshot: snapshot)
                } else {
                    if let tempest = snapshot.tempest {
                        let tempestColumns: [GridItem] = condensed
                            ? [GridItem(.flexible(minimum: 0), spacing: 10), GridItem(.flexible(minimum: 0), spacing: 10)]
                            : Array(repeating: GridItem(.flexible(minimum: 0), spacing: 10), count: 4)

                        LazyVGrid(columns: tempestColumns, spacing: 10) {
                            weatherInfoPopoverTrigger(
                                topic: .liveWind(
                                    widgetID: widget.id,
                                    speed: tempest.windAvgMph,
                                    gust: tempest.windGustMph,
                                    direction: tempest.windDirectionDeg
                                )
                            ) {
                                weatherLiveMetricTile(
                                    title: "Live Wind",
                                    value: formattedWind(tempest.windAvgMph),
                                    detail: formattedLiveWindDetail(gust: tempest.windGustMph, direction: tempest.windDirectionDeg),
                                    accent: HBPalette.accentBlue,
                                    iconSystemName: "wind",
                                    iconColor: HBPalette.accentBlue,
                                    backgroundTint: HBPalette.heroCore,
                                    backgroundOpacity: 0.22
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .rainfall(
                                    widgetID: widget.id,
                                    total: snapshot.displayedRainTotalIn,
                                    rate: snapshot.liveRainRateInPerHr
                                )
                            ) {
                                weatherLiveMetricTile(
                                    title: "Rainfall",
                                    value: formattedRain(snapshot.displayedRainTotalIn),
                                    detail: snapshot.moduleTelemetry == nil
                                        ? "Rate \(formattedRain(snapshot.liveRainRateInPerHr))/hr"
                                        : "24h total • \(formattedRain(snapshot.liveRainRateInPerHr))/hr",
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "drop",
                                    iconColor: HBPalette.accentBlue
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .pressure(
                                    widgetID: widget.id,
                                    value: tempest.pressureInHg,
                                    trend: tempestsPressureTrend(tempest.pressureTrend)
                                )
                            ) {
                                weatherLiveMetricTile(
                                    title: "Pressure",
                                    value: formattedPressure(tempest.pressureInHg),
                                    detail: formattedPressureMeaning(tempest.pressureTrend),
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "gauge",
                                    iconColor: HBPalette.accentGreen
                                )
                            }

                            weatherInfoPopoverTrigger(
                                topic: .station(
                                    widgetID: widget.id,
                                    name: tempest.name,
                                    room: tempest.room,
                                    websocketConnected: tempest.websocketConnected
                                )
                            ) {
                                weatherLiveMetricTile(
                                    title: "Station",
                                    value: tempest.name,
                                    detail: tempest.websocketConnected ? "WebSocket live" : "Recent snapshot",
                                    accent: HBPalette.panelStrokeStrong,
                                    iconSystemName: "waveform.path.ecg",
                                    iconColor: HBPalette.accentPurple
                                )
                            }
                        }
                    }

                    LazyVGrid(columns: metricColumns, spacing: 10) {
                        weatherInfoPopoverTrigger(
                            topic: .today(
                                widgetID: widget.id,
                                high: snapshot.highF,
                                low: snapshot.lowF,
                                condition: snapshot.todayCondition
                            )
                        ) {
                            weatherMetricTile(
                                title: "Today",
                                value: "\(formattedTemperature(snapshot.highF)) / \(formattedTemperature(snapshot.lowF))",
                                detail: snapshot.todayCondition,
                                accent: HBPalette.accentBlue
                            )
                        }
                        if let indoorAir = snapshot.indoorAir {
                            weatherInfoPopoverTrigger(topic: .indoorAir(widgetID: widget.id, snapshot: indoorAir)) {
                                weatherMetricTile(
                                    title: "Inside",
                                    value: formattedTemperature(indoorAir.temperatureF),
                                    detail: "\(formattedPercent(indoorAir.humidityPct)) • \(indoorAir.qualityLabel)",
                                    accent: HBPalette.accentGreen
                                )
                            }
                        } else {
                            weatherInfoPopoverTrigger(topic: .humidity(widgetID: widget.id, value: snapshot.displayHumidityPct)) {
                                weatherMetricTile(
                                    title: "Humidity",
                                    value: formattedPercent(snapshot.displayHumidityPct),
                                    detail: "Indoor comfort check",
                                    accent: HBPalette.accentGreen
                                )
                            }
                        }
                        weatherInfoPopoverTrigger(
                            topic: .sunCycle(
                                widgetID: widget.id,
                                sunrise: snapshot.sunrise,
                                sunset: snapshot.sunset
                            )
                        ) {
                            weatherSunCycleTile(sunrise: snapshot.sunrise, sunset: snapshot.sunset, accent: HBPalette.accentPurple)
                        }
                        weatherInfoPopoverTrigger(
                            topic: .rainChance(
                                widgetID: widget.id,
                                chance: snapshot.precipitationChance,
                                precipitationNow: snapshot.livePrecipitationNowIn
                            )
                        ) {
                            weatherMetricTile(
                                title: "Rain Chance",
                                value: formattedPercent(snapshot.precipitationChance),
                                detail: rainChanceLiveDetail(snapshot: snapshot),
                                accent: HBPalette.accentOrange
                            )
                        }
                    }
                }
            } else if locationManager.isRequesting && widget.settings.weatherLocationMode == .auto {
                EmptyStateView(
                    title: "Finding current location",
                    subtitle: "HomeBrain is requesting this device's location for the climate widget."
                )
            } else {
                EmptyStateView(
                    title: "Climate unavailable",
                    subtitle: error ?? (widget.settings.weatherLocationMode == .auto
                        ? locationManager.errorMessage ?? "Allow location access or choose a saved/custom address."
                        : "Configure a saved location or add a custom address.")
                )
            }

            Group {
                if (expandsDashboardLists || availableWidth < 400) && widget.settings.weatherLocationMode == .auto {
                    VStack(spacing: 10) {
                        Button {
                            Task { await refreshWeather(for: widget) }
                        } label: {
                            Label(weatherLoadingWidgetIDs.contains(widget.id) ? "Refreshing..." : "Refresh", systemImage: "arrow.clockwise")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(HBSecondaryButtonStyle(compact: true))
                        .disabled(weatherLoadingWidgetIDs.contains(widget.id))

                        Button {
                            locationManager.requestLocation()
                        } label: {
                            Label("Use Device Location", systemImage: "location")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(HBGhostButtonStyle(compact: true))
                    }
                } else {
                    HStack(spacing: 10) {
                        Button {
                            Task { await refreshWeather(for: widget) }
                        } label: {
                            Label(weatherLoadingWidgetIDs.contains(widget.id) ? "Refreshing..." : "Refresh", systemImage: "arrow.clockwise")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(HBSecondaryButtonStyle(compact: true))
                        .disabled(weatherLoadingWidgetIDs.contains(widget.id))

                        if widget.settings.weatherLocationMode == .auto {
                            Button {
                                locationManager.requestLocation()
                            } label: {
                                Label(tabletCompactWeatherGrid ? "Use Location" : "Use Device Location", systemImage: "location")
                                    .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(HBGhostButtonStyle(compact: true))
                        }
                    }
                }
            }

            if let error, !error.isEmpty, snapshot != nil {
                Text(error)
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.accentOrange)
            }
        }
        .task(id: weatherTaskKey(for: widget)) {
            if previewMode { await loadWeather(for: widget) }
        }
    }

    private func weatherAdaptiveSummary(snapshot: DashboardWeatherSnapshot, widgetID: String, compact: Bool, availableWidth: CGFloat) -> some View {
        let columnsFit = !dashboardDynamicTypeSize.isAccessibilitySize
            && availableWidth >= weatherSummaryColumnMinimumWidth * 2 + 12
        let summaryLayout = columnsFit
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 12))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 12))

        return VStack(alignment: .leading, spacing: 12) {
            summaryLayout {
                VStack(alignment: .leading, spacing: 5) {
                    Text("Local Forecast")
                        .font(HBTypography.body(.caption, weight: .bold))
                        .textCase(.uppercase)
                        .tracking(1)
                        .foregroundStyle(HBPalette.textMuted)
                    Text(formattedTemperature(snapshot.displayTemperatureF))
                        .font(HBTypography.body(size: compact ? 44 : 56, weight: .bold))
                        .monospacedDigit()
                        .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .accessibilityIdentifier("climate-summary-temperature")
                    Text("Feels like \(formattedTemperature(snapshot.displayFeelsLikeF))")
                        .font(HBTypography.body(.caption))
                        .foregroundStyle(HBPalette.textSecondary)
                    Text(snapshot.condition)
                        .font(HBTypography.body(.subheadline, weight: .semibold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    Label(snapshot.locationName, systemImage: "mappin.and.ellipse")
                        .font(HBTypography.body(.caption))
                        .foregroundStyle(HBPalette.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Outside")
                            .font(HBTypography.body(.caption, weight: .bold))
                            .foregroundStyle(HBPalette.textSecondary)
                        Spacer(minLength: 6)
                        Image(systemName: weatherIconName(icon: snapshot.icon, isDay: snapshot.isDay))
                            .font(.system(size: 24, weight: .medium))
                            .foregroundStyle(HBPalette.accentBlue)
                            .accessibilityHidden(true)
                    }
                    HStack(spacing: 6) {
                        weatherInfoPopoverTrigger(topic: .aqi(widgetID: widgetID, value: snapshot.airQualityIndex)) {
                            weatherPhoneReading(title: "AQI", value: formattedAQI(snapshot.airQualityIndex), tone: aqiRiskColor(snapshot.airQualityIndex))
                        }
                        if let tempest = snapshot.tempest {
                            weatherInfoPopoverTrigger(topic: .uv(widgetID: widgetID, value: tempest.uvIndex)) {
                                weatherPhoneReading(title: "UV", value: formattedUV(tempest.uvIndex), tone: uvRiskColor(tempest.uvIndex))
                            }
                        }
                    }
                    if let indoor = snapshot.indoorAir {
                        weatherInfoPopoverTrigger(topic: .indoorAir(widgetID: widgetID, snapshot: indoor)) {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text("Indoor")
                                        .foregroundStyle(HBPalette.textSecondary)
                                    Spacer(minLength: 4)
                                    Text("AQI \(formattedAQI(indoor.usAqi))")
                                        .foregroundStyle(aqiRiskColor(indoor.usAqi))
                                }
                                .font(HBTypography.body(.caption, weight: .semibold))
                                HStack(spacing: 6) {
                                    Text(formattedTemperature(indoor.temperatureF))
                                        .font(.system(.headline, design: .rounded, weight: .bold))
                                        .foregroundStyle(HBPalette.textPrimary)
                                    Text(formattedPercent(indoor.humidityPct))
                                        .font(HBTypography.body(.caption))
                                        .foregroundStyle(HBPalette.textSecondary)
                                }
                                Text(indoor.qualityLabel)
                                    .font(HBTypography.body(.caption2))
                                    .foregroundStyle(HBPalette.textSecondary)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(dashboardInset(cornerRadius: 14))
                        }
                    } else {
                        Text("Indoor · No sensor")
                            .font(HBTypography.body(.caption))
                            .foregroundStyle(HBPalette.textSecondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            weatherStatusBadges(snapshot: snapshot, compact: true)
        }
    }

    private func weatherPhoneReading(title: String, value: String, tone: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(HBTypography.body(.caption2, weight: .bold))
                .foregroundStyle(HBPalette.textSecondary)
            Text(value)
                .font(.system(.title3, design: .rounded, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(tone)
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(tone.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(tone.opacity(0.25), lineWidth: 1))
    }

    @ViewBuilder
    private func weatherStatusBadgeItems(snapshot: DashboardWeatherSnapshot) -> some View {
        if let tempest = snapshot.tempest {
            HBTempestBatteryBadge(volts: tempest.batteryVolts)
                .fixedSize(horizontal: true, vertical: false)
            HBBadge(
                text: tempest.websocketConnected ? "\(snapshot.outdoorProviderBadgeLabel) Live" : "\(snapshot.outdoorProviderBadgeLabel) Snapshot",
                foreground: HBPalette.textPrimary,
                background: HBPalette.heroCore.opacity(0.22),
                stroke: HBPalette.heroCore.opacity(0.42)
            )
            .fixedSize(horizontal: true, vertical: false)
        }
        weatherSourceBadge(text: snapshot.sourceBadgeLabel)
            .fixedSize(horizontal: true, vertical: false)
    }

    private func weatherStatusBadges(snapshot: DashboardWeatherSnapshot, compact: Bool = false) -> some View {
        let badgeAlignment: HorizontalAlignment = usesPortraitCompactLayout ? .leading : .trailing
        let frameAlignment: Alignment = usesPortraitCompactLayout ? .leading : .trailing

        return VStack(alignment: badgeAlignment, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { weatherStatusBadgeItems(snapshot: snapshot) }
                VStack(alignment: badgeAlignment, spacing: 6) { weatherStatusBadgeItems(snapshot: snapshot) }
            }

            HBWeatherSyncCaption(value: snapshot.lastSyncedAt)
        }
        .frame(maxWidth: .infinity, alignment: frameAlignment)
    }

    private func weatherSourceBadge(text: String, compact: Bool = false) -> some View {
        Text(text)
            .font(HBTypography.display(size: compact ? 10 : 11, weight: .bold))
            .textCase(.uppercase)
            .tracking(0.8)
            .foregroundStyle(HBPalette.textPrimary)
            .padding(.horizontal, compact ? 9 : 10)
            .padding(.vertical, compact ? 6 : 7)
            .background(HBPalette.panelSoft.opacity(0.92), in: Capsule())
            .overlay(
                Capsule()
                    .stroke(HBPalette.panelStrokeStrong.opacity(0.9), lineWidth: 1)
            )
    }

    private func weatherMetricTile(title: String, value: String, detail: String, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(usesTabletDashboard ? 2.4 : 1.0)
                .foregroundStyle(HBPalette.textMuted)

            Text(value)
                .font(usesTabletDashboard ? HBTypography.display(size: 20, weight: .bold) : .system(.title2, design: .rounded, weight: .bold))
                .foregroundStyle(HBPalette.textPrimary)
                .lineLimit(1)
                .minimumScaleFactor(0.72)

            Text(detail)
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(2)

            Capsule()
                .fill(accent)
                .frame(width: 42, height: 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(dashboardInset(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(accent.opacity(0.2), lineWidth: 1)
        )
    }

    private func weatherSunCycleTile(sunrise: String?, sunset: String?, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                Text("Sun Cycle")
                    .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(usesTabletDashboard ? 2.4 : 1.0)
                    .foregroundStyle(HBPalette.textMuted)

                Spacer(minLength: 8)

                HStack(spacing: 8) {
                    Image(systemName: "sunrise")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(HBPalette.accentYellow)
                    Image(systemName: "sunset")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(HBPalette.accentOrange)
                }
            }

            weatherSunCycleRow(label: "Sunrise", value: formattedWeatherTime(sunrise))
            weatherSunCycleRow(label: "Sunset", value: formattedWeatherTime(sunset))

            Capsule()
                .fill(accent)
                .frame(width: 42, height: 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(dashboardInset(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(accent.opacity(0.2), lineWidth: 1)
        )
    }

    private func weatherSunCycleRow(label: String, value: String) -> some View {
        HStack(spacing: 8) {
            Text(label)
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)

            Spacer()

            Text(value)
                .font(HBTypography.body(size: 15, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
        }
    }

    private func weatherLiveMetricTile(
        title: String,
        value: String,
        detail: String,
        accent: Color,
        iconSystemName: String,
        iconColor: Color,
        backgroundTint: Color = .clear,
        backgroundOpacity: Double = 0
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                Text(title)
                    .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(usesTabletDashboard ? 2.4 : 1.0)
                    .foregroundStyle(HBPalette.textMuted)

                Spacer(minLength: 8)

                Image(systemName: iconSystemName)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(iconColor)
            }

            Text(value)
                .font(usesTabletDashboard ? HBTypography.display(size: 20, weight: .bold) : .system(.title2, design: .rounded, weight: .bold))
                .foregroundStyle(HBPalette.textPrimary)
                .lineLimit(1)
                .minimumScaleFactor(0.72)

            Text(detail)
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(
            ZStack {
                dashboardInset(cornerRadius: 16)
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(backgroundTint.opacity(backgroundOpacity))
            }
        )
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(accent.opacity(backgroundOpacity > 0 ? 0.3 : 0.2), lineWidth: 1)
        )
    }

    private func weatherCompactMetricTile(
        title: String,
        value: String,
        detail: String,
        accent: Color,
        iconSystemName: String? = nil,
        iconColor: Color? = nil,
        backgroundTint: Color = .clear,
        backgroundOpacity: Double = 0
    ) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .top, spacing: 4) {
                Text(title)
                    .font(usesTabletDashboard ? HBTypography.display(size: 10, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(1.4)
                    .foregroundStyle(HBPalette.textMuted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.72)

                Spacer(minLength: 4)

                if let iconSystemName {
                    Image(systemName: iconSystemName)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(iconColor ?? accent)
                }
            }

            Text(value)
                .font(usesTabletDashboard ? HBTypography.display(size: 18, weight: .bold) : .system(.headline, design: .rounded, weight: .bold))
                .foregroundStyle(HBPalette.textPrimary)
                .lineLimit(1)
                .minimumScaleFactor(0.6)

            Text(detail)
                .font(HBTypography.body(size: 11, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.72)

            Capsule()
                .fill(accent)
                .frame(width: 28, height: 3)
        }
        .frame(maxWidth: .infinity, minHeight: 74, alignment: .leading)
        .padding(10)
        .background(
            ZStack {
                dashboardInset(cornerRadius: 14)
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(backgroundTint.opacity(backgroundOpacity))
            }
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(accent.opacity(backgroundOpacity > 0 ? 0.3 : 0.2), lineWidth: 1)
        )
    }

    private func weatherCompactSunCycleTile(sunrise: String?, sunset: String?, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("Sun")
                .font(usesTabletDashboard ? HBTypography.display(size: 10, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(1.4)
                .foregroundStyle(HBPalette.textMuted)
                .lineLimit(1)

            HStack(spacing: 6) {
                Image(systemName: "sunrise")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(HBPalette.accentYellow)

                Text(formattedWeatherTime(sunrise))
                    .font(HBTypography.body(size: 13, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.78)
            }

            HStack(spacing: 6) {
                Image(systemName: "sunset")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(HBPalette.accentOrange)

                Text(formattedWeatherTime(sunset))
                    .font(HBTypography.body(size: 13, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.78)
            }

            Capsule()
                .fill(accent)
                .frame(width: 28, height: 3)
        }
        .frame(maxWidth: .infinity, minHeight: 74, alignment: .leading)
        .padding(10)
        .background(dashboardInset(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(accent.opacity(0.2), lineWidth: 1)
        )
    }

    private func weatherCompactSummaryStrip(snapshot: DashboardWeatherSnapshot) -> some View {
        let tone = snapshot.tempest?.websocketConnected == true ? HBPalette.accentGreen : HBPalette.accentBlue

        return HStack(alignment: .center, spacing: 8) {
            Image(systemName: "sparkles")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(tone)

            Text(compactWeatherSummary(snapshot: snapshot))
                .font(HBTypography.body(size: 11, weight: .semibold))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.82)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 9)
        .background(dashboardInset(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(HBPalette.panelStroke.opacity(0.55), lineWidth: 1)
        )
    }

    private func compactWeatherSummary(snapshot: DashboardWeatherSnapshot) -> String {
        var segments: [String] = []

        if let indoorAir = snapshot.indoorAir {
            segments.append("Inside \(indoorAir.qualityLabel.lowercased())")
            if indoorAir.humidityPct != nil {
                segments.append(formattedHumidityMeaning(indoorAir.humidityPct))
            }
        } else if let dewPoint = snapshot.tempest?.dewPointF {
            segments.append(formattedDewPointMeaning(dewPoint))
        } else if snapshot.displayHumidityPct != nil {
            segments.append(formattedHumidityMeaning(snapshot.displayHumidityPct))
        }

        if let tempest = snapshot.tempest {
            segments.append(formattedPressureMeaning(tempest.pressureTrend))
        }

        if snapshot.precipitationChance != nil {
            segments.append(snapshot.isTempestRainingNow ? "Tempest raining now" : formattedRainChanceMeaning(snapshot.precipitationChance))
        }

        if segments.isEmpty {
            return "Forecast synced and ready."
        }

        return segments.joined(separator: " • ")
    }

    private func formattedCompactLiveWindDetail(gust: Double?, direction: Double?) -> String {
        let directionText = compassDirection(direction)
        let gustText = formattedWind(gust)

        if directionText == "--" && gustText == "--" {
            return "Live wind"
        }
        if directionText == "--" {
            return gustText
        }
        if gustText == "--" {
            return directionText
        }
        return "\(directionText) • \(gustText)"
    }

    private func weatherClimateScopeLabel(_ text: String, compact: Bool) -> some View {
        Text(text)
            .font(HBTypography.display(size: compact ? 9 : 10, weight: .bold))
            .textCase(.uppercase)
            .tracking(compact ? 1.3 : 1.6)
            .foregroundStyle(HBPalette.textMuted)
            .lineLimit(1)
            .minimumScaleFactor(0.72)
            .frame(width: compact ? 46 : 58, alignment: .trailing)
    }

    private func weatherGlyphBadge(
        snapshot: DashboardWeatherSnapshot,
        glyphSize: CGFloat,
        frameSize: CGFloat,
        compact: Bool
    ) -> some View {
        Image(systemName: weatherIconName(icon: snapshot.icon, isDay: snapshot.isDay))
            .font(.system(size: glyphSize, weight: .semibold))
            .foregroundStyle(
                LinearGradient(
                    colors: [HBPalette.accentBlue, HBPalette.accentPurple],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            )
            .frame(width: frameSize, height: frameSize)
            .background(dashboardInset(cornerRadius: compact ? 16 : 18))
    }

    private func weatherOutdoorClimateRow(
        snapshot: DashboardWeatherSnapshot,
        widgetID: String,
        compact: Bool,
        includeIcon: Bool,
        weatherGlyphSize: CGFloat,
        weatherGlyphFrame: CGFloat
    ) -> AnyView {
        AnyView(HStack(alignment: .center, spacing: compact ? 7 : 9) {
            weatherClimateScopeLabel("Outside", compact: compact)

            weatherInfoPopoverTrigger(
                topic: .aqi(widgetID: widgetID, value: snapshot.airQualityIndex),
                arrowEdge: .top
            ) {
                weatherAQIIndicator(value: snapshot.airQualityIndex, compact: compact)
            }

            if let tempest = snapshot.tempest {
                weatherInfoPopoverTrigger(
                    topic: .uv(widgetID: widgetID, value: tempest.uvIndex),
                    arrowEdge: .top
                ) {
                    weatherUVIndicator(value: tempest.uvIndex, compact: compact)
                }
            }

            if includeIcon {
                weatherGlyphBadge(
                    snapshot: snapshot,
                    glyphSize: weatherGlyphSize,
                    frameSize: weatherGlyphFrame,
                    compact: compact
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: usesPortraitCompactLayout ? .leading : .trailing))
    }

    private func weatherIndoorClimateRow(
        widgetID: String,
        indoorAir: DashboardIndoorAirSnapshot?,
        compact: Bool
    ) -> AnyView {
        AnyView(HStack(alignment: .center, spacing: compact ? 7 : 9) {
            weatherClimateScopeLabel("Indoor", compact: compact)

            if let indoorAir {
                weatherInfoPopoverTrigger(topic: .indoorAir(widgetID: widgetID, snapshot: indoorAir), arrowEdge: .top) {
                    weatherIndoorInline(snapshot: indoorAir, compact: compact)
                }
            } else {
                weatherIndoorInline(snapshot: nil, compact: compact)
            }
        }
        .frame(maxWidth: .infinity, alignment: usesPortraitCompactLayout ? .leading : .trailing))
    }

    private func weatherIndoorInline(snapshot: DashboardIndoorAirSnapshot?, compact: Bool) -> some View {
        let tone = aqiRiskColor(snapshot?.usAqi)
        let qualityLabel = snapshot?.qualityLabel ?? "No sensor"

        return HStack(alignment: .center, spacing: compact ? 5 : 6) {
            Text("AQI")
                .font(HBTypography.display(size: compact ? 9 : 10, weight: .bold))
                .textCase(.uppercase)
                .tracking(1.2)
                .foregroundStyle(HBPalette.textMuted)
                .lineLimit(1)

            Text(formattedAQI(snapshot?.usAqi))
                .font(HBTypography.body(size: compact ? 13 : 15, weight: .bold))
                .foregroundStyle(tone)
                .lineLimit(1)
                .minimumScaleFactor(0.72)

            Text(qualityLabel)
                .font(HBTypography.body(size: compact ? 10 : 11, weight: .semibold))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.72)
                .frame(maxWidth: compact ? 48 : 60, alignment: .leading)

            Rectangle()
                .fill(HBPalette.panelStroke.opacity(0.85))
                .frame(width: 1, height: compact ? 14 : 16)

            Text(formattedTemperature(snapshot?.temperatureF))
                .font(HBTypography.body(size: compact ? 12 : 13, weight: .bold))
                .foregroundStyle(HBPalette.textPrimary)
                .lineLimit(1)

            Text(formattedPercent(snapshot?.humidityPct))
                .font(HBTypography.body(size: compact ? 12 : 13, weight: .bold))
                .foregroundStyle(HBPalette.textSecondary)
                .lineLimit(1)
        }
        .padding(.horizontal, compact ? 8 : 10)
        .padding(.vertical, compact ? 6 : 7)
        .background(
            ZStack {
                dashboardInset(cornerRadius: compact ? 13 : 15)
                RoundedRectangle(cornerRadius: compact ? 13 : 15, style: .continuous)
                    .fill(tone.opacity(snapshot?.usAqi == nil ? 0 : 0.12))
            }
        )
        .overlay(
            RoundedRectangle(cornerRadius: compact ? 13 : 15, style: .continuous)
                .stroke(tone.opacity(snapshot?.usAqi == nil ? 0.18 : 0.34), lineWidth: 1)
        )
        .fixedSize(horizontal: true, vertical: false)
    }

    private func weatherUVIndicator(value: Double?, compact: Bool) -> some View {
        let tone = uvRiskColor(value)

        return VStack(alignment: .trailing, spacing: 2) {
            Text("UV")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(1.8)
                .foregroundStyle(HBPalette.textMuted)
                .lineLimit(1)

            Text(formattedUV(value))
                .font(.system(.title3, design: .rounded, weight: .bold))
                .foregroundStyle(tone)
                .lineLimit(1)
        }
        .padding(.horizontal, compact ? 10 : 12)
        .padding(.vertical, compact ? 8 : 10)
        .background(
            ZStack {
                dashboardInset(cornerRadius: compact ? 14 : 16)
                RoundedRectangle(cornerRadius: compact ? 14 : 16, style: .continuous)
                    .fill(tone.opacity(value == nil ? 0 : 0.12))
            }
        )
        .overlay(
            RoundedRectangle(cornerRadius: compact ? 14 : 16, style: .continuous)
                .stroke(tone.opacity(value == nil ? 0.18 : 0.34), lineWidth: 1)
        )
        .fixedSize(horizontal: true, vertical: false)
    }

    private func weatherAQIIndicator(value: Double?, compact: Bool) -> some View {
        let tone = aqiRiskColor(value)

        return VStack(alignment: .trailing, spacing: 2) {
            Text("AQI")
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(1.8)
                .foregroundStyle(HBPalette.textMuted)
                .lineLimit(1)

            Text(formattedAQI(value))
                .font(.system(.title3, design: .rounded, weight: .bold))
                .foregroundStyle(tone)
                .lineLimit(1)
        }
        .padding(.horizontal, compact ? 10 : 12)
        .padding(.vertical, compact ? 8 : 10)
        .background(
            ZStack {
                dashboardInset(cornerRadius: compact ? 14 : 16)
                RoundedRectangle(cornerRadius: compact ? 14 : 16, style: .continuous)
                    .fill(tone.opacity(value == nil ? 0 : 0.12))
            }
        )
        .overlay(
            RoundedRectangle(cornerRadius: compact ? 14 : 16, style: .continuous)
                .stroke(tone.opacity(value == nil ? 0.18 : 0.34), lineWidth: 1)
        )
        .fixedSize(horizontal: true, vertical: false)
    }

    private func weatherInfoPopoverTrigger<Content: View>(
        topic: DashboardWeatherInfoTopic,
        arrowEdge: Edge = .bottom,
        @ViewBuilder content: () -> Content
    ) -> AnyView {
        let trigger = Button {
            toggleWeatherInfo(topic)
        } label: {
            content()
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open \(weatherInfoSheetTitle(for: topic)) details")

        return AnyView(trigger)
    }

    private func presentWeatherInfo(_ topic: DashboardWeatherInfoTopic) {
        weatherInfoPresentationKey &+= 1
        weatherInfoTopic = topic
    }

    private func toggleWeatherInfo(_ topic: DashboardWeatherInfoTopic) {
        if weatherInfoTopic == topic {
            weatherInfoTopic = nil
        } else {
            presentWeatherInfo(topic)
        }
    }

    private func weatherInfoDetailContainer(for topic: DashboardWeatherInfoTopic, presentationKey: Int) -> some View {
        let scrollAnchorID = weatherInfoScrollAnchorID(for: topic)
        let scrollViewID = "weather-info-scroll-\(presentationKey)-\(scrollAnchorID)"

        return ScrollViewReader { scrollProxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Color.clear
                        .frame(height: 1)
                        .id(scrollAnchorID)

                    Color.clear
                        .frame(height: weatherInfoDetailTopPadding)

                    weatherInfoPopoverCard(for: topic)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, isCompact ? 16 : 0)
                        .padding(.vertical, isCompact ? 16 : 0)
                }
            }
            .scrollIndicators(.visible)
            .frame(width: isCompact ? nil : weatherInfoDetailWidth, height: isCompact ? weatherInfoDetailMaxHeight : nil, alignment: .topLeading)
            .frame(maxWidth: isCompact ? .infinity : weatherInfoDetailWidth, maxHeight: .infinity, alignment: .top)
            .onAppear {
                DispatchQueue.main.async {
                    scrollProxy.scrollTo(scrollAnchorID, anchor: .top)
                }
            }
            .task(id: scrollViewID) {
                await Task.yield()
                scrollProxy.scrollTo(scrollAnchorID, anchor: .top)
            }
        }
        .id(scrollViewID)
    }

    private func weatherInfoScrollAnchorID(for topic: DashboardWeatherInfoTopic) -> String {
        switch topic {
        case let .aqi(widgetID, _):
            return "weather-info-top-aqi-\(widgetID)"
        case let .uv(widgetID, _):
            return "weather-info-top-uv-\(widgetID)"
        case let .liveWind(widgetID, _, _, _):
            return "weather-info-top-wind-\(widgetID)"
        case let .rainfall(widgetID, _, _):
            return "weather-info-top-rain-\(widgetID)"
        case let .pressure(widgetID, _, _):
            return "weather-info-top-pressure-\(widgetID)"
        case let .station(widgetID, _, _, _):
            return "weather-info-top-station-\(widgetID)"
        case let .today(widgetID, _, _, _):
            return "weather-info-top-today-\(widgetID)"
        case let .indoorAir(widgetID, _):
            return "weather-info-top-indoor-air-\(widgetID)"
        case let .humidity(widgetID, _):
            return "weather-info-top-humidity-\(widgetID)"
        case let .dewPoint(widgetID, _):
            return "weather-info-top-dewpoint-\(widgetID)"
        case let .lightning(widgetID, _, _):
            return "weather-info-top-lightning-\(widgetID)"
        case let .sunCycle(widgetID, _, _):
            return "weather-info-top-suncycle-\(widgetID)"
        case let .rainChance(widgetID, _, _):
            return "weather-info-top-rainchance-\(widgetID)"
        }
    }

    private func weatherInfoPresentationDetents(for topic: DashboardWeatherInfoTopic) -> Set<PresentationDetent> {
        if isCompact {
            return [.large]
        }

        return [.height(weatherInfoDetailMaxHeight)]
    }

    private func weatherInfoSheetHeader(for topic: DashboardWeatherInfoTopic) -> some View {
        ZStack {
            Text(weatherInfoSheetTitle(for: topic))
                .font(HBTypography.display(size: 21, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)

            HStack {
                Spacer()

                Button("Done") {
                    weatherInfoTopic = nil
                }
                .font(HBTypography.body(size: 16, weight: .semibold))
                .foregroundStyle(HBPalette.accentBlue)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, weatherInfoSheetHeaderTopPadding)
        .padding(.bottom, 14)
    }

    private func weatherInfoSheetTitle(for topic: DashboardWeatherInfoTopic) -> String {
        switch topic {
        case .aqi:
            return "AQI"
        case .uv:
            return "UV"
        case .liveWind:
            return "Live Wind"
        case .rainfall:
            return "Rain Telemetry"
        case .pressure:
            return "Pressure Telemetry"
        case .station:
            return "Station Signal"
        case .today:
            return "Today"
        case .indoorAir:
            return "Indoor Air"
        case .humidity:
            return "Humidity Telemetry"
        case .dewPoint:
            return "Dew Point"
        case .lightning:
            return "Lightning Telemetry"
        case .sunCycle:
            return "Sun Cycle"
        case .rainChance:
            return "Rain Chance"
        }
    }

    private func weatherModuleTelemetry(for widgetID: String) -> DashboardTempestModuleTelemetrySummary? {
        weatherByWidgetID[widgetID]?.moduleTelemetry
    }

    private func weatherTelemetryWindow(
        _ telemetry: DashboardTempestModuleTelemetrySummary,
        key: String
    ) -> DashboardTempestTelemetryWindowSummary? {
        telemetry.windows.first(where: { $0.key == key })
    }

    private func weatherTelemetrySummary(
        module: DashboardWeatherTelemetryModuleKey,
        telemetry: DashboardTempestModuleTelemetrySummary
    ) -> String {
        let day = weatherTelemetryWindow(telemetry, key: "day")
        let week = weatherTelemetryWindow(telemetry, key: "week")

        switch module {
        case .wind:
            return "24h avg \(formattedWind(day?.windAverageMph)) • gust \(formattedWind(day?.windPeakGustMph))"
        case .rain:
            return "24h total \(formattedRain(day?.rainTotalIn)) • 7d total \(formattedRain(week?.rainTotalIn))"
        case .pressure:
            return "24h avg \(formattedPressure(day?.pressureAverageInHg)) • 7d range \(formattedPressure(week?.pressureMinInHg))-\(formattedPressure(week?.pressureMaxInHg))"
        case .humidity:
            return "24h avg \(formattedPercent(day?.humidityAveragePct)) • dew \(formattedTemperature(day?.humidityAverageDewPointF))"
        case .lightning:
            let distance = day?.lightningAverageDistanceMiles.map { String(format: "%.1f", $0) } ?? "--"
            return "24h \(day?.lightningStrikeCount ?? 0) strikes • avg \(distance) mi"
        case .signal:
            return "24h avg \(formattedSignalDbm(day?.signalAverageRssiDbm)) • WS \(formattedWholePercent(day?.signalWebsocketConnectedPct))"
        case .solar:
            return "24h avg \(formattedSolar(day?.solarAverageWm2)) • UV peak \(formattedUV(day?.solarPeakUvIndex))"
        }
    }

    private func weatherTelemetryWindowCopy(
        module: DashboardWeatherTelemetryModuleKey,
        window: DashboardTempestTelemetryWindowSummary
    ) -> (primary: String, detail: String) {
        switch module {
        case .wind:
            return (
                primary: "\(formattedWind(window.windAverageMph)) avg",
                detail: "Gust \(formattedWind(window.windPeakGustMph)) • \(!window.windDirectionLabel.isEmpty ? window.windDirectionLabel : "--")"
            )
        case .rain:
            return (
                primary: "\(formattedRain(window.rainTotalIn)) total",
                detail: "Peak \(formattedRain(window.rainPeakRateInPerHr))/hr • \(window.rainObservationCount) samples"
            )
        case .pressure:
            return (
                primary: "\(formattedPressure(window.pressureAverageInHg)) avg",
                detail: "\(formattedPressure(window.pressureMinInHg)) low • \(formattedPressure(window.pressureMaxInHg)) high"
            )
        case .humidity:
            return (
                primary: "\(formattedPercent(window.humidityAveragePct)) avg",
                detail: "\(formattedPercent(window.humidityMinPct))-\(formattedPercent(window.humidityMaxPct)) • Dew \(formattedTemperature(window.humidityAverageDewPointF))"
            )
        case .lightning:
            return (
                primary: "\(window.lightningStrikeCount) strikes",
                detail: "Avg \(formattedLightningDistance(window.lightningAverageDistanceMiles)) • Last \(formattedWeatherTelemetryTimestamp(window.lightningLastStrikeAt))"
            )
        case .signal:
            return (
                primary: formattedSignalDbm(window.signalAverageRssiDbm),
                detail: "WS \(formattedWholePercent(window.signalWebsocketConnectedPct)) • UDP \(formattedWholePercent(window.signalUdpListeningPct))"
            )
        case .solar:
            return (
                primary: "UV \(formattedUV(window.solarPeakUvIndex))",
                detail: "Avg \(formattedSolar(window.solarAverageWm2)) • Peak \(formattedSolar(window.solarPeakWm2))"
            )
        }
    }

    private func weatherTelemetryPopoverCard(
        title: String,
        summary: String,
        telemetry: DashboardTempestModuleTelemetrySummary,
        module: DashboardWeatherTelemetryModuleKey,
        footer: String
    ) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            weatherInfoSectionTitle(title: title, summary: summary)

            VStack(alignment: .leading, spacing: 8) {
                ForEach(telemetry.windows.sorted { $0.hours < $1.hours }) { window in
                    let copy = weatherTelemetryWindowCopy(module: module, window: window)

                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(window.label)
                                .font(HBTypography.body(size: 13, weight: .bold))
                                .foregroundStyle(HBPalette.textPrimary)

                            Spacer(minLength: 8)

                            Text(copy.primary)
                                .font(HBTypography.body(size: 13, weight: .semibold))
                                .foregroundStyle(HBPalette.accentBlue)
                                .multilineTextAlignment(.trailing)
                        }

                        Text(copy.detail)
                            .font(HBTypography.body(size: 12, weight: .medium))
                            .foregroundStyle(HBPalette.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(dashboardInset(cornerRadius: 14))
                    .overlay(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .stroke(HBPalette.panelStroke.opacity(0.6), lineWidth: 1)
                    )
                }
            }

            Text(footer)
                .font(HBTypography.body(size: 12, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func weatherInfoPopoverCard(for topic: DashboardWeatherInfoTopic) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            switch topic {
            case let .aqi(_, value):
                weatherInfoSectionTitle(
                    title: "AQI",
                    summary: "Current \(formattedAQI(value)) • \(formattedAQIMeaning(value))"
                )
                weatherInfoRangeRow(range: "0-50", label: "Good", color: HBPalette.accentGreen)
                weatherInfoRangeRow(range: "51-100", label: "Moderate", color: HBPalette.accentYellow)
                weatherInfoRangeRow(range: "101+", label: "Unhealthy", color: HBPalette.accentRed)
                Text("AQI shows how current air pollution may affect breathing comfort outdoors.")
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            case let .uv(widgetID, value):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Solar & UV Telemetry",
                        summary: weatherTelemetrySummary(module: .solar, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .solar,
                        footer: "Tempest solar telemetry shows average and peak radiation plus UV peaks across the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "UV",
                        summary: "Current \(formattedUV(value)) • \(formattedUVMeaning(value))"
                    )
                    weatherInfoRangeRow(range: "0-2", label: "Low", color: HBPalette.accentGreen)
                    weatherInfoRangeRow(range: "3-5", label: "Moderate", color: HBPalette.accentYellow)
                    weatherInfoRangeRow(range: "6+", label: "High", color: HBPalette.accentRed)
                    Text("Higher UV means faster sun exposure risk and stronger need for shade or sunscreen.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .liveWind(widgetID, speed, gust, direction):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Wind Telemetry",
                        summary: weatherTelemetrySummary(module: .wind, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .wind,
                        footer: "Wind telemetry shows average speed, peak gusts, and prevailing direction across the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Live Wind",
                        summary: "Current \(formattedWind(speed)) • \(formattedLiveWindDetail(gust: gust, direction: direction))"
                    )
                    weatherInfoValueRow(label: "Average", value: formattedWind(speed), color: HBPalette.accentBlue)
                    weatherInfoValueRow(label: "Direction", value: compassDirection(direction), color: HBPalette.textPrimary)
                    weatherInfoValueRow(label: "Gust", value: formattedWind(gust), color: HBPalette.accentBlue)
                    Text("Direction shows where the wind is coming from, and gust shows the strongest recent burst measured by the Tempest station.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .rainfall(widgetID, total, rate):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Rain Telemetry",
                        summary: weatherTelemetrySummary(module: .rain, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .rain,
                        footer: "Rain telemetry shows total rainfall and peak rate across the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Rainfall",
                        summary: "Today \(formattedRain(total)) • Rate \(formattedRain(rate))/hr"
                    )
                    weatherInfoValueRow(label: "Today", value: formattedRain(total), color: HBPalette.accentBlue)
                    weatherInfoValueRow(label: "Current Rate", value: "\(formattedRain(rate))/hr", color: HBPalette.accentBlue)
                    weatherInfoValueRow(label: "Meaning", value: formattedRainIntensityMeaning(rate), color: HBPalette.textPrimary)
                    Text("Today's rainfall is total accumulation. Rate shows how quickly rain is falling right now.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .pressure(widgetID, value, trend):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Pressure Telemetry",
                        summary: weatherTelemetrySummary(module: .pressure, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .pressure,
                        footer: "Pressure telemetry shows average pressure plus the low and high range for each retained window."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Pressure",
                        summary: "Current \(formattedPressure(value)) • \(trend)"
                    )
                    weatherInfoRangeRow(range: "Above 30.2 inHg", label: "Usually fair", color: HBPalette.accentGreen)
                    weatherInfoRangeRow(range: "29.8-30.2 inHg", label: "Typical band", color: HBPalette.accentYellow)
                    weatherInfoRangeRow(range: "Below 29.8 inHg", label: "Often unsettled", color: HBPalette.accentRed)
                    Text("Current band: \(formattedPressureBand(value)). Trend labels: Rising = clearing trend, Steady = stable air, Falling = unsettled trend.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .station(widgetID, name, room, websocketConnected):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Station Signal Telemetry",
                        summary: weatherTelemetrySummary(module: .signal, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .signal,
                        footer: "Signal telemetry tracks average RSSI plus WebSocket and UDP uptime across the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Station",
                        summary: "\(name) • \(websocketConnected ? "WebSocket live" : "Recent snapshot")"
                    )
                    weatherInfoValueRow(label: "Feed", value: websocketConnected ? "WebSocket live" : "Snapshot only", color: websocketConnected ? HBPalette.accentGreen : HBPalette.accentYellow)
                    weatherInfoValueRow(label: "Station", value: name, color: HBPalette.textPrimary)
                    weatherInfoValueRow(label: "Room", value: room, color: HBPalette.textPrimary)
                    Text("Live means the Tempest station is actively streaming updates. Snapshot means the last successful reading is being shown.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .today(_, high, low, condition):
                weatherInfoSectionTitle(
                    title: "Today",
                    summary: "\(formattedTemperature(high)) / \(formattedTemperature(low)) • \(condition)"
                )
                weatherInfoValueRow(label: "High", value: formattedTemperature(high), color: HBPalette.accentBlue)
                weatherInfoValueRow(label: "Low", value: formattedTemperature(low), color: HBPalette.accentPurple)
                weatherInfoValueRow(label: "Condition", value: condition, color: HBPalette.textPrimary)
                Text("This card shows today's forecast high and low from the weather service, along with the expected overall condition.")
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            case let .indoorAir(_, snapshot):
                weatherInfoSectionTitle(
                    title: "Indoor Air",
                    summary: "\(formattedTemperature(snapshot.temperatureF)) • \(formattedPercent(snapshot.humidityPct)) • \(snapshot.qualityLabel)"
                )
                weatherInfoValueRow(label: "Temperature", value: formattedTemperature(snapshot.temperatureF), color: HBPalette.accentBlue)
                weatherInfoValueRow(label: "Humidity", value: formattedPercent(snapshot.humidityPct), color: HBPalette.accentGreen)
                weatherInfoValueRow(label: "PM2.5", value: formattedPM25(snapshot.pm25UgM3), color: HBPalette.accentPurple)
                weatherInfoValueRow(label: "Indoor AQI", value: formattedAQI(snapshot.usAqi), color: aqiRiskColor(snapshot.usAqi))
                if snapshot.co2Ppm != nil {
                    weatherInfoValueRow(label: "CO2", value: formattedPartsPerMillion(snapshot.co2Ppm), color: HBPalette.textPrimary)
                }
                Text(snapshot.qualityAdvice)
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            case let .humidity(widgetID, value):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Humidity Telemetry",
                        summary: weatherTelemetrySummary(module: .humidity, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .humidity,
                        footer: "Humidity telemetry includes average humidity, range, and average dew point for the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Humidity",
                        summary: "Current \(formattedPercent(value)) • \(formattedHumidityMeaning(value))"
                    )
                    weatherInfoRangeRow(range: "0-30%", label: "Dry air", color: HBPalette.accentYellow)
                    weatherInfoRangeRow(range: "30-60%", label: "Comfort band", color: HBPalette.accentGreen)
                    weatherInfoRangeRow(range: "60%+", label: "Humid", color: HBPalette.accentBlue)
                    Text("Humidity affects skin comfort, indoor dryness, and how heavy the air feels. Mid-range humidity is usually the most comfortable.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .dewPoint(widgetID, value):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Humidity Telemetry",
                        summary: weatherTelemetrySummary(module: .humidity, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .humidity,
                        footer: "Humidity telemetry includes average humidity, range, and average dew point for the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Dew Point",
                        summary: "Current \(formattedTemperature(value)) • \(formattedDewPointMeaning(value))"
                    )
                    weatherInfoRangeRow(range: "Below 30°", label: "Very dry", color: HBPalette.accentYellow)
                    weatherInfoRangeRow(range: "30-55°", label: "Comfortable", color: HBPalette.accentGreen)
                    weatherInfoRangeRow(range: "56°+", label: "Muggy", color: HBPalette.accentBlue)
                    Text("Dew point reflects how much moisture is actually in the air. Lower values feel crisper and drier, while higher values feel stickier.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .lightning(widgetID, count, averageDistanceMiles):
                if let telemetry = weatherModuleTelemetry(for: widgetID) {
                    weatherTelemetryPopoverCard(
                        title: "Lightning Telemetry",
                        summary: weatherTelemetrySummary(module: .lightning, telemetry: telemetry),
                        telemetry: telemetry,
                        module: .lightning,
                        footer: "Lightning telemetry shows strike counts, average distance, and the latest strike timing across the last day, week, month, and year."
                    )
                } else {
                    weatherInfoSectionTitle(
                        title: "Lightning",
                        summary: "\(formattedLightningCount(count)) strikes • \(formattedLightningDetail(count: count, averageDistanceMiles: averageDistanceMiles))"
                    )
                    weatherInfoValueRow(label: "Strikes", value: formattedLightningCount(count), color: HBPalette.accentPurple)
                    weatherInfoValueRow(label: "Avg Distance", value: formattedLightningDistance(averageDistanceMiles), color: HBPalette.textPrimary)
                    weatherInfoValueRow(label: "Status", value: formattedLightningMeaning(count), color: count.map { $0 > 0 ? HBPalette.accentPurple : HBPalette.accentGreen } ?? HBPalette.textPrimary)
                    Text("Tempest reports recent lightning strike count and the average distance of those strikes, which helps show whether storms are staying far away or moving closer.")
                        .font(HBTypography.body(size: 12, weight: .medium))
                        .foregroundStyle(HBPalette.textSecondary)
                }
            case let .sunCycle(_, sunrise, sunset):
                weatherInfoSectionTitle(
                    title: "Sun Cycle",
                    summary: "Sunrise \(formattedWeatherTime(sunrise)) • Sunset \(formattedWeatherTime(sunset))"
                )
                weatherInfoValueRow(label: "Sunrise", value: formattedWeatherTime(sunrise), color: HBPalette.accentYellow)
                weatherInfoValueRow(label: "Sunset", value: formattedWeatherTime(sunset), color: HBPalette.accentOrange)
                weatherInfoValueRow(label: "Daylight", value: formattedDaylightDuration(sunrise: sunrise, sunset: sunset), color: HBPalette.textPrimary)
                Text("Sun cycle helps with planning outdoor light, routines, and automations tied to sunrise or sunset.")
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            case let .rainChance(_, chance, precipitationNow):
                weatherInfoSectionTitle(
                    title: "Rain Chance",
                    summary: "Forecast \(formattedPercent(chance)) • \(formattedRainChanceSummary(chance: chance, precipitationNow: precipitationNow))"
                )
                weatherInfoRangeRow(range: "0-20%", label: "Low risk", color: HBPalette.accentGreen)
                weatherInfoRangeRow(range: "21-50%", label: "Watch clouds", color: HBPalette.accentYellow)
                weatherInfoRangeRow(range: "51%+", label: "More likely rain", color: HBPalette.accentRed)
                Text("Rain chance is forecast probability. Live precipitation now: \(formattedLivePrecipitation(precipitationNow)).")
                    .font(HBTypography.body(size: 12, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(dashboardInset(cornerRadius: 18))
    }

    private func weatherInfoSectionTitle(title: String, summary: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                .textCase(.uppercase)
                .tracking(2.2)
                .foregroundStyle(HBPalette.textMuted)

            Text(summary)
                .font(HBTypography.body(size: 15, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
        }
    }

    private func weatherInfoRangeRow(range: String, label: String, color: Color) -> some View {
        HStack(spacing: 10) {
            Text(range)
                .font(HBTypography.body(size: 13, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)

            Spacer()

            Text(label)
                .font(HBTypography.body(size: 13, weight: .bold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(dashboardInset(cornerRadius: 14))
    }

    private func weatherInfoValueRow(label: String, value: String, color: Color) -> some View {
        HStack(spacing: 10) {
            Text(label)
                .font(HBTypography.body(size: 13, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)

            Spacer()

            Text(value)
                .font(HBTypography.body(size: 13, weight: .bold))
                .foregroundStyle(color)
                .multilineTextAlignment(.trailing)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(dashboardInset(cornerRadius: 14))
    }

    private func weatherDetailRow(title: String, value: String, systemImage: String, iconColor: Color) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(usesTabletDashboard ? HBTypography.display(size: 11, weight: .bold) : HBTypography.body(.caption, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(usesTabletDashboard ? 2.4 : 1.0)
                    .foregroundStyle(HBPalette.textMuted)
                Text(value)
                    .font(HBTypography.body(size: 16, weight: .semibold))
                    .foregroundStyle(HBPalette.textPrimary)
            }

            Spacer()

            Image(systemName: systemImage)
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(iconColor)
        }
        .padding(12)
        .background(dashboardInset(cornerRadius: 16))
    }

    private func weatherIconName(icon: String, isDay: Bool) -> String {
        switch icon {
        case "sunny":
            return isDay ? "sun.max.fill" : "moon.stars.fill"
        case "partly-cloudy":
            return isDay ? "cloud.sun.fill" : "cloud.moon.fill"
        case "fog":
            return "cloud.fog.fill"
        case "drizzle", "rain":
            return "cloud.rain.fill"
        case "sleet", "snow":
            return "cloud.snow.fill"
        case "storm":
            return "cloud.bolt.rain.fill"
        default:
            return "cloud.fill"
        }
    }

    private func formattedTemperature(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded()))°"
    }

    private func formattedPercent(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded()))%"
    }

    private func formattedWind(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded())) mph"
    }

    private func formattedRain(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.2f in", value)
    }

    private func formattedPressure(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.2f inHg", value)
    }

    private func formattedUV(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.1f", value)
    }

    private func formattedSolar(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded())) W/m²"
    }

    private func formattedAQI(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded()))"
    }

    private func formattedWholePercent(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded()))%"
    }

    private func formattedSignalDbm(_ value: Double?) -> String {
        guard let value else { return "--" }
        return "\(Int(value.rounded())) dBm"
    }

    private func formattedAQIMeaning(_ value: Double?) -> String {
        guard let value else { return "No live AQI reading" }
        switch value {
        case ...50:
            return "Good air"
        case ...100:
            return "Moderate air"
        default:
            return "Unhealthy air"
        }
    }

    private func formattedPressureMeaning(_ value: String) -> String {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        switch trimmed.lowercased() {
        case "rising":
            return "Clearing trend"
        case "falling":
            return "Unsettled trend"
        case "steady", "":
            return "Stable air"
        default:
            return trimmed.capitalized
        }
    }

    private func tempestsPressureTrend(_ value: String) -> String {
        formattedPressureMeaning(value)
    }

    private func formattedUVMeaning(_ value: Double?) -> String {
        guard let value else { return "No live UV reading" }
        switch value {
        case ..<3:
            return "Low exposure"
        case ..<6:
            return "Moderate exposure"
        default:
            return "High sunburn risk"
        }
    }

    private func formattedPressureBand(_ value: Double?) -> String {
        guard let value else { return "No local pressure reading" }
        if value < 29.8 {
            return "Lower pressure band"
        }
        if value <= 30.2 {
            return "Typical pressure band"
        }
        return "Higher pressure band"
    }

    private func formattedRainIntensityMeaning(_ value: Double?) -> String {
        guard let value else { return "No live rain rate" }
        if value <= 0 {
            return "Dry right now"
        }
        if value < 0.1 {
            return "Light rainfall"
        }
        return "Stronger burst"
    }

    private func formattedHumidityMeaning(_ value: Double?) -> String {
        guard let value else { return "No live humidity reading" }
        switch value {
        case ..<30:
            return "Dry air"
        case ..<60:
            return "Comfortable"
        default:
            return "Humid air"
        }
    }

    private func formattedPM25(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.1f ug/m³", value)
    }

    private func formattedPartsPerMillion(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.0f ppm", value)
    }

    private func formattedDewPointMeaning(_ value: Double?) -> String {
        guard let value else { return "No dew point reading" }
        switch value {
        case ..<30:
            return "Very dry"
        case ..<55:
            return "Comfortable"
        case ..<65:
            return "Humid"
        default:
            return "Muggy"
        }
    }

    private func formattedLightningCount(_ value: Double?) -> String {
        guard let value else { return "0" }
        return String(Int(value.rounded()))
    }

    private func formattedLightningDistance(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.1f mi", value)
    }

    private func formattedLightningMeaning(_ count: Double?) -> String {
        guard let count else { return "No strikes reported" }
        if count <= 0 {
            return "No nearby strikes"
        }
        if count == 1 {
            return "Recent strike detected"
        }
        return "Storm activity nearby"
    }

    private func formattedLightningDetail(count: Double?, averageDistanceMiles: Double?) -> String {
        let countValue = count ?? 0
        guard countValue > 0 else { return "No nearby strikes" }
        let distanceText = formattedLightningDistance(averageDistanceMiles)
        if distanceText == "--" {
            return "Recent strike detected"
        }
        return "Avg \(distanceText)"
    }

    private func formattedRainChanceMeaning(_ value: Double?) -> String {
        guard let value else { return "No rain forecast" }
        switch value {
        case ...20:
            return "Low rain risk"
        case ...50:
            return "Possible showers"
        default:
            return "Rain more likely"
        }
    }

    private func formattedLivePrecipitation(_ value: Double?) -> String {
        guard let value else { return "No live precipitation feed" }
        return "\(formattedRain(value)) now from Tempest"
    }

    private func formattedRainChanceSummary(chance: Double?, precipitationNow: Double?) -> String {
        guard let precipitationNow, precipitationNow > 0 else {
            return formattedRainChanceMeaning(chance)
        }

        return "Tempest says raining now"
    }

    private func rainChanceTileDetail(snapshot: DashboardWeatherSnapshot) -> String {
        snapshot.isTempestRainingNow ? "Tempest says raining now" : formattedRainChanceMeaning(snapshot.precipitationChance)
    }

    private func rainChanceLiveDetail(snapshot: DashboardWeatherSnapshot) -> String {
        formattedLivePrecipitation(snapshot.livePrecipitationNowIn)
    }

    private func formattedLiveWindDetail(gust: Double?, direction: Double?) -> String {
        let gustText = formattedWind(gust)
        let directionText = compassDirection(direction)
        switch (gustText, directionText) {
        case ("--", "--"):
            return "Live wind telemetry"
        case (_, "--"):
            return "Gust \(gustText)"
        case ("--", _):
            return "From \(directionText)"
        default:
            return "\(directionText) gust \(gustText)"
        }
    }

    private func uvRiskColor(_ value: Double?) -> Color {
        guard let value else { return HBPalette.textPrimary }
        switch value {
        case ..<3:
            return HBPalette.accentGreen
        case ..<6:
            return HBPalette.accentYellow
        default:
            return HBPalette.accentRed
        }
    }

    private func aqiRiskColor(_ value: Double?) -> Color {
        guard let value else { return HBPalette.textPrimary }
        switch value {
        case ...50:
            return HBPalette.accentGreen
        case ...100:
            return HBPalette.accentYellow
        default:
            return HBPalette.accentRed
        }
    }

    private func compassDirection(_ value: Double?) -> String {
        guard let value else { return "--" }
        let directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        let index = Int((value / 45).rounded()) % directions.count
        return directions[index]
    }

    private func formattedWeatherTime(_ value: String?) -> String {
        if let date = JSON.date(from: value) {
            return DateFormatter.localizedString(from: date, dateStyle: .none, timeStyle: .short)
        }

        return "--"
    }

    private func formattedWeatherTelemetryTimestamp(_ value: String?) -> String {
        guard let date = JSON.date(from: value) else {
            return "--"
        }

        return DateFormatter.localizedString(from: date, dateStyle: .medium, timeStyle: .short)
    }

    private func formattedDaylightDuration(sunrise: String?, sunset: String?) -> String {
        guard
            let sunriseDate = JSON.date(from: sunrise),
            let sunsetDate = JSON.date(from: sunset),
            sunsetDate >= sunriseDate
        else {
            return "--"
        }

        let totalMinutes = Int(sunsetDate.timeIntervalSince(sunriseDate) / 60)
        let hours = totalMinutes / 60
        let minutes = totalMinutes % 60
        return "\(hours)h \(minutes)m"
    }

    private var quickScenePanel: some View {
        HBPanel {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Scene Launchpad")
                        .font(HBTypography.display(size: 11, weight: .bold))
                        .textCase(.uppercase)
                        .tracking(2.6)
                        .foregroundStyle(HBPalette.textMuted)

                    Label("Quick Scene Actions", systemImage: "play")
                        .font(HBTypography.display(size: useLandscapeCompactLayout ? 18 : 22, weight: .bold))
                        .foregroundStyle(HBPalette.textPrimary)
                }

                if quickScenes.isEmpty {
                    EmptyStateView(
                        title: "No favorite scenes yet",
                        subtitle: "Pin your most-used scenes and workflows so they appear here for instant launch."
                    )
                } else {
                    ForEach(quickScenes) { scene in
                        HBCardRow {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(scene.name)
                                        .font(HBTypography.display(size: 18, weight: .semibold))
                                        .foregroundStyle(HBPalette.textPrimary)
                                    Text(scene.details)
                                        .font(HBTypography.body(size: 14, weight: .medium))
                                        .foregroundStyle(HBPalette.textSecondary)
                                        .lineLimit(1)
                                }

                                Spacer()

                                HStack(spacing: 8) {
                                    Button("On") {
                                        Task { await activateScene(scene) }
                                    }
                                    .buttonStyle(HBSecondaryButtonStyle(compact: true))

                                    Button("Off") {
                                        Task { await deactivateScene(scene) }
                                    }
                                    .buttonStyle(HBSecondaryButtonStyle(compact: true))
                                }
                            }
                        }
                    }
                }

                Text("Say: \"Hey Anna, activate [scene name]\" to control with voice")
                    .font(HBTypography.body(size: 14, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func featuredDeviceCard(_ device: DeviceItem, cardSize: DashboardFavoriteDeviceCardSize = .large, label: String? = nil) -> some View {
        let isThermostat = device.type == "thermostat"
        let compact = cardSize == .small
        let pending = pendingControlDeviceIds.contains(device.id)
        let accent = device.status ? HBDeviceAppearance.accent(for: device.type) : HBPalette.accentSlate
        return HBDevicePanel {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    HBDeviceSymbol(symbol: iconForDevice(device.type), accent: accent, glowingLight: device.type == "light" && device.status)
                    Spacer(minLength: 8)
                    favoriteButton(for: device)
                }
                VStack(alignment: .leading, spacing: 4) {
                    if let label, label != device.name, label != "Device" {
                        Text(label).font(HBTypography.body(.caption)).foregroundStyle(HBPalette.textSecondary)
                    }
                    Text(device.name)
                        .font(HBTypography.body(.headline, weight: .bold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(device.displayRoom)
                        .font(HBTypography.body(.caption))
                        .foregroundStyle(HBPalette.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if supportsLightColor(device) {
                    HStack {
                        Text("Light color").font(HBTypography.body(.caption)).foregroundStyle(HBPalette.textSecondary)
                        Spacer()
                        dashboardColorWheelPicker(for: device, size: 44)
                    }
                }
                if isThermostat {
                    featuredThermostatControls(for: device, compact: compact)
                } else {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(device.status ? (supportsLightFade(device) ? "\(Int(currentDashboardLightBrightness(for: device).rounded()))%" : "On") : "Off")
                            .font(HBTypography.body(.largeTitle, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(HBPalette.textPrimary)
                        Text(device.status && supportsLightFade(device) ? "Brightness" : "Power")
                            .font(HBTypography.body(.caption))
                            .foregroundStyle(HBPalette.textSecondary)
                    }
                    if supportsLightFade(device) && device.status {
                        Slider(value: Binding(
                            get: { currentDashboardLightBrightness(for: device) },
                            set: { dashboardLightBrightnessDrafts[device.id] = clampDashboardLightBrightness($0) }
                        ), in: 0...100, step: 1, onEditingChanged: { editing in
                            guard !editing else { return }
                            let next = Int(currentDashboardLightBrightness(for: device).rounded())
                            Task { await handleDeviceControl(deviceId: device.id, action: "set_brightness", value: next) }
                        })
                        .tint(accent)
                        .disabled(pending)
                        .accessibilityLabel("Brightness for \(device.name)")
                    }
                    if let temperature = device.temperature {
                        Text("\(Int(temperature.rounded()))°F")
                            .font(HBTypography.body(.caption))
                            .foregroundStyle(HBPalette.textSecondary)
                    }
                    Button { Task { await toggleDevice(device) } } label: {
                        Label(device.status ? "Turn Off" : "Turn On", systemImage: "power")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(HBSecondaryButtonStyle(compact: true))
                    .disabled(pending)
                    .accessibilityLabel("\(device.status ? "Turn off" : "Turn on") \(device.name)")
                }
            }
        }
    }

    private func favoriteButton(for device: DeviceItem) -> some View {
        let isFavorite = favoriteDeviceIds.contains(device.id)
        let isPending = pendingFavoriteDeviceIds.contains(device.id)

        return Button {
            Task { await toggleDeviceFavorite(device) }
        } label: {
            if isPending {
                ProgressView()
                    .controlSize(.small)
                    .frame(width: 44, height: 44)
            } else {
                Image(systemName: isFavorite ? "heart.fill" : "heart")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(isFavorite ? Color.red.opacity(0.95) : HBPalette.textSecondary)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
        }
        .background(HBGlassBackground(cornerRadius: 14, variant: .panelSoft))
        .buttonStyle(.plain)
        .disabled(isPending)
        .accessibilityLabel(isFavorite ? "Remove \(device.name) from favorites" : "Add \(device.name) to favorites")
    }

    private func dashboardColorWheelPicker(for device: DeviceItem, size: CGFloat) -> some View {
        let pending = pendingControlDeviceIds.contains(device.id)
        return HBDeviceColorPicker(
            deviceName: device.name,
            selection: dashboardColorBinding(for: device),
            size: max(size, 44)
        )
        .disabled(pending)
        .opacity(pending ? 0.55 : 1)
    }

    private func featuredThermostatControls(for device: DeviceItem, compact: Bool) -> some View {
        let pending = pendingControlDeviceIds.contains(device.id)
        let mode = thermostatMode(for: device)
        let onMode = thermostatOnMode(for: device)
        let targetTemp = Int(currentThermostatSetpoint(for: device).rounded())
        let currentTemp = device.temperature.map { Int($0.rounded()) }
        let isOff = mode == "off"

        return VStack(alignment: .leading, spacing: 12) {
            thermostatSetpointPanel(
                device: device,
                mode: mode,
                targetTemp: targetTemp,
                currentTemp: currentTemp,
                pending: pending,
                compact: compact
            )
            if isOff {
                Button {
                    let nextMode = isOff ? onMode : "off"
                    Task { await handleDeviceControl(deviceId: device.id, action: "set_mode", value: nextMode) }
                } label: {
                    Label(isOff ? "Turn On" : "Turn Off", systemImage: isOff ? "power.circle.fill" : "power.circle")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(HBPrimaryButtonStyle(compact: compact))
                .disabled(pending)
            } else {
                Button {
                    let nextMode = isOff ? onMode : "off"
                    Task { await handleDeviceControl(deviceId: device.id, action: "set_mode", value: nextMode) }
                } label: {
                    Label(isOff ? "Turn On" : "Turn Off", systemImage: isOff ? "power.circle.fill" : "power.circle")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(HBSecondaryButtonStyle(compact: compact))
                .disabled(pending)
            }



        }
    }

    private func thermostatSetpointPanel(
        device: DeviceItem,
        mode: String,
        targetTemp: Int,
        currentTemp: Int?,
        pending: Bool,
        compact: Bool
    ) -> some View {
        let modeColumns = Array(
            repeating: GridItem(.flexible(), spacing: 8),
            count: dashboardDynamicTypeSize.isAccessibilitySize ? 1 : (compact ? 2 : 4)
        )

        return VStack(spacing: compact ? 10 : 12) {
            HBDeviceTemperatureDial(target: targetTemp, current: currentTemp, mode: mode)

            Slider(
                value: Binding(
                    get: { currentThermostatSetpoint(for: device) },
                    set: { thermostatTemperatureDrafts[device.id] = clampThermostatTemperature($0) }
                ),
                in: 55...90,
                step: 1,
                onEditingChanged: { editing in
                    guard !editing else { return }
                    let next = Int(currentThermostatSetpoint(for: device).rounded())
                    Task { await handleDeviceControl(deviceId: device.id, action: "set_temperature", value: next) }
                }
            )
            .tint(HBPalette.accentBlue)
            .disabled(pending)
            .accessibilityLabel("Target temperature for \(device.name)")

            LazyVGrid(columns: modeColumns, spacing: 8) {
                ForEach(["auto", "cool", "heat", "off"], id: \.self) { thermostatMode in
                    thermostatModeChip(
                        device: device,
                        mode: thermostatMode,
                        activeMode: mode,
                        pending: pending,
                        compact: compact
                    )
                }
            }
        }

    }

    private func thermostatModeChip(
        device: DeviceItem,
        mode: String,
        activeMode: String,
        pending: Bool,
        compact: Bool
    ) -> some View {
        HBDeviceModeButton(title: mode, selected: activeMode == mode, disabled: pending) {
            Task { await handleDeviceControl(deviceId: device.id, action: "set_mode", value: mode) }
        }
    }

    private func quickScenePanel(for widget: DashboardWidgetItem) -> some View {
        let sceneCount: Int
        switch widget.size {
        case .small:
            sceneCount = 2
        case .medium:
            sceneCount = 3
        case .large:
            sceneCount = 4
        case .full:
            sceneCount = useLandscapeCompactLayout ? 5 : 6
        }

        let scopedScenes = Array(scenes.prefix(sceneCount))

        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Scene Launchpad")
                    .font(HBTypography.display(size: 11, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(2.6)
                    .foregroundStyle(HBPalette.textMuted)

                Label("Quick Scene Actions", systemImage: "play")
                    .font(HBTypography.display(size: useLandscapeCompactLayout ? 18 : 22, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
            }

            if scopedScenes.isEmpty {
                EmptyStateView(
                    title: "No favorite scenes yet",
                    subtitle: "Pin your most-used scenes and they will appear here for instant launch."
                )
            } else {
                ForEach(scopedScenes) { scene in
                    HBCardRow {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(scene.name)
                                    .font(HBTypography.display(size: 18, weight: .semibold))
                                    .foregroundStyle(HBPalette.textPrimary)
                                Text(scene.details)
                                    .font(HBTypography.body(size: 14, weight: .medium))
                                    .foregroundStyle(HBPalette.textSecondary)
                                    .lineLimit(widget.size == .small ? 1 : 2)
                            }

                            Spacer()

                            HStack(spacing: 8) {
                                Button("On") {
                                    Task { await activateScene(scene) }
                                }
                                .buttonStyle(HBSecondaryButtonStyle(compact: true))

                                Button("Off") {
                                    Task { await deactivateScene(scene) }
                                }
                                .buttonStyle(HBSecondaryButtonStyle(compact: true))
                            }
                        }
                    }
                }
            }
        }
    }

    private var voiceCommandPanel: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Voice Command Surface")
                    .font(HBTypography.display(size: 11, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(2.6)
                    .foregroundStyle(HBPalette.textMuted)

                Text("Launch a natural-language control pass")
                    .font(HBTypography.display(size: useLandscapeCompactLayout ? 20 : 24, weight: .bold))
                    .foregroundStyle(HBPalette.textPrimary)
            }

            Text("Type or speak a request and HomeBrain interprets the intent, confidence, and execution path.")
                .font(HBTypography.body(size: 15, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)

            TextField("Type a natural language command", text: $commandText)
                .hbPanelTextField()

            HStack(spacing: 10) {
                Button {
                    Task { await sendVoiceCommand() }
                } label: {
                    if isSendingCommand {
                        HStack(spacing: 8) {
                            ProgressView()
                                .tint(HBPalette.textPrimary)
                            Text("Sending...")
                        }
                        .frame(maxWidth: .infinity)
                    } else {
                        Label("Run Command", systemImage: "waveform")
                            .frame(maxWidth: .infinity)
                    }
                }
                .buttonStyle(HBPrimaryButtonStyle(compact: true))
                .disabled(commandText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isSendingCommand)

                Button("Refresh") {
                    Task { await loadDashboard() }
                }
                .buttonStyle(HBSecondaryButtonStyle(compact: true))
            }

            if !commandResponse.isEmpty {
                Text(commandResponse)
                    .font(HBTypography.body(size: 15, weight: .medium))
                    .foregroundStyle(HBPalette.textSecondary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(HBGlassBackground(cornerRadius: 18, variant: .panelSoft))
            }
        }
    }


    private func favoriteDevicesWidget(for widget: DashboardWidgetItem) -> some View {
        let limitedDevices: [DeviceItem]
        switch widget.size {
        case .small:
            limitedDevices = Array(featuredDevices.prefix(2))
        case .medium:
            limitedDevices = Array(featuredDevices.prefix(4))
        case .large:
            limitedDevices = Array(featuredDevices.prefix(6))
        case .full:
            limitedDevices = featuredDevices
        }

        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Priority Controls")
                    .font(HBTypography.display(size: 11, weight: .bold))
                    .textCase(.uppercase)
                    .tracking(2.6)
                    .foregroundStyle(HBPalette.textMuted)

                Text("Favorite Devices")
                    .font(HBTypography.display(size: useLandscapeCompactLayout ? 20 : 24, weight: .bold))
                    .foregroundStyle(
                        LinearGradient(
                            colors: [HBPalette.accentBlue, HBPalette.accentPurple],
                            startPoint: .leading,
                            endPoint: .trailing
                        )
                    )

                Text(
                    favoritesProfileId == nil
                    ? "Activate a user profile to pin favorite controls."
                    : "Profile-tuned shortcuts for your most-used devices."
                )
                .font(HBTypography.body(size: 14, weight: .medium))
                .foregroundStyle(HBPalette.textSecondary)
            }

            if limitedDevices.isEmpty {
                EmptyStateView(
                    title: "No favorite devices yet",
                    subtitle: favoritesProfileId == nil
                        ? "Create or activate a user profile, then favorite devices to pin them here."
                        : "Favorite your go-to devices from the Devices screen to pin them here."
                )
            } else {
                LazyVGrid(columns: favoriteDeviceColumns(for: widget), spacing: 10) {
                    ForEach(limitedDevices) { device in
                        VStack(alignment: .leading, spacing: 8) {
                            if isEditingDashboard {
                                favoriteDeviceSizeControls(for: widget, device: device)
                            }

                            featuredDeviceCard(device, cardSize: favoriteDeviceCardSize(for: widget, device: device))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
        }
    }

    private func devicesWidget(for widget: DashboardWidgetItem, availableWidth: CGFloat) -> some View {
        let selectedDevices = devicesForWidget(widget)

        return VStack(alignment: .leading, spacing: 12) {
            Text("\(selectedDevices.count) devices")
                .font(HBTypography.body(.caption))
                .foregroundStyle(HBPalette.textSecondary)

            if selectedDevices.isEmpty {
                EmptyStateView(
                    title: "No devices selected",
                    subtitle: "Choose one or more devices for this widget to build a dense control grid."
                )
            } else {
                LazyVGrid(columns: devicesWidgetColumns(availableWidth: availableWidth), spacing: 10) {
                    ForEach(selectedDevices) { device in
                        denseDeviceCard(device)
                    }
                }
            }
        }
    }

    private func denseDeviceCard(_ device: DeviceItem) -> some View {
        let pending = pendingControlDeviceIds.contains(device.id)
        let energySnapshot = liveEnergySnapshot(for: device)
        let energyPoints = deviceEnergyChartPoints(for: device, snapshot: energySnapshot)
        let thermostat = device.type == "thermostat"
        let statusText = dashboardDeviceStatusText(for: device)
        let currentPowerText = formatDashboardPowerValue(energySnapshot.powerValue, unit: energySnapshot.powerUnit)
        let energyTotalText = formatDashboardEnergyValue(energySnapshot.energyValue, unit: energySnapshot.energyUnit)

        return HBDevicePanel(inset: 14) {
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(device.name)
                        .font(HBTypography.body(.headline, weight: .bold))
                        .foregroundStyle(HBPalette.textPrimary)
                        .lineLimit(2...)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("dashboard-device-name-\(device.id)")
                    Text(device.displayRoom)
                        .font(HBTypography.body(.caption))
                        .foregroundStyle(HBPalette.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                HStack(spacing: 8) {
                    HBDeviceSymbol(symbol: iconForDevice(device.type), accent: HBDeviceAppearance.accent(for: device.type), glowingLight: device.type == "light" && device.status)
                    Text(device.isOnline ? (statusText ?? (device.status ? "On" : "Off")) : "Offline")
                        .font(HBTypography.body(.caption))
                        .foregroundStyle(HBPalette.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if supportsLightColor(device) {
                        dashboardColorWheelPicker(for: device, size: 44)
                    }
                }

                if energySnapshot.supportsEnergyMonitoring {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("CURRENT DRAW")
                                    .font(HBTypography.display(size: 10, weight: .bold))
                                    .tracking(1.4)
                                    .foregroundStyle(HBPalette.textMuted)
                                Text(currentPowerText)
                                    .font(HBTypography.body(size: 14, weight: .bold))
                                    .foregroundStyle(HBPalette.textPrimary)
                            }

                            Spacer(minLength: 8)

                            Image(systemName: "bolt.fill")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(HBPalette.accentGreen)
                        }

                        if let energyTotalText {
                            Text("Energy total \(energyTotalText)")
                                .font(HBTypography.body(.caption, weight: .medium))
                                .foregroundStyle(HBPalette.textSecondary)
                        }

                        if deviceEnergyLoadingDeviceIDs.contains(device.id) && energyPoints.isEmpty {
                            HStack(spacing: 6) {
                                ProgressView()
                                    .controlSize(.small)
                                Text("Loading history…")
                                    .font(HBTypography.body(.caption, weight: .medium))
                                    .foregroundStyle(HBPalette.textSecondary)
                            }
                            .frame(maxWidth: .infinity, minHeight: 56, alignment: .center)
                        } else if energyPoints.isEmpty {
                            Text("No recent power samples yet.")
                                .font(HBTypography.body(.caption, weight: .medium))
                                .foregroundStyle(HBPalette.textSecondary)
                                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                                .padding(.horizontal, 10)
                                .background(HBGlassBackground(cornerRadius: 14, variant: .panelSoft))
                        } else {
                            Chart {
                                ForEach(energyPoints) { point in
                                    LineMark(
                                        x: .value("Time", point.recordedAt),
                                        y: .value("Power", point.powerValue)
                                    )
                                    .interpolationMethod(.catmullRom)
                                    .lineStyle(.init(lineWidth: 2))
                                    .foregroundStyle(HBPalette.accentGreen)
                                }
                            }
                            .chartXAxis(.hidden)
                            .chartYAxis(.hidden)
                            .frame(height: 56)
                        }
                    }
                    .padding(10)
                    .background(HBGlassBackground(cornerRadius: 16, variant: .panelSoft))
                }

                if supportsLightFade(device) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Brightness")
                                .font(HBTypography.body(.caption, weight: .semibold))
                                .foregroundStyle(HBPalette.textSecondary)
                            Spacer()
                            Text("\(Int(currentDashboardLightBrightness(for: device).rounded()))%")
                                .font(HBTypography.body(.caption, weight: .semibold))
                                .foregroundStyle(HBPalette.textPrimary)
                        }

                        Slider(
                            value: Binding(
                                get: { currentDashboardLightBrightness(for: device) },
                                set: { dashboardLightBrightnessDrafts[device.id] = clampDashboardLightBrightness($0) }
                            ),
                            in: 0...100,
                            step: 1,
                            onEditingChanged: { editing in
                                guard !editing else { return }
                                let next = Int(currentDashboardLightBrightness(for: device).rounded())
                                Task { await handleDeviceControl(deviceId: device.id, action: "set_brightness", value: next) }
                            }
                        )
                        .tint(HBPalette.accentBlue)
                        .disabled(pending)
                        .accessibilityLabel("Brightness for \(device.name)")
                    }
                }

                if !thermostat {
                    Spacer(minLength: 0)
                }

                if thermostat {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: dashboardDynamicTypeSize.isAccessibilitySize ? 1 : 2), spacing: 8) {
                        ForEach(["auto", "cool", "heat", "off"], id: \.self) { mode in
                            thermostatModeChip(
                                device: device,
                                mode: mode,
                                activeMode: thermostatMode(for: device),
                                pending: pending,
                                compact: true
                            )
                        }
                    }
                }

                if device.status {
                    Button {
                        Task { await handleDenseDeviceToggle(device) }
                    } label: {
                        Label(denseDeviceToggleLabel(for: device), systemImage: "power.circle")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(HBSecondaryButtonStyle(compact: true))
                    .disabled(pending)
                    .accessibilityLabel("\(denseDeviceToggleLabel(for: device)) \(device.name)")
                } else {
                    Button {
                        Task { await handleDenseDeviceToggle(device) }
                    } label: {
                        Label(denseDeviceToggleLabel(for: device), systemImage: "power.circle.fill")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(HBPrimaryButtonStyle(compact: true))
                    .disabled(pending)
                    .accessibilityLabel("\(denseDeviceToggleLabel(for: device)) \(device.name)")
                }
            }
            .frame(maxWidth: .infinity, minHeight: useLandscapeCompactLayout ? 180 : 190, alignment: .topLeading)
        }
    }

    private func favoriteDeviceSizeControls(for widget: DashboardWidgetItem, device: DeviceItem) -> some View {
        let activeSize = favoriteDeviceCardSize(for: widget, device: device)

        return HStack(spacing: 8) {
            Text(device.name)
                .font(HBTypography.body(size: 12, weight: .semibold))
                .foregroundStyle(HBPalette.textPrimary)
                .lineLimit(1)

            Spacer(minLength: 8)

            ForEach(DashboardFavoriteDeviceCardSize.allCases) { size in
                let isActive = activeSize == size

                Button {
                    setFavoriteDeviceCardSize(widgetID: widget.id, deviceID: device.id, size: size)
                } label: {
                    Text(String(size.title.prefix(1)))
                        .font(HBTypography.body(size: 11, weight: .bold))
                        .foregroundStyle(isActive ? Color.white : HBPalette.textSecondary)
                        .frame(width: 26, height: 26)
                        .background(
                            Capsule()
                                .fill(
                                    isActive
                                    ? LinearGradient(
                                        colors: [HBPalette.accentBlue, HBPalette.accentPurple],
                                        startPoint: .leading,
                                        endPoint: .trailing
                                    )
                                    : LinearGradient(
                                        colors: [HBPalette.panelSoft.opacity(0.92), HBPalette.panel.opacity(0.72)],
                                        startPoint: .topLeading,
                                        endPoint: .bottomTrailing
                                    )
                                )
                        )
                        .overlay(
                            Capsule()
                                .stroke(isActive ? HBPalette.accentBlue.opacity(0.25) : HBPalette.panelStroke.opacity(0.4), lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(HBGlassBackground(cornerRadius: 16, variant: .panelSoft))
    }

    @ViewBuilder
    private func singleDeviceWidget(for widget: DashboardWidgetItem) -> some View {
        if let deviceId = widget.settings.deviceId,
           let device = inventory[deviceId] {
            featuredDeviceCard(device, cardSize: deviceCardSize(for: widget.size), label: widget.title)
        } else {
            EmptyStateView(
                title: "Device unavailable",
                subtitle: "This widget points to a device that is no longer available."
            )
        }
    }

    private func filteredDevices(
        searchText: String,
        sourceFilter: String,
        pinnedDeviceIDs: [String]
    ) -> [DeviceItem] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let matches = devices.filter { device in
            device.matchesSelectionFilters(searchText: query, sourceFilter: sourceFilter)
        }

        let pinnedIDs = Set(pinnedDeviceIDs.filter { !$0.isEmpty })
        if pinnedIDs.isEmpty {
            return matches
        }

        let pinnedDevices = devices.filter { device in
            pinnedIDs.contains(device.id) && !matches.contains(where: { $0.id == device.id })
        }
        return pinnedDevices + matches
    }

    private func orderedSelectedDeviceIDs(from selected: Set<String>, preservingUnknownFrom existing: [String]) -> [String] {
        let sortedKnownIDs = devices.map(\.id).filter { selected.contains($0) }
        let sortedKnownIDSet = Set(sortedKnownIDs)
        let unknownIDs = existing.filter { selected.contains($0) && !sortedKnownIDSet.contains($0) }
        return sortedKnownIDs + unknownIDs
    }

    private func togglePendingWidgetDeviceSelection(_ deviceID: String) {
        var selected = Set(pendingWidgetDeviceIDs)
        if selected.contains(deviceID) {
            selected.remove(deviceID)
        } else {
            selected.insert(deviceID)
        }

        pendingWidgetDeviceIDs = devices
            .map(\.id)
            .filter { selected.contains($0) }
    }

    private func toggleEditingWidgetDeviceSelection(_ deviceID: String) {
        var selected = Set(editingWidgetDeviceIDs)
        if selected.contains(deviceID) {
            selected.remove(deviceID)
        } else {
            selected.insert(deviceID)
        }

        editingWidgetDeviceIDs = orderedSelectedDeviceIDs(
            from: selected,
            preservingUnknownFrom: editingWidgetDeviceIDs
        )
    }

    private func selectFilteredEditingDevices() {
        let selected = Set(editingWidgetDeviceIDs + filteredEditingDevices.map(\.id))
        editingWidgetDeviceIDs = orderedSelectedDeviceIDs(
            from: selected,
            preservingUnknownFrom: editingWidgetDeviceIDs
        )
    }

    private func prepareAddWidgetSheet() {
        pendingWidgetType = .hero
        pendingWidgetTitle = DashboardWidgetType.hero.title
        pendingWidgetSize = .full
            pendingWidgetDeviceID = ""
            pendingWidgetDeviceIDs = []
            pendingWidgetDeviceSearch = ""
            pendingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
            pendingWeatherLocationMode = .saved
        pendingWeatherLocationQuery = ""
        showingAddWidgetSheet = true
    }

    private func prepareEditDevicesWidgetSheet(_ widget: DashboardWidgetItem) {
        guard widget.type == .devices else { return }
        let selectedIDs = Set(widget.settings.deviceIds)
        editingDevicesWidgetID = widget.id
        editingWidgetDeviceIDs = orderedSelectedDeviceIDs(
            from: selectedIDs,
            preservingUnknownFrom: widget.settings.deviceIds
        )
        editingWidgetDeviceSearch = ""
        editingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
    }

    private func applyDevicesWidgetEdits() {
        guard let widgetID = editingDevicesWidgetID else { return }
        let selectedIDs = dashboardNormalizeStringArray(editingWidgetDeviceIDs) ?? []
        guard !selectedIDs.isEmpty else { return }

        updateWidget(widgetID) { widget in
            widget.settings.deviceIds = selectedIDs
        }
        infoMessage = "Devices widget updated. Save the dashboard to keep changes."
        errorMessage = nil
        resetDevicesWidgetEditor()
    }

    private func resetDevicesWidgetEditor() {
        editingDevicesWidgetID = nil
        editingWidgetDeviceIDs = []
        editingWidgetDeviceSearch = ""
        editingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
    }

    private func updateWidget(_ widgetID: String, mutate: (inout DashboardWidgetItem) -> Void) {
        guard let currentView = currentDashboardView else { return }

        if let index = dashboardViews.firstIndex(where: { $0.id == currentView.id }) {
            var nextView = dashboardViews[index]
            guard let widgetIndex = nextView.widgets.firstIndex(where: { $0.id == widgetID }) else { return }
            mutate(&nextView.widgets[widgetIndex])
            dashboardViews[index] = nextView
            dashboardDirty = true
        }
    }

    private func moveWidget(_ widgetID: String, offset: Int) {
        guard let currentView = currentDashboardView,
              let viewIndex = dashboardViews.firstIndex(where: { $0.id == currentView.id }),
              let widgetIndex = dashboardViews[viewIndex].widgets.firstIndex(where: { $0.id == widgetID }) else {
            return
        }

        let destination = widgetIndex + offset
        guard dashboardViews[viewIndex].widgets.indices.contains(destination) else {
            return
        }

        var nextWidgets = dashboardViews[viewIndex].widgets
        let widget = nextWidgets.remove(at: widgetIndex)
        nextWidgets.insert(widget, at: destination)
        dashboardViews[viewIndex].widgets = nextWidgets
        dashboardDirty = true
    }

    private func removeWidget(_ widgetID: String) {
        guard let currentView = currentDashboardView,
              let viewIndex = dashboardViews.firstIndex(where: { $0.id == currentView.id }) else {
            return
        }

        dashboardViews[viewIndex].widgets.removeAll { $0.id == widgetID }
        dashboardDirty = true
    }

    private func addWidgetToCurrentDashboard() {
        guard let currentView = currentDashboardView,
              let viewIndex = dashboardViews.firstIndex(where: { $0.id == currentView.id }) else {
            return
        }

        if pendingWidgetType == .device && pendingWidgetDeviceID.isEmpty {
            return
        }
        if pendingWidgetType == .devices && pendingWidgetDeviceIDs.isEmpty {
            return
        }
        if pendingWidgetType == .weather
            && pendingWeatherLocationMode == .custom
            && pendingWeatherLocationQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return
        }

        let selectedDevice = inventory[pendingWidgetDeviceID]
        var settings = DashboardWidgetSettings()

        if pendingWidgetType == .device {
            settings.deviceId = pendingWidgetDeviceID
        }

        if pendingWidgetType == .devices {
            settings.deviceIds = pendingWidgetDeviceIDs
        }

        if pendingWidgetType == .weather {
            settings.weatherLocationMode = pendingWeatherLocationMode
            if pendingWeatherLocationMode == .custom {
                settings.weatherLocationQuery = pendingWeatherLocationQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }

        let trimmedTitle = pendingWidgetTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedTitle = pendingWidgetType == .device && (trimmedTitle.isEmpty || trimmedTitle == pendingWidgetType.title)
            ? selectedDevice?.name ?? pendingWidgetType.title
            : (trimmedTitle.isEmpty ? pendingWidgetType.title : trimmedTitle)

        let widget = DashboardSupport.makeWidget(
            type: pendingWidgetType,
            title: resolvedTitle,
            size: pendingWidgetSize,
            settings: settings
        )

        dashboardViews[viewIndex].widgets.append(widget)
        dashboardDirty = true
            pendingWidgetDeviceIDs = []
            pendingWidgetDeviceSearch = ""
            pendingWidgetDeviceSource = DeviceItem.allSelectionSourcesValue
            showingAddWidgetSheet = false
    }

    private func saveDashboardViews() async {
        guard let profileID = effectiveDashboardProfileID, !profileID.isEmpty else {
            errorMessage = "Create or activate a user profile to save dashboard layouts."
            return
        }

        isSavingDashboard = true
        defer { isSavingDashboard = false }

        do {
            let savedViews = try await DashboardSupport.saveViews(dashboardViews, profileId: profileID, apiClient: session.apiClient)
            dashboardViews = savedViews
            selectedDashboardViewID = DashboardSupport.resolveSelectedViewID(
                serverURL: session.serverURLString,
                profileId: profileID,
                views: savedViews,
                current: selectedDashboardViewID
            )
            dashboardDirty = false
            infoMessage = "Dashboard layout saved for this profile."
            errorMessage = nil
            DashboardSupport.setDefaultViewID(
                selectedDashboardViewID,
                serverURL: session.serverURLString,
                forProfileID: profileID
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func iconForDevice(_ type: String) -> String {
        switch type.lowercased() {
        case "light":
            return "lightbulb"
        case "thermostat":
            return "thermometer"
        case "lock":
            return "lock"
        case "garage":
            return "door.garage.closed"
        case "camera":
            return "camera"
        case "sensor":
            return "sensor.tag.radiowaves.forward"
        default:
            return "switch.2"
        }
    }

    private func syncDashboardChrome() {
        dashboardChrome.update(
            currentViewName: currentDashboardView?.name ?? "Dashboard",
            currentViewID: selectedDashboardViewID,
            views: dashboardViews.map { view in
                DashboardChromeState.ViewSummary(
                    id: view.id,
                    name: view.name,
                    widgetCount: view.widgets.count
                )
            },
            widgetCount: currentDashboardWidgets.count,
            isEditing: isEditingDashboard,
            isDirty: dashboardDirty,
            isSaving: isSavingDashboard,
            canEdit: favoritesProfileId != nil
        )
    }

    private func persistSelectedDashboardViewPreference() {
        guard !previewMode else {
            return
        }

        guard let profileID = effectiveDashboardProfileID, !profileID.isEmpty else {
            return
        }

        DashboardSupport.setDefaultViewID(
            selectedDashboardViewID,
            serverURL: session.serverURLString,
            forProfileID: profileID
        )
    }

    private func handleDashboardChromeCommand() {
        guard let command = dashboardChrome.takePendingCommand() else { return }

        switch command {
        case .toggleEditing:
            guard favoritesProfileId != nil else { return }
            withAnimation(.easeInOut(duration: 0.22)) {
                isEditingDashboard.toggle()
            }

        case .save:
            guard favoritesProfileId != nil, dashboardDirty, !isSavingDashboard else { return }
            Task { await saveDashboardViews() }

        case .addWidget:
            guard favoritesProfileId != nil, isEditingDashboard else { return }
            prepareAddWidgetSheet()

        case .createView:
            guard favoritesProfileId != nil, isEditingDashboard else { return }
            pendingDashboardName = ""
            dashboardNameAction = .create

        case .renameCurrentView:
            guard favoritesProfileId != nil,
                  isEditingDashboard,
                  let currentView = currentDashboardView else { return }
            pendingDashboardName = currentView.name
            dashboardNameAction = .rename(currentView.id)

        case .selectView(let viewID):
            guard dashboardViews.contains(where: { $0.id == viewID }) else { return }
            selectedDashboardViewID = viewID
        }
    }

    private var dashboardNameAlertTitle: String {
        switch dashboardNameAction {
        case .create:
            return "Create Dashboard"
        case .rename:
            return "Rename Dashboard"
        case nil:
            return "Dashboard"
        }
    }

    private var dashboardNameAlertMessage: String {
        switch dashboardNameAction {
        case .create:
            return "Create a new empty dashboard for this profile."
        case .rename:
            return "Update the name of the current dashboard."
        case nil:
            return ""
        }
    }

    private func dashboardNameAlertBinding() -> Binding<Bool> {
        Binding(
            get: { dashboardNameAction != nil },
            set: { if !$0 { dashboardNameAction = nil } }
        )
    }

    private func submitDashboardNameAction() {
        let trimmedName = pendingDashboardName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            return
        }

        switch dashboardNameAction {
        case .create:
            let nextView = DashboardSupport.emptyView(name: trimmedName)
            dashboardViews.append(nextView)
            selectedDashboardViewID = nextView.id
            dashboardDirty = true
            infoMessage = "\"\(trimmedName)\" created. Add widgets, then save when ready."

        case .rename(let viewID):
            guard let index = dashboardViews.firstIndex(where: { $0.id == viewID }) else {
                dashboardNameAction = nil
                return
            }

            dashboardViews[index].name = trimmedName
            if selectedDashboardViewID.isEmpty {
                selectedDashboardViewID = viewID
            }
            dashboardDirty = true
            infoMessage = "Dashboard renamed to \"\(trimmedName)\"."

        case nil:
            break
        }

        dashboardNameAction = nil
    }

    private func loadDashboard() async {
        guard !isDashboardLoadInFlight else {
            return
        }
        isDashboardLoadInFlight = true
        defer { isDashboardLoadInFlight = false }

        if previewMode {
            errorMessage = nil
            infoMessage = nil
            let previewDevices = Self.previewDashboardFocus()?.hasPrefix("lighting") == true ? UIPreviewData.theaterDevices : UIPreviewData.devices
            inventory = DeviceInventory(previewDevices)
            if ProcessInfo.processInfo.arguments.contains("-ui-preview-many-lights") {
                inventory.upsert((1...21).map { index in
                    DeviceItem(id: "preview-extra-light-\(index)", name: "Ceiling light \(index)",
                               type: "light", room: "Downstairs", status: true, isOnline: true,
                               brightness: 80, color: "#ffffff", properties: [:], lastSeen: "Just now")
                })
            }
            scenes = UIPreviewData.scenes.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            voiceDevices = UIPreviewData.voiceDevices
            securityStatus = Self.previewSecurityAlarmState() ?? "Disarmed"
            let fixture = UserDefaults.standard.string(forKey: "ui-preview-security-state") ?? securityStatus
            ambientSecurity = AmbientSecurity(response: [
                "success": true,
                "status": ["alarmState": fixture == "expiring" ? "disarmed" : fixture, "isOnline": fixture != "offline"]
            ], requestedAt: Date.now.addingTimeInterval(fixture == "expiring" ? -35 : 0))
            securitySensors = [
                DashboardSecuritySensorItem(
                    id: "preview-front-door-sensor",
                    localDeviceId: "preview-front-door-sensor",
                    smartThingsDeviceId: nil,
                    source: "homebrain-zigbee",
                    name: "Front Door Sensor",
                    room: "Entry",
                    sensorType: "doorWindow",
                    sensorTypeLabel: "Door / Window",
                    stateLabel: "Closed",
                    isActive: false,
                    isAvailable: true,
                    isOnline: true,
                    isMonitored: true,
                    isBypassed: false,
                    monitorState: "Monitored",
                    batteryLevel: Self.previewDashboardFocus() == "tablet-dashboard" ? 100 : 76,
                    batteryState: "ok",
                    lastSeen: "Just now",
                    requiresAttention: false
                ),
                DashboardSecuritySensorItem(
                    id: "preview-hall-motion",
                    localDeviceId: "preview-hall-motion",
                    smartThingsDeviceId: nil,
                    source: "homebrain-zigbee",
                    name: "Hall Motion Sensor",
                    room: "Upper Hall",
                    sensorType: "motion",
                    sensorTypeLabel: "Motion",
                    stateLabel: "Clear",
                    isActive: false,
                    isAvailable: true,
                    isOnline: true,
                    isMonitored: true,
                    isBypassed: false,
                    monitorState: "Monitored",
                    batteryLevel: 31,
                    batteryState: "ok",
                    lastSeen: "1m ago",
                    requiresAttention: false
                ),
                DashboardSecuritySensorItem(
                    id: "preview-garage-contact",
                    localDeviceId: nil,
                    smartThingsDeviceId: nil,
                    source: "homebrain-zigbee",
                    name: Self.previewDashboardFocus() == "tablet-dashboard" ? "Garage Entry Side Door Contact Sensor" : "Garage Entry Contact",
                    room: "Garage",
                    sensorType: "doorWindow",
                    sensorTypeLabel: "Door / Window",
                    stateLabel: "Unavailable",
                    isActive: false,
                    isAvailable: false,
                    isOnline: false,
                    isMonitored: true,
                    isBypassed: false,
                    monitorState: "Missing",
                    batteryLevel: nil,
                    batteryState: "unknown",
                    lastSeen: "Never",
                    requiresAttention: true
                )
            ]
            if Self.previewDashboardFocus() == "tablet-dashboard" {
                securitySmartThingsPlatformEnabled = false
                for (index, name) in ["Back Door", "Garage Entry", "Siren"].enumerated() {
                    let id = "preview-extra-\(index)"
                    securitySensors.append(DashboardSecuritySensorItem(
                        id: id, localDeviceId: id, name: name, sensorType: "doorWindow",
                        sensorTypeLabel: "Door / Window", stateLabel: "Closed", isActive: false,
                        isAvailable: true, isOnline: true, isMonitored: true, isBypassed: false,
                        monitorState: "Monitored", batteryLevel: 98 + index, batteryState: "ok",
                        lastSeen: "Just now", requiresAttention: false
                    ))
                }
            }
            securityVisibleSensorIDs = Self.previewSecuritySensorSelection() == "empty" ? [] : nil
            securityDoorLocks = [
                DashboardSecurityDoorLockItem(
                    id: "preview-lock",
                    localDeviceId: "preview-lock",
                    smartThingsDeviceId: nil,
                    source: "homebrain-zwave",
                    name: "Front Door Lock",
                    room: "Entry",
                    isLocked: true,
                    isOnline: true,
                    stateLabel: "Locked",
                    lastSeen: "5m ago"
                ),
                DashboardSecurityDoorLockItem(
                    id: "preview-back-door-lock",
                    localDeviceId: "preview-back-door-lock",
                    smartThingsDeviceId: nil,
                    source: "homebrain-zwave",
                    name: "Back Door Lock",
                    room: "Kitchen",
                    isLocked: false,
                    isOnline: true,
                    stateLabel: "Unlocked",
                    lastSeen: "Just now"
                )
            ]
            securitySirenOutputs = [
                DashboardSecuritySirenOutputItem(
                    id: "preview-kitchen-siren",
                    localDeviceId: "preview-kitchen-siren",
                    smartThingsDeviceId: nil,
                    source: "homebrain-zwave",
                    name: "Kitchen Siren",
                    room: "Kitchen",
                    isSelected: true,
                    isEnabled: true,
                    isOnline: true,
                    isActive: false,
                    stateLabel: "Ready",
                    lastSeen: "Just now"
                )
            ]
            securityZonesActive = securitySensors.filter(\.isActive).count
            securityZonesTotal = securitySensors.count
            systemStatus = "Online"
            favoritesProfileId = UIPreviewData.favoriteProfileId
            dashboardProfileId = UIPreviewData.favoriteProfileId
            favoriteDeviceIds = UIPreviewData.favoriteDeviceIds
            let previewViews = [previewDashboardView()]
            dashboardViews = previewViews
            selectedDashboardViewID = DashboardSupport.resolveSelectedViewID(
                serverURL: "preview",
                profileId: UIPreviewData.favoriteProfileId,
                views: previewViews,
                current: selectedDashboardViewID
            )
            dashboardDirty = false
            isLoading = false
            return
        }

        isLoading = true
        defer { isLoading = false }
        errorMessage = nil
        infoMessage = nil

        let securityLoadSequence = nextSecurityStatusRefreshSequence()
        let securityRequestKey = dashboardSecurityRefreshTaskKey
        let requestedAt = Date.now
        do {
            async let devicesTask = session.apiClient.get("/api/devices")
            async let scenesTask = session.apiClient.get("/api/scenes")
            async let voiceTask = session.apiClient.get("/api/voice/devices")
            async let securityTask = session.apiClient.get("/api/security-alarm/status", query: freshSecurityStatusQueryItems())
            async let profilesTask = session.apiClient.get("/api/profiles")

            let devicesResponse = try await devicesTask
            let scenesResponse = try await scenesTask
            let voiceResponse = try await voiceTask
            let securityResponse = try await securityTask
            let profilesResponse = try? await profilesTask
            let favoritesContext = profilesResponse.map(FavoritesSupport.deviceContext(fromProfilesPayload:)) ?? .empty
            let dashboardContext = profilesResponse.map(DashboardSupport.profileContext(fromProfilesPayload:)) ?? .empty

            let devicesObject = JSON.object(devicesResponse)
            let devicesData = JSON.object(devicesObject["data"])
            let deviceList = JSON.array(devicesData["devices"]).map(DeviceItem.from)

            let sceneObject = JSON.object(scenesResponse)
            let sceneList = JSON.array(sceneObject["scenes"]).map(SceneItem.from)

            let voiceObject = JSON.object(voiceResponse)
            let voiceList = JSON.array(voiceObject["devices"]).map(VoiceDeviceItem.from)

            inventory = DeviceInventory(deviceList)
            scenes = sceneList.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            voiceDevices = voiceList.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            if isCurrentSecurityStatusRefresh(securityLoadSequence) {
                applySecurityStatusResponse(securityResponse, requestedAt: requestedAt, requestKey: securityRequestKey)
            }
            applyFavoriteContext(favoritesContext)
            dashboardProfileId = dashboardContext.profileId ?? favoritesContext.profileId
            dashboardViews = dashboardContext.views
            selectedDashboardViewID = DashboardSupport.resolveSelectedViewID(
                serverURL: session.serverURLString,
                profileId: dashboardContext.profileId ?? favoritesContext.profileId,
                views: dashboardContext.views,
                current: selectedDashboardViewID
            )
            async let sensorSelection: Void = loadVisibleSecuritySensorSelection(profileId: effectiveDashboardProfileID)
            async let lockSelection: Void = loadVisibleSecurityLockSelection(profileId: effectiveDashboardProfileID)
            _ = await (sensorSelection, lockSelection)
            dashboardDirty = false
            errorMessage = nil
        } catch {
            guard !isExpectedCancellation(error), !Task.isCancelled else {
                return
            }
            if isCurrentSecurityStatusRefresh(securityLoadSequence) {
                ambientSecurity = .unavailable
            }
            errorMessage = error.localizedDescription
        }
    }

    private func previewDashboardView() -> DashboardViewItem {
        var view = DashboardSupport.defaultView(name: "Preview Dashboard")
        guard let focus = Self.previewDashboardFocus() else {
            return view
        }

        switch focus {
        case "ipad-overview":
            view.widgets = [
                DashboardSupport.makeWidget(type: .security, title: "Security Center", size: .medium),
                DashboardSupport.makeWidget(type: .weather, title: "Climate", size: .medium,
                                           settings: DashboardWidgetSettings(weatherLocationMode: .auto))
            ]
        case "lighting", "lighting-small":
            view.widgets = [DashboardSupport.makeWidget(
                type: .devices, title: "Theater Lighting", size: focus == "lighting-small" ? .small : .full,
                settings: DashboardWidgetSettings(deviceIds: UIPreviewData.theaterDevices.map(\.id))
            )]
        case "tablet-dashboard":
            view.widgets = [
                DashboardSupport.makeWidget(type: .security, title: "Security Center", size: .medium),
                DashboardSupport.makeWidget(type: .weather, title: "Climate", size: .medium,
                                            settings: DashboardWidgetSettings(weatherLocationMode: .auto))
            ]
        case "visual-pilot":
            view.widgets = [
                DashboardSupport.makeWidget(type: .hero, title: "Welcome Home", size: .full),
                DashboardSupport.makeWidget(type: .summary, title: "At a glance", size: .full),
                DashboardSupport.makeWidget(type: .device, title: "Patio Lights", size: .full, settings: DashboardWidgetSettings(deviceId: "preview-patio")),
                DashboardSupport.makeWidget(type: .device, title: "Upstairs Climate", size: .full, settings: DashboardWidgetSettings(deviceId: "preview-thermostat")),
                DashboardSupport.makeWidget(type: .weather, title: "Weather", size: .full)
            ]
        case "security":
            let securityWidgets = view.widgets.filter { $0.type == .security }
            if !securityWidgets.isEmpty {
                view.widgets = securityWidgets + view.widgets.filter { $0.type != .security }
            }
        case "climate", "weather":
            let weatherWidgets = view.widgets.filter { $0.type == .weather }
            if weatherWidgets.isEmpty {
                view.widgets = [
                    DashboardSupport.makeWidget(
                        type: .weather,
                        title: "Climate",
                        size: .medium,
                        settings: DashboardWidgetSettings(weatherLocationMode: .auto)
                    )
                ] + view.widgets
            } else {
                view.widgets = weatherWidgets + view.widgets.filter { $0.type != .weather }
            }
        default:
            break
        }
        return view
    }

    private static func previewDashboardFocus() -> String? {
        let processInfo = ProcessInfo.processInfo
        if let index = processInfo.arguments.firstIndex(of: "-ui-preview-dashboard-focus"),
           processInfo.arguments.indices.contains(index + 1) {
            return processInfo.arguments[index + 1].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        }

        return processInfo.environment["UI_PREVIEW_DASHBOARD_FOCUS"]?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private static func previewSecuritySensorSelection() -> String? {
        let processInfo = ProcessInfo.processInfo
        if let index = processInfo.arguments.firstIndex(of: "-ui-preview-security-sensors"),
           processInfo.arguments.indices.contains(index + 1) {
            return processInfo.arguments[index + 1].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        }

        return processInfo.environment["UI_PREVIEW_SECURITY_SENSORS"]?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private static func previewSecurityAlarmState() -> String? {
        let processInfo = ProcessInfo.processInfo
        let rawValue: String?
        if let index = processInfo.arguments.firstIndex(of: "-ui-preview-security-state"),
           processInfo.arguments.indices.contains(index + 1) {
            rawValue = processInfo.arguments[index + 1]
        } else {
            rawValue = processInfo.environment["UI_PREVIEW_SECURITY_STATE"]
        }

        switch rawValue?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "stay", "armedstay", "armed-stay", "armed_home", "armedhome":
            return "armedStay"
        case "away", "armedaway", "armed-away":
            return "armedAway"
        case "triggered", "alarm", "alarming":
            return "triggered"
        case "arming":
            return "arming"
        case "disarming":
            return "disarming"
        case "disarmed":
            return "Disarmed"
        default:
            return nil
        }
    }

    private static func previewWeatherSource() -> String? {
        let processInfo = ProcessInfo.processInfo
        if let index = processInfo.arguments.firstIndex(of: "-ui-preview-weather-source"),
           processInfo.arguments.indices.contains(index + 1) {
            return processInfo.arguments[index + 1].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        }

        return processInfo.environment["UI_PREVIEW_WEATHER_SOURCE"]?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private func applySecurityStatusResponse(_ response: Any, requestedAt: Date, requestKey: String) {
        let securityObject = JSON.object(response)
        if requestKey == dashboardSecurityRefreshTaskKey && !Task.isCancelled {
            ambientSecurity = AmbientSecurity(response: securityObject, requestedAt: requestedAt)
        }
        let statusObject = JSON.object(securityObject["status"])
        let alarmState = JSON.string(statusObject, "alarmState", fallback: "Unknown")
        let zoneObjects = JSON.array(statusObject["zones"])
        let sensorObjects = JSON.array(statusObject["sensors"])
        let doorLockObjects = JSON.array(statusObject["doorLocks"])
        let sirenOutputObjects = JSON.array(statusObject["sirenOutputs"])
        let totalSensors = JSON.int(statusObject, "sensorCount", fallback: JSON.int(statusObject, "zoneCount", fallback: zoneObjects.count))
        let activeSensors = JSON.int(
            statusObject,
            "activeSensorCount",
            fallback: zoneObjects.filter { JSON.bool($0, "active") }.count
        )
        let isOnline = JSON.bool(statusObject, "isOnline", fallback: true)
        let promptObject = JSON.object(statusObject["audioPrompts"])
        let pinSettings = JSON.object(statusObject["pinSettings"])
        let enabledPlatforms = JSON.object(statusObject["enabledPlatforms"])

        securityStatus = alarmState
        securityZonesActive = activeSensors
        securityZonesTotal = totalSensors
        securitySensors = sensorObjects.compactMap { DashboardSecuritySensorItem.from($0) }
        securityDoorLocks = doorLockObjects.compactMap { DashboardSecurityDoorLockItem.from($0) }
        securitySirenOutputs = sirenOutputObjects.compactMap { DashboardSecuritySirenOutputItem.from($0) }
        securityAudioPrompts = promptObject.reduce(into: [String: String]()) { result, entry in
            if let value = entry.value as? String, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                result[entry.key] = value
            }
        }
        securityExitDelaySeconds = JSON.int(statusObject, "exitDelaySeconds", fallback: 30)
        securitySecondsUntilArmed = JSON.int(statusObject, "secondsUntilArmed")
        securityHomeBrainPlatformEnabled = JSON.bool(enabledPlatforms, "homebrain", fallback: true)
        securitySmartThingsPlatformEnabled = JSON.bool(enabledPlatforms, "smartthings", fallback: true)
        securityRequirePinForArm = JSON.bool(pinSettings, "requireForArm")
        securityRequirePinForDisarm = JSON.bool(pinSettings, "requireForDisarm")
        systemStatus = isOnline ? "Online" : "Offline"
        playSecurityStatusEffects(alarmState: alarmState, secondsUntilArmed: securitySecondsUntilArmed)
    }

    private func freshRequestTimestampQueryItem() -> URLQueryItem {
        URLQueryItem(
            name: "_ts",
            value: String(Int(Date().timeIntervalSince1970 * 1000))
        )
    }

    private func freshSecurityStatusQueryItems(refreshDoorLocks: Bool = true) -> [URLQueryItem] {
        [
            URLQueryItem(
                name: "refreshDoorLocks",
                value: refreshDoorLocks ? "1" : "0"
            ),
            freshRequestTimestampQueryItem()
        ]
    }

    private func freshLockDeviceQueryItems(refresh: Bool = true) -> [URLQueryItem] {
        [
            URLQueryItem(name: "type", value: "lock"),
            URLQueryItem(name: "refresh", value: refresh ? "1" : "0"),
            freshRequestTimestampQueryItem()
        ]
    }

    private func nextSecurityStatusRefreshSequence() -> Int {
        securityStatusRefreshSequence += 1
        return securityStatusRefreshSequence
    }

    private func isCurrentSecurityStatusRefresh(_ sequence: Int) -> Bool {
        sequence == securityStatusRefreshSequence
    }

    private func refreshSecurityStatus(force: Bool = false) async {
        guard force || activeSecurityRefresh == nil else {
            return
        }

        let refreshSequence = nextSecurityStatusRefreshSequence()
        activeSecurityRefresh = refreshSequence
        defer {
            // A full dashboard reload may supersede the response without owning this request.
            if activeSecurityRefresh == refreshSequence {
                activeSecurityRefresh = nil
            }
        }

        if previewMode {
            systemStatus = "Online"
            return
        }

        let securityRequestKey = dashboardSecurityRefreshTaskKey
        let requestedAt = Date.now
        do {
            let response = try await session.apiClient.get("/api/security-alarm/status", query: freshSecurityStatusQueryItems())
            guard isCurrentSecurityStatusRefresh(refreshSequence) else {
                return
            }

            applySecurityStatusResponse(response, requestedAt: requestedAt, requestKey: securityRequestKey)
            errorMessage = nil
            await refreshSecurityDoorLocksFromDevices()
        } catch {
            guard !isExpectedCancellation(error), !Task.isCancelled else {
                return
            }
            if isCurrentSecurityStatusRefresh(refreshSequence) {
                ambientSecurity = .unavailable
                errorMessage = error.localizedDescription
            }
        }
    }

    private func isExpectedCancellation(_ error: Error) -> Bool {
        if error is CancellationError {
            return true
        }

        let nsError = error as NSError
        return nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled
    }

    private func refreshSecurityDoorLocksFromDevices() async {
        guard !previewMode else {
            return
        }

        do {
            let response = try await session.apiClient.get("/api/devices", query: freshLockDeviceQueryItems())
            let root = JSON.object(response)
            let data = JSON.object(root["data"])
            let lockDevices = JSON.array(data["devices"]).map(DeviceItem.from)

            upsertDevices(lockDevices)
        } catch {
            // Keep the dashboard usable even if the lock-only reconciliation call fails.
        }
    }

    private func refreshDashboardDevicesFromAPI() async {
        guard !previewMode else {
            return
        }

        do {
            let response = try await session.apiClient.get("/api/devices")
            let object = JSON.object(response)
            let data = JSON.object(object["data"])
            let list = JSON.array(data["devices"]).map(DeviceItem.from)
            inventory = DeviceInventory(list)
            list.forEach(syncSecuritySummaries)
        } catch {
            // The device stream is still the fast path; this fallback should stay quiet on transient misses.
        }
    }

    private func listenForDashboardDeviceUpdates() async {
        var reconnectAttempt = 0

        while !Task.isCancelled {
            guard let streamURL = session.apiClient.streamURL("/api/devices/stream") else {
                return
            }

            var streamOpenedAt: Date?

            do {
                let accessToken = try await session.validAccessToken()
                var request = URLRequest(url: streamURL)
                request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
                request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")

                let (bytes, response) = try await URLSession.shared.bytes(for: request)

                guard let httpResponse = response as? HTTPURLResponse else {
                    throw APIError.invalidResponse
                }

                if httpResponse.statusCode == 401 || httpResponse.statusCode == 403 {
                    try await session.refreshTokens()
                    continue
                }

                guard (200..<300).contains(httpResponse.statusCode) else {
                    throw APIError.server(statusCode: httpResponse.statusCode, message: "Failed to open device update stream.")
                }

                session.reportBackendRequestSucceeded()
                streamOpenedAt = Date()

                var eventName = "message"
                var dataLines: [String] = []

                for try await line in bytes.lines {
                    if Task.isCancelled {
                        return
                    }

                    if line.hasPrefix(":") {
                        continue
                    }

                    if line.isEmpty {
                        await handleDashboardDeviceStreamEvent(name: eventName, dataLines: dataLines)
                        eventName = "message"
                        dataLines.removeAll(keepingCapacity: true)
                        continue
                    }

                    if line.hasPrefix("event:") {
                        eventName = String(line.dropFirst("event:".count)).trimmingCharacters(in: .whitespaces)
                        continue
                    }

                    if line.hasPrefix("data:") {
                        dataLines.append(String(line.dropFirst("data:".count)).trimmingCharacters(in: .whitespaces))
                    }
                }

                await handleDashboardDeviceStreamEvent(name: eventName, dataLines: dataLines)

                guard !Task.isCancelled else {
                    return
                }

                session.reportTransientBackendFailure(
                    APIError.transientBackendUnavailable(message: "Live device updates are reconnecting."),
                    path: "/api/devices/stream"
                )
                let delayAttempt = dashboardStreamReconnectDelayAttempt(
                    current: reconnectAttempt,
                    streamOpenedAt: streamOpenedAt
                )
                reconnectAttempt = nextDashboardStreamReconnectAttempt(
                    current: reconnectAttempt,
                    streamOpenedAt: streamOpenedAt
                )
                await sleepBeforeDashboardStreamReconnect(attempt: delayAttempt)
            } catch {
                if Task.isCancelled {
                    return
                }

                if case APIError.unauthorized = error {
                    return
                }

                session.reportTransientBackendFailure(error, path: "/api/devices/stream")
                let delayAttempt = dashboardStreamReconnectDelayAttempt(
                    current: reconnectAttempt,
                    streamOpenedAt: streamOpenedAt
                )
                reconnectAttempt = nextDashboardStreamReconnectAttempt(
                    current: reconnectAttempt,
                    streamOpenedAt: streamOpenedAt
                )
                await sleepBeforeDashboardStreamReconnect(attempt: delayAttempt)
            }
        }
    }

    private func dashboardStreamReconnectDelayAttempt(current: Int, streamOpenedAt: Date?) -> Int {
        if let streamOpenedAt, Date().timeIntervalSince(streamOpenedAt) >= 30 {
            return 0
        }

        return current
    }

    private func nextDashboardStreamReconnectAttempt(current: Int, streamOpenedAt: Date?) -> Int {
        if let streamOpenedAt, Date().timeIntervalSince(streamOpenedAt) >= 30 {
            return 0
        }

        return min(current + 1, 4)
    }

    private func sleepBeforeDashboardStreamReconnect(attempt: Int) async {
        let delays: [TimeInterval] = [2, 5, 10, 20, 30]
        let delay = delays[min(attempt, delays.count - 1)]
        do {
            try await Task.sleep(for: .seconds(delay))
        } catch {
            // The enclosing SwiftUI task owns cancellation.
        }
    }

    private func handleDashboardDeviceStreamEvent(name: String, dataLines: [String]) async {
        guard name != "ready", !dataLines.isEmpty else {
            return
        }

        let rawPayload = dataLines.joined(separator: "\n")
        guard let data = rawPayload.data(using: .utf8) else {
            return
        }

        guard let json = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else {
            return
        }

        let payloadObject = JSON.object(json)
        let deviceObjects = JSON.array(payloadObject["devices"])
        guard !deviceObjects.isEmpty else {
            return
        }

        let updates = deviceObjects.map { DeviceItem.from(JSON.object($0)) }
        let shouldRefreshSecurity = updates.contains(where: deviceAffectsSecuritySummary)
        upsertDevices(updates)
        if shouldRefreshSecurity {
            await refreshSecurityStatus()
        }
    }

    private func toggleDevice(_ device: DeviceItem) async {
        await handleDeviceControl(
            deviceId: device.id,
            action: device.status ? "turn_off" : "turn_on"
        )
    }

    private var lightsOnSheet: some View {
        let server = session.serverURLString
        let identity = session.credentialTaskIdentity
        return DashboardLightsSheet(
            lights: devices.filter(\.isLightOn),
            offlineCount: devices.count { $0.type == "light" && !$0.isOnline },
            pending: pendingControlDeviceIds
        ) { id in
            guard dashboardChrome.showingLights, server == session.serverURLString,
                  identity == session.credentialTaskIdentity, !pendingControlDeviceIds.contains(id),
                  let light = inventory[id], light.isLightOn else { return false }
            return await handleDeviceControl(deviceId: id, action: "turn_off")
        }
    }

    @discardableResult
    private func handleDeviceControl(deviceId: String, action: String, value: Any? = nil) async -> Bool {
        pendingControlDeviceIds.insert(deviceId)
        defer {
            pendingControlDeviceIds.remove(deviceId)
        }

        if previewMode {
            applyControlLocally(deviceId: deviceId, action: action, value: value)
            if action == "set_brightness" {
                dashboardLightBrightnessDrafts.removeValue(forKey: deviceId)
            }
            if action == "set_color" {
                dashboardLightColorDrafts.removeValue(forKey: deviceId)
            }
            if action == "set_temperature" {
                thermostatTemperatureDrafts.removeValue(forKey: deviceId)
            }
            return true
        }

        do {
            var payload: [String: Any] = [
                "deviceId": deviceId,
                "action": action
            ]
            if let value {
                payload["value"] = value
            }

            let response = try await session.apiClient.post("/api/devices/control", body: payload)
            let root = JSON.object(response)
            let data = JSON.object(root["data"])
            let updatedObject = JSON.object(data["device"])

            if !updatedObject.isEmpty {
                let updated = DeviceItem.from(updatedObject)
                upsertDevices([updated])
            } else {
                applyControlLocally(deviceId: deviceId, action: action, value: value)
            }

            if action == "set_brightness" {
                dashboardLightBrightnessDrafts.removeValue(forKey: deviceId)
            }
            if action == "set_color" {
                dashboardLightColorDrafts.removeValue(forKey: deviceId)
            }
            if action == "set_temperature" {
                thermostatTemperatureDrafts.removeValue(forKey: deviceId)
            }
            return action != "turn_off" || inventory[deviceId]?.status == false
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    private func applyControlLocally(deviceId: String, action: String, value: Any?) {
        guard var updated = inventory[deviceId] else { return }

        switch action {
        case "turn_on":
            updated.status = true

        case "turn_off":
            updated.status = false

        case "lock":
            updated.status = true

        case "unlock":
            updated.status = false

        case "set_brightness":
            if let brightness = numberValue(from: value) {
                let clamped = clampDashboardLightBrightness(brightness)
                updated.brightness = clamped
                updated.status = clamped > 0
                dashboardLightBrightnessDrafts[deviceId] = clamped
            }

        case "set_color":
            if let color = DeviceItem.normalizedHexColor(stringValue(value)) {
                updated.color = color
                updated.status = true
                dashboardLightColorDrafts[deviceId] = color
            }

        case "set_temperature":
            if let target = numberValue(from: value) {
                updated.targetTemperature = clampThermostatTemperature(target)
                updated.status = true
            }

        case "set_mode":
            if let mode = normalizeThermostatMode(value) {
                updated.status = mode != "off"
                updated.properties["hvacMode"] = mode
                updated.properties["smartThingsThermostatMode"] = mode
                if mode != "off" {
                    updated.properties["smartThingsLastActiveThermostatMode"] = mode
                }
            }

        default:
            break
        }

        upsertDevices([updated])
    }

    private func upsertDevices(_ updates: [DeviceItem]) {
        inventory.upsert(updates)
        updates.forEach(syncSecuritySummaries)
    }

    private func deviceAffectsSecuritySummary(_ device: DeviceItem) -> Bool {
        device.affectsSecuritySummary
    }

    private func deviceSmartThingsCapabilities(_ device: DeviceItem) -> [String] {
        let primary = device.properties["smartThingsCapabilities"] as? [String] ?? []
        let fallback = device.properties["smartthingsCapabilities"] as? [String] ?? []
        return (primary + fallback)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    private func deviceSmartThingsDeviceID(_ device: DeviceItem) -> String? {
        let primary = (device.properties["smartThingsDeviceId"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let fallback = (device.properties["smartthingsDeviceId"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let resolved = primary?.isEmpty == false ? primary : fallback
        return (resolved?.isEmpty == false) ? resolved : nil
    }

    private func deviceSecuritySource(_ device: DeviceItem) -> String {
        stringValue(device.properties["source"]).lowercased()
    }

    private func securitySummarySource(_ source: String?) -> String {
        (source ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private func canMatchSecuritySummaryBySmartThingsID(summarySource: String?, deviceSource: String, smartThingsDeviceID: String?) -> Bool {
        guard smartThingsDeviceID?.isEmpty == false else {
            return false
        }

        let normalizedSummarySource = securitySummarySource(summarySource)
        return deviceSource == "smartthings" && (normalizedSummarySource.isEmpty || normalizedSummarySource == "smartthings")
    }

    private func syncSecuritySummaries(with device: DeviceItem) {
        let smartThingsDeviceID = deviceSmartThingsDeviceID(device)
        let source = deviceSecuritySource(device)

        if let sensorIndex = securitySensors.firstIndex(where: {
            $0.localDeviceId == device.id ||
            $0.id == device.id ||
            (
                $0.smartThingsDeviceId != nil &&
                $0.smartThingsDeviceId == smartThingsDeviceID &&
                canMatchSecuritySummaryBySmartThingsID(
                    summarySource: $0.source,
                    deviceSource: source,
                    smartThingsDeviceID: smartThingsDeviceID
                )
            )
        }) {
            let sensorType = device.effectiveSecuritySensorType ?? securitySensors[sensorIndex].sensorType
            let isActive = device.effectiveSecurityActive ?? device.status

            securitySensors[sensorIndex].name = device.name
            securitySensors[sensorIndex].room = device.room
            securitySensors[sensorIndex].smartThingsDeviceId = smartThingsDeviceID ?? securitySensors[sensorIndex].smartThingsDeviceId
            if !source.isEmpty {
                securitySensors[sensorIndex].source = source
            }
            securitySensors[sensorIndex].sensorType = sensorType
            securitySensors[sensorIndex].sensorTypeLabel = securitySensorTypeLabel(for: sensorType)
            securitySensors[sensorIndex].isAvailable = true
            securitySensors[sensorIndex].isOnline = device.isOnline
            securitySensors[sensorIndex].isActive = isActive
            securitySensors[sensorIndex].stateLabel = device.effectiveSensorStateLabel ?? securityStateLabel(
                sensorType: sensorType,
                isActive: isActive,
                isAvailable: true
            )
            securitySensors[sensorIndex].lastSeen = device.lastSeen
            let batteryState = securitySensors[sensorIndex].batteryState
            securitySensors[sensorIndex].requiresAttention = !device.isOnline || batteryState == "low" || batteryState == "critical"
        }

        if let doorLockIndex = securityDoorLocks.firstIndex(where: {
            $0.localDeviceId == device.id ||
            $0.id == device.id ||
            (
                $0.smartThingsDeviceId != nil &&
                $0.smartThingsDeviceId == smartThingsDeviceID &&
                canMatchSecuritySummaryBySmartThingsID(
                    summarySource: $0.source,
                    deviceSource: source,
                    smartThingsDeviceID: smartThingsDeviceID
                )
            )
        }) {
            securityDoorLocks[doorLockIndex].name = device.name
            securityDoorLocks[doorLockIndex].room = device.room
            securityDoorLocks[doorLockIndex].smartThingsDeviceId = smartThingsDeviceID ?? securityDoorLocks[doorLockIndex].smartThingsDeviceId
            if !source.isEmpty {
                securityDoorLocks[doorLockIndex].source = source
            }
            securityDoorLocks[doorLockIndex].isLocked = device.status
            securityDoorLocks[doorLockIndex].isOnline = device.isOnline
            securityDoorLocks[doorLockIndex].stateLabel = device.status ? "Locked" : "Unlocked"
            securityDoorLocks[doorLockIndex].lastSeen = device.lastSeen
        }

        if let sirenIndex = securitySirenOutputs.firstIndex(where: {
            $0.localDeviceId == device.id ||
            $0.id == device.id ||
            (
                $0.smartThingsDeviceId != nil &&
                $0.smartThingsDeviceId == smartThingsDeviceID &&
                canMatchSecuritySummaryBySmartThingsID(
                    summarySource: $0.source,
                    deviceSource: source,
                    smartThingsDeviceID: smartThingsDeviceID
                )
            )
        }) {
            securitySirenOutputs[sirenIndex].name = device.name
            securitySirenOutputs[sirenIndex].room = device.room
            securitySirenOutputs[sirenIndex].smartThingsDeviceId = smartThingsDeviceID ?? securitySirenOutputs[sirenIndex].smartThingsDeviceId
            if !source.isEmpty {
                securitySirenOutputs[sirenIndex].source = source
            }
            securitySirenOutputs[sirenIndex].isOnline = device.isOnline
            securitySirenOutputs[sirenIndex].isActive = device.status
            securitySirenOutputs[sirenIndex].stateLabel = device.status ? "Sounding" : "Ready"
            securitySirenOutputs[sirenIndex].lastSeen = device.lastSeen
        }

        securityZonesActive = securitySensors.filter(\.isActive).count
        securityZonesTotal = securitySensors.count
    }

    private func numberValue(from value: Any?) -> Double? {
        if let value = value as? Double { return value }
        if let value = value as? Int { return Double(value) }
        if let value = value as? NSNumber { return value.doubleValue }
        if let value = value as? String, let parsed = Double(value) { return parsed }
        return nil
    }

    private func normalizeThermostatMode(_ value: Any?) -> String? {
        guard let value else { return nil }
        let raw = String(describing: value)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: " ", with: "")
            .replacingOccurrences(of: "_", with: "")
            .replacingOccurrences(of: "-", with: "")

        switch raw {
        case "auto":
            return "auto"
        case "cool":
            return "cool"
        case "heat", "auxheatonly", "emergencyheat":
            return "heat"
        case "off":
            return "off"
        default:
            return nil
        }
    }

    private func thermostatMode(for device: DeviceItem) -> String {
        let candidates: [Any?] = [
            device.properties["smartThingsThermostatMode"],
            device.properties["ecobeeHvacMode"],
            device.properties["hvacMode"]
        ]

        for candidate in candidates {
            if let normalized = normalizeThermostatMode(candidate) {
                return normalized
            }
        }

        return "auto"
    }

    private func thermostatOnMode(for device: DeviceItem) -> String {
        let mode = thermostatMode(for: device)
        if mode != "off" {
            return mode
        }

        if let fallback = normalizeThermostatMode(
            device.properties["smartThingsLastActiveThermostatMode"]
                ?? device.properties["ecobeeLastActiveHvacMode"]
        ) {
            return fallback
        }

        return "auto"
    }

    private func thermostatTargetTemperature(for device: DeviceItem) -> Int {
        if let target = device.targetTemperature {
            return Int(clampThermostatTemperature(target))
        }
        if let current = device.temperature {
            return Int(clampThermostatTemperature(current))
        }
        return 68
    }

    private func clampThermostatTemperature(_ value: Double) -> Double {
        let clamped = min(90, max(55, value))
        return clamped.rounded()
    }

    private func currentThermostatSetpoint(for device: DeviceItem) -> Double {
        if let draft = thermostatTemperatureDrafts[device.id] {
            return clampThermostatTemperature(draft)
        }
        return Double(thermostatTargetTemperature(for: device))
    }

    private func clampDashboardLightBrightness(_ value: Double) -> Double {
        min(100, max(0, value)).rounded()
    }

    private func currentDashboardLightBrightness(for device: DeviceItem) -> Double {
        if let draft = dashboardLightBrightnessDrafts[device.id] {
            return clampDashboardLightBrightness(draft)
        }
        return clampDashboardLightBrightness(device.brightness)
    }

    private func currentDashboardLightColor(for device: DeviceItem) -> String {
        if let draft = dashboardLightColorDrafts[device.id],
           let normalized = DeviceItem.normalizedHexColor(draft) {
            return normalized
        }
        if let normalized = DeviceItem.normalizedHexColor(device.color) {
            return normalized
        }
        return "#ffffff"
    }

    private func dashboardColorBinding(for device: DeviceItem) -> Binding<Color> {
        Binding {
            Color(hex: currentDashboardLightColor(for: device)) ?? .white
        } set: { newColor in
            if let hex = newColor.toHexRGB() {
                let normalized = hex.lowercased()
                let current = currentDashboardLightColor(for: device)
                dashboardLightColorDrafts[device.id] = normalized
                guard normalized != current else {
                    return
                }
                Task {
                    await handleDeviceControl(
                        deviceId: device.id,
                        action: "set_color",
                        value: normalized
                    )
                }
            }
        }
    }

    private func devicesForWidget(_ widget: DashboardWidgetItem) -> [DeviceItem] {
        widget.settings.deviceIds.compactMap { inventory[$0] }
    }

    private func handleDenseDeviceToggle(_ device: DeviceItem) async {
        if device.type == "thermostat" {
            let mode = thermostatMode(for: device)
            await handleDeviceControl(
                deviceId: device.id,
                action: "set_mode",
                value: mode == "off" ? thermostatOnMode(for: device) : "off"
            )
            return
        }

        if device.type == "lock" {
            await handleDeviceControl(
                deviceId: device.id,
                action: device.status ? "unlock" : "lock"
            )
            return
        }

        await handleDeviceControl(
            deviceId: device.id,
            action: device.status ? "turn_off" : "turn_on"
        )
    }

    private func denseDeviceToggleLabel(for device: DeviceItem) -> String {
        if device.type == "lock" {
            return device.status ? "Unlock" : "Lock"
        }

        return device.status ? "Turn Off" : "Turn On"
    }

    private func dashboardDeviceStatusText(for device: DeviceItem) -> String? {
        if device.type == "thermostat" {
            let mode = thermostatMode(for: device).uppercased()
            let current = device.temperature.map { "\(Int($0.rounded()))°F" } ?? "--"
            let target = "\(thermostatTargetTemperature(for: device))°F"
            return "\(mode) • \(current) now • \(target) target"
        }
        if device.type == "sensor" {
            return device.effectiveSensorStateLabel
        }
        if device.type == "lock" {
            return device.status ? "Locked" : "Unlocked"
        }

        return nil
    }

    private func formatDashboardPowerValue(_ value: Double?, unit: String) -> String {
        guard let value else {
            return "--"
        }

        if abs(value) >= 100 {
            return "\(Int(value.rounded())) \(unit)"
        }

        return "\(String(format: "%.1f", value)) \(unit)"
    }

    private func formatDashboardEnergyValue(_ value: Double?, unit: String) -> String? {
        guard let value else {
            return nil
        }

        let digits = abs(value) >= 10 ? 1 : 2
        return "\(String(format: "%.\(digits)f", value)) \(unit)"
    }

    private func liveEnergySnapshot(for device: DeviceItem) -> DashboardLiveEnergySnapshot {
        let capabilities = smartThingsCapabilities(for: device)
        let attributeValues = JSON.object(device.properties["smartThingsAttributeValues"])
        let attributeMetadata = JSON.object(device.properties["smartThingsAttributeMetadata"])
        let powerMetadata = JSON.object(JSON.object(attributeMetadata["powerMeter"])["power"])
        let energyMetadata = JSON.object(JSON.object(attributeMetadata["energyMeter"])["energy"])
        let powerValue = dashboardOptionalDouble(JSON.object(attributeValues["powerMeter"])["power"])
        let energyValue = dashboardOptionalDouble(JSON.object(attributeValues["energyMeter"])["energy"])

        return DashboardLiveEnergySnapshot(
            supportsEnergyMonitoring: capabilities.contains("powerMeter")
                || capabilities.contains("energyMeter")
                || powerValue != nil
                || energyValue != nil,
            powerValue: powerValue,
            powerUnit: JSON.string(powerMetadata, "unit", fallback: "W"),
            powerTimestamp: JSON.date(from: JSON.optionalString(powerMetadata, "timestamp")),
            energyValue: energyValue,
            energyUnit: JSON.string(energyMetadata, "unit", fallback: "kWh"),
            energyTimestamp: JSON.date(from: JSON.optionalString(energyMetadata, "timestamp"))
        )
    }

    private func deviceEnergyChartPoints(for device: DeviceItem, snapshot: DashboardLiveEnergySnapshot) -> [DashboardDeviceEnergyPoint] {
        var samples = deviceEnergySamplesByDeviceID[device.id] ?? []

        if snapshot.powerValue != nil || snapshot.energyValue != nil {
            let recordedAt = snapshot.powerTimestamp
                ?? snapshot.energyTimestamp
                ?? JSON.date(from: device.lastSeen)
                ?? Date()

            let liveSample = DashboardDeviceEnergySample(
                id: "live-\(device.id)-\(recordedAt.timeIntervalSince1970)",
                recordedAt: recordedAt,
                power: snapshot.powerValue.map {
                    DashboardDeviceEnergyMeasurement(
                        value: $0,
                        unit: snapshot.powerUnit,
                        timestamp: snapshot.powerTimestamp
                    )
                },
                energy: snapshot.energyValue.map {
                    DashboardDeviceEnergyMeasurement(
                        value: $0,
                        unit: snapshot.energyUnit,
                        timestamp: snapshot.energyTimestamp
                    )
                }
            )

            samples.removeAll { abs($0.recordedAt.timeIntervalSince(recordedAt)) < 1 }
            samples.append(liveSample)
        }

        return samples
            .sorted { $0.recordedAt < $1.recordedAt }
            .compactMap { sample in
                guard let power = sample.power?.value else {
                    return nil
                }

                return DashboardDeviceEnergyPoint(
                    id: sample.id,
                    recordedAt: sample.recordedAt,
                    powerValue: power
                )
            }
            .suffix(72)
            .map { $0 }
    }

    private func normalizedSmartThingsValue(_ value: Any) -> String {
        if let string = value as? String {
            return string.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let object = value as? [String: Any] {
            if let id = object["id"] as? String, !id.isEmpty { return id.trimmingCharacters(in: .whitespacesAndNewlines) }
            if let capabilityId = object["capabilityId"] as? String, !capabilityId.isEmpty { return capabilityId.trimmingCharacters(in: .whitespacesAndNewlines) }
            if let name = object["name"] as? String, !name.isEmpty { return name.trimmingCharacters(in: .whitespacesAndNewlines) }
        }
        return ""
    }

    private func smartThingsCapabilities(for device: DeviceItem) -> Set<String> {
        let raw = (device.properties["smartThingsCapabilities"] as? [Any] ?? [])
            + (device.properties["smartthingsCapabilities"] as? [Any] ?? [])

        return Set(
            raw
                .map(normalizedSmartThingsValue)
                .filter { !$0.isEmpty }
        )
    }

    private func smartThingsCategories(for device: DeviceItem) -> Set<String> {
        let raw = (device.properties["smartThingsCategories"] as? [Any] ?? [])
            + (device.properties["smartthingsCategories"] as? [Any] ?? [])

        return Set(
            raw
                .map(normalizedSmartThingsValue)
                .filter { !$0.isEmpty }
                .map { $0.lowercased() }
        )
    }

    private func looksLikeSmartThingsDimmer(_ device: DeviceItem) -> Bool {
        let descriptor = [
            stringValue(device.properties["smartThingsDeviceTypeName"]),
            stringValue(device.properties["smartThingsPresentationId"]),
            device.name
        ]
            .filter { !$0.isEmpty }
            .joined(separator: " ")
            .lowercased()

        return descriptor.contains("dimmer")
    }

    private func hasSmartThingsLevelState(_ device: DeviceItem) -> Bool {
        let attributeValues = JSON.object(device.properties["smartThingsAttributeValues"])
        let attributeMetadata = JSON.object(device.properties["smartThingsAttributeMetadata"])
        let levelValue = JSON.object(attributeValues["switchLevel"])["level"]
        let levelObject = JSON.object(levelValue)
        let levelMetadata = JSON.object(JSON.object(attributeMetadata["switchLevel"])["level"])

        return levelValue is NSNumber
            || levelValue is String
            || !levelObject.isEmpty
            || !levelMetadata.isEmpty
    }

    private func isSmartThingsBackedDevice(_ device: DeviceItem) -> Bool {
        let source = stringValue(device.properties["source"]).lowercased()
        let hasDeviceId = !stringValue(device.properties["smartThingsDeviceId"]).isEmpty
        return source == "smartthings" || hasDeviceId
    }

    private func supportsLightFade(_ device: DeviceItem) -> Bool {
        if device.type == "light" {
            return true
        }

        if isSmartThingsBackedDevice(device) {
            let capabilities = smartThingsCapabilities(for: device)
            if capabilities.contains("switchLevel") || capabilities.contains("colorControl") {
                return true
            }

            if device.type == "switch" {
                let categories = smartThingsCategories(for: device)
                if categories.contains("light") || looksLikeSmartThingsDimmer(device) {
                    return true
                }
            }

            if hasSmartThingsLevelState(device) {
                return true
            }
        }

        let directRadioFeatures = Set((dashboardStringArray(from: device.properties["directRadioFeatures"]) ?? []).map { $0.lowercased() })
        let matterFeatures = Set((dashboardStringArray(from: device.properties["matterFeatures"]) ?? []).map { $0.lowercased() })

        return boolValue(device.properties["supportsBrightness"])
            || directRadioFeatures.contains("brightness")
            || matterFeatures.contains("brightness")
    }

    private func supportsLightColor(_ device: DeviceItem) -> Bool {
        if isSmartThingsBackedDevice(device) {
            let capabilities = smartThingsCapabilities(for: device)
            if capabilities.contains("colorControl") {
                return true
            }

            return boolValue(device.properties["supportsColor"]) && supportsLightFade(device)
        }

        let directRadioFeatures = Set((dashboardStringArray(from: device.properties["directRadioFeatures"]) ?? []).map { $0.lowercased() })
        let matterFeatures = Set((dashboardStringArray(from: device.properties["matterFeatures"]) ?? []).map { $0.lowercased() })

        return boolValue(device.properties["supportsColor"])
            || directRadioFeatures.contains("color")
            || matterFeatures.contains("color")
    }

    private func supportsEnergyMonitoring(_ device: DeviceItem) -> Bool {
        let capabilities = smartThingsCapabilities(for: device)
        if capabilities.contains("powerMeter") || capabilities.contains("energyMeter") {
            return true
        }

        let attributeValues = JSON.object(device.properties["smartThingsAttributeValues"])
        return dashboardOptionalDouble(JSON.object(attributeValues["powerMeter"])["power"]) != nil
            || dashboardOptionalDouble(JSON.object(attributeValues["energyMeter"])["energy"]) != nil
    }

    private func stringValue(_ value: Any?) -> String {
        if let value = value as? String {
            return value
        }
        if let value {
            return String(describing: value)
        }
        return ""
    }

    private func boolValue(_ value: Any?) -> Bool {
        if let value = value as? Bool {
            return value
        }
        if let value = value as? NSNumber {
            return value.boolValue
        }
        if let value = value as? String {
            switch value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "true", "1", "yes", "on":
                return true
            default:
                return false
            }
        }
        return false
    }

    private func applyFavoriteContext(_ context: FavoriteDeviceContext) {
        favoritesProfileId = context.profileId
        favoriteDeviceIds = context.favoriteDeviceIds
    }

    private func applyVisibleSecuritySensorSelection(from response: Any?) {
        let root = JSON.object(response)
        let data = JSON.object(root["data"])
        securityVisibleSensorIDs = dashboardStringArray(from: root["sensorIds"] ?? data["sensorIds"])
    }

    private func loadVisibleSecuritySensorSelection(profileId: String?) async {
        guard !previewMode else {
            securitySensorSelectionProfileId = nil
            securityVisibleSensorIDs = nil
            return
        }

        guard let profileId, !profileId.isEmpty else {
            securitySensorSelectionProfileId = nil
            securityVisibleSensorIDs = nil
            return
        }

        securitySensorSelectionProfileId = profileId

        do {
            let response = try await session.apiClient.get("/api/profiles/\(profileId)/security-visible-sensors")
            applyVisibleSecuritySensorSelection(from: response)
        } catch {
            securityVisibleSensorIDs = nil
        }
    }

    private func persistVisibleSecuritySensors(_ sensorIds: [String]?) async {
        guard !previewMode else {
            return
        }

        guard let profileId = securitySensorSelectionProfileId, !profileId.isEmpty else {
            return
        }

        var payload: [String: Any] = [:]
        if let normalizedSensorIds = dashboardNormalizeStringArray(sensorIds) {
            payload["sensorIds"] = normalizedSensorIds
        } else {
            payload["sensorIds"] = NSNull()
        }

        do {
            _ = try await session.apiClient.put("/api/profiles/\(profileId)/security-visible-sensors", body: payload)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func loadVisibleSecurityLockSelection(profileId: String?) async {
        guard !previewMode, let profileId, !profileId.isEmpty else { return }

        do {
            let response = try await session.apiClient.get("/api/profiles/\(profileId)/security-visible-locks")
            guard profileId == effectiveDashboardProfileID else { return }
            securityVisibleLockIDs = dashboardStringArray(from: JSON.object(response)["lockIds"]).map { Set($0) }
            securityLockSelectionProfileID = profileId
        } catch {
            // Older hubs do not provide this preference.
        }
    }

    private func persistVisibleSecurityLocks() async {
        if previewMode {
            securityVisibleLockIDs = securityLockDraftIDs
            isPresentingSecurityLockPicker = false
            return
        }

        guard let profileId = securityLockSelectionProfileID,
              profileId == effectiveDashboardProfileID, !isSavingSecurityLockSelection else { return }

        isSavingSecurityLockSelection = true
        defer { isSavingSecurityLockSelection = false }
        let lockIds = securityLockDraftIDs.map { $0.sorted() as Any } ?? NSNull()

        do {
            let response = try await session.apiClient.put("/api/profiles/\(profileId)/security-visible-locks", body: ["lockIds": lockIds])
            guard profileId == effectiveDashboardProfileID else { return }
            securityVisibleLockIDs = dashboardStringArray(from: JSON.object(response)["lockIds"]).map { Set($0) }
            isPresentingSecurityLockPicker = false
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func persistSecuritySirenOutputs(_ selectedDeviceIds: [String]) async {
        guard !previewMode else {
            return
        }

        isSavingSecuritySirenSelection = true
        defer {
            isSavingSecuritySirenSelection = false
        }

        let selectedDeviceIdSet = Set(selectedDeviceIds)
        let sirenOutputsPayload = securitySirenOutputs.compactMap { siren -> [String: Any]? in
            let deviceId = securitySirenOutputSelectionKey(siren)
            guard selectedDeviceIdSet.contains(deviceId) else {
                return nil
            }

            return [
                "deviceId": deviceId,
                "name": siren.name,
                "enabled": true
            ]
        }

        do {
            _ = try await session.apiClient.put("/api/security-alarm/settings", body: [
                "sirenOutputs": sirenOutputsPayload
            ])
            await refreshSecurityStatus(force: true)
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
            await refreshSecurityStatus(force: true)
        }
    }

    private func applyFavoriteContext(
        fromToggleResponse response: Any,
        fallbackProfileId: String,
        toggledDeviceId: String,
        shouldFavorite: Bool
    ) {
        let root = JSON.object(response)
        let data = JSON.object(root["data"])
        let payloadProfile = JSON.object(data["profile"])
        let rootProfile = JSON.object(root["profile"])

        if !payloadProfile.isEmpty {
            let context = FavoritesSupport.deviceContext(fromProfileObject: payloadProfile)
            favoritesProfileId = context.profileId ?? fallbackProfileId
            favoriteDeviceIds = context.favoriteDeviceIds
            return
        }

        if !rootProfile.isEmpty {
            let context = FavoritesSupport.deviceContext(fromProfileObject: rootProfile)
            favoritesProfileId = context.profileId ?? fallbackProfileId
            favoriteDeviceIds = context.favoriteDeviceIds
            return
        }

        favoritesProfileId = fallbackProfileId
        if shouldFavorite {
            favoriteDeviceIds.insert(toggledDeviceId)
        } else {
            favoriteDeviceIds.remove(toggledDeviceId)
        }
    }

    private func toggleDeviceFavorite(_ device: DeviceItem) async {
        if previewMode {
            if favoriteDeviceIds.contains(device.id) {
                favoriteDeviceIds.remove(device.id)
            } else {
                favoriteDeviceIds.insert(device.id)
            }
            favoritesProfileId = UIPreviewData.favoriteProfileId
            return
        }

        guard let profileId = favoritesProfileId, !profileId.isEmpty else {
            errorMessage = "Create or activate a user profile to manage favorite devices."
            return
        }

        if pendingFavoriteDeviceIds.contains(device.id) {
            return
        }

        let shouldFavorite = !favoriteDeviceIds.contains(device.id)
        pendingFavoriteDeviceIds.insert(device.id)

        defer {
            pendingFavoriteDeviceIds.remove(device.id)
        }

        do {
            if shouldFavorite {
                let response = try await session.apiClient.post(
                    "/api/profiles/\(profileId)/favorites/devices",
                    body: ["deviceId": device.id]
                )
                applyFavoriteContext(
                    fromToggleResponse: response,
                    fallbackProfileId: profileId,
                    toggledDeviceId: device.id,
                    shouldFavorite: shouldFavorite
                )
            } else {
                let response = try await session.apiClient.delete(
                    "/api/profiles/\(profileId)/favorites/devices/\(device.id)"
                )
                applyFavoriteContext(
                    fromToggleResponse: response,
                    fallbackProfileId: profileId,
                    toggledDeviceId: device.id,
                    shouldFavorite: shouldFavorite
                )
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func activateScene(_ scene: SceneItem) async {
        if previewMode {
            for index in scenes.indices {
                if scenes[index].id == scene.id {
                    scenes[index].active = true
                }
            }
            return
        }

        do {
            let payload: [String: Any] = ["sceneId": scene.id]
            _ = try await session.apiClient.post("/api/scenes/activate", body: payload)
            for index in scenes.indices {
                if scenes[index].id == scene.id {
                    scenes[index].active = true
                }
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func deactivateScene(_ scene: SceneItem) async {
        if previewMode {
            for index in scenes.indices {
                if scenes[index].id == scene.id {
                    scenes[index].active = false
                }
            }
            return
        }

        do {
            let payload: [String: Any] = ["sceneId": scene.id]
            _ = try await session.apiClient.post("/api/scenes/deactivate", body: payload)
            for index in scenes.indices {
                if scenes[index].id == scene.id {
                    scenes[index].active = false
                }
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func armSecurity(stay: Bool) async {
        if securityRequirePinForArm {
            securityPinAction = stay ? .armStay : .armAway
            securityPinEntry = ""
            return
        }

        _ = await performArmSecurity(stay: stay, pin: nil)
    }

    private func performArmSecurity(stay: Bool, pin: String?) async -> Bool {
        if previewMode {
            securityStatus = stay ? "armedStay" : "armedAway"
            systemStatus = "Online"
            return true
        }

        do {
            let mode = stay ? "stay" : "away"
            var body: [String: Any] = stay
                ? ["mode": mode]
                : ["mode": mode, "exitDelaySeconds": securityExitDelaySeconds]
            if let pin, !pin.isEmpty {
                body["pin"] = pin
            }
            _ = try await session.apiClient.post(
                "/api/security-alarm/arm",
                body: body
            )
            if stay {
                playSecurityPrompt("The security system is now armed for stay. Have a good night.", audioKey: "armedStay")
                playSecurityEffect(audioKey: "securityConfirmationChime")
            } else {
                let audioKey = securityExitDelaySeconds == 30 ? "armingAway30" : nil
                playSecurityPrompt("Arming away in \(securityExitDelaySeconds) seconds. Please leave the premises now.", audioKey: audioKey)
            }
            await refreshSecurityStatus(force: true)
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    private func playSecurityPrompt(_ message: String, audioKey: String? = nil) {
        if let audioKey,
           let path = securityAudioPrompts[audioKey],
           let url = session.apiClient.mediaURL(path) {
            let player = AVPlayer(url: url)
            securityAudioPlayer = player
            player.play()
            return
        }

        let utterance = AVSpeechUtterance(string: message)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        securitySpeechSynthesizer.speak(utterance)
    }

    private func playSecurityEffect(audioKey: String) {
        guard let path = securityAudioPrompts[audioKey],
              let url = session.apiClient.mediaURL(path) else {
            return
        }

        let player = AVPlayer(url: url)
        securityEffectPlayer = player
        player.play()
    }

    private func playSecurityStatusEffects(alarmState: String, secondsUntilArmed: Int) {
        let normalizedState = alarmState
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: " ", with: "")
            .replacingOccurrences(of: "_", with: "")
            .replacingOccurrences(of: "-", with: "")

        if normalizedState != "arming" {
            lastSecurityCountdownEffectSecond = nil
            playedSecurityFinalBeeps = false
        } else if secondsUntilArmed > 0 && secondsUntilArmed <= 10 && lastSecurityCountdownEffectSecond != secondsUntilArmed {
            lastSecurityCountdownEffectSecond = secondsUntilArmed
            if secondsUntilArmed <= 3 && !playedSecurityFinalBeeps {
                playedSecurityFinalBeeps = true
                playSecurityEffect(audioKey: "armingFinalBeeps")
            } else {
                playSecurityEffect(audioKey: "armingCountdownBeep")
            }
        }

        if lastSecurityAlarmEffectState != normalizedState {
            lastSecurityAlarmEffectState = normalizedState
            if normalizedState == "triggered" {
                playSecurityEffect(audioKey: "securityAlertPulse")
            }
        }
    }

    private func disarmSecurity() async {
        if securityRequirePinForDisarm {
            securityPinAction = .disarm
            securityPinEntry = ""
            return
        }

        _ = await performDisarmSecurity(pin: nil)
    }

    private func performDisarmSecurity(pin: String?) async -> Bool {
        if previewMode {
            securityStatus = "disarmed"
            systemStatus = "Online"
            return true
        }

        do {
            var body: [String: Any] = [:]
            if let pin, !pin.isEmpty {
                body["pin"] = pin
            }
            _ = try await session.apiClient.post("/api/security-alarm/disarm", body: body)
            playSecurityPrompt("The security system is now disarmed. Have a great day.", audioKey: "disarmed")
            playSecurityEffect(audioKey: "securityConfirmationChime")
            await refreshSecurityStatus(force: true)
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    private func dismissSecurityAlarm() async {
        if securityRequirePinForDisarm {
            securityPinAction = .dismiss
            securityPinEntry = ""
            return
        }

        _ = await performDismissSecurityAlarm(pin: nil)
    }

    private func performDismissSecurityAlarm(pin: String?) async -> Bool {
        if previewMode {
            securityStatus = "disarmed"
            systemStatus = "Online"
            return true
        }

        do {
            var body: [String: Any] = ["reason": "false_alarm"]
            if let pin, !pin.isEmpty {
                body["pin"] = pin
            }
            _ = try await session.apiClient.post(
                "/api/security-alarm/dismiss",
                body: body
            )
            playSecurityPrompt("Alarm dismissed as a false alarm. The siren has been silenced.", audioKey: "alarmDismissedFalseAlarm")
            playSecurityEffect(audioKey: "securityConfirmationChime")
            await refreshSecurityStatus(force: true)
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    private func submitSecurityPinAction() async {
        guard let action = securityPinAction else {
            return
        }

        let pin = securityPinEntry.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !pin.isEmpty else {
            errorMessage = "Enter a security PIN to continue."
            return
        }

        isSubmittingSecurityPin = true
        defer { isSubmittingSecurityPin = false }

        let succeeded: Bool
        switch action {
        case .armStay:
            succeeded = await performArmSecurity(stay: true, pin: pin)
        case .armAway:
            succeeded = await performArmSecurity(stay: false, pin: pin)
        case .disarm:
            succeeded = await performDisarmSecurity(pin: pin)
        case .dismiss:
            succeeded = await performDismissSecurityAlarm(pin: pin)
        }

        if succeeded {
            securityPinAction = nil
            securityPinEntry = ""
        }
    }

    private func syncSecurity() async {
        if previewMode {
            systemStatus = "Online"
            return
        }

        do {
            _ = try await session.apiClient.post("/api/security-alarm/sync", body: [:])
            await refreshSecurityStatus(force: true)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func sendVoiceCommand() async {
        let trimmed = commandText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        if previewMode {
            commandResponse = "Preview mode executed: \(trimmed). Residence mesh accepted the request and staged the cinematic control path."
            commandText = ""
            return
        }

        isSendingCommand = true
        defer { isSendingCommand = false }

        do {
            let payload: [String: Any] = [
                "commandText": trimmed,
                "wakeWord": "ios-app"
            ]
            let response = try await session.apiClient.post("/api/voice/commands/interpret", body: payload)
            let object = JSON.object(response)
            commandResponse = JSON.string(
                object,
                "responseText",
                fallback: JSON.string(object, "message", fallback: "Command processed.")
            )
            commandText = ""
        } catch {
            commandResponse = "Error: \(error.localizedDescription)"
        }
    }

    private func selectionHaptic() {
        #if os(iOS)
        let generator = UIImpactFeedbackGenerator(style: .light)
        generator.impactOccurred()
        #endif
    }
}

private extension DashboardView {
    var ambientReadings: AmbientReadings {
        guard UIDevice.current.userInterfaceIdiom == .pad, ambientScene != .off else { return .init() }
        let weather = visibleWeatherWidgets.compactMap { weatherByWidgetID[$0.id] }.first ?? ambientWeather
        var readings = AmbientReadings()
        readings.security = ambientSecurity
        readings.inside = weather?.indoorAir?.temperatureF
        readings.outside = weather?.displayTemperatureF
        readings.condition = weather?.condition ?? ""
        readings.day = weather?.code == nil && !previewMode ? nil : weather?.isDay
        readings.weatherCode = weather?.code
        readings.rainRate = weather?.liveRainRateInPerHr ?? 0
        if readings.rainRate == 0, let inches = weather?.tempest?.rainLastMinuteIn, inches > 0 { readings.rainRate = inches * 60 }
        readings.wind = weather?.displayWindMph ?? 0
        readings.bearing = weather?.tempest?.windDirectionDeg ?? 270
        readings.sunrise = JSON.date(from: weather?.sunrise)
        readings.sunset = JSON.date(from: weather?.sunset)
        let candidates = devices.compactMap { item -> [String: Any]? in
            guard item.isOnline, let station = item.properties["tempest"] as? [String: Any],
                  let timestamp = JSON.date(from: station["lastObservationAt"]),
                  abs(timestamp.timeIntervalSinceNow) < 600 else { return nil }
            if let id = weather?.tempest?.stationID, dashboardOptionalInt(station["stationId"]) != id { return nil }
            return station
        }
        if candidates.count == 1, let station = candidates.first {
            let display = JSON.object(station["display"])
            let raw = JSON.object(station["metrics"])
            readings.stationType = dashboardOptionalInt(raw["precip_type"])
            readings.outside = dashboardOptionalDouble(display["temperatureF"]) ?? readings.outside
            // Rapid wind events can clear the computed rate. Preserve very light
            // rain that would otherwise round to zero in the display fields.
            if let millimeters = dashboardOptionalDouble(raw["rain_mm_last_minute"]) {
                readings.rainRate = max(0, millimeters) * 60 / 25.4
            } else if let rate = dashboardOptionalDouble(display["rainRateInPerHr"]) {
                readings.rainRate = rate
            }
            readings.wind = dashboardOptionalDouble(display["windRapidMph"]) ?? dashboardOptionalDouble(display["windAvgMph"]) ?? readings.wind
            readings.bearing = dashboardOptionalDouble(display["windDirectionDeg"]) ?? readings.bearing
            readings.strike = (dashboardOptionalInt(raw["lightning_count"]) ?? 0) > 0
        }
        if readings.stationType == 2 { readings.condition = "Hail" }
        else if readings.stationType == 3 { readings.condition = "Rain and Hail" }
        else if (readings.rainRate > 0 || readings.stationType == 1) && !readings.condition.lowercased().contains("snow") && !readings.condition.lowercased().contains("storm") {
            readings.condition = "Rain"
        }
        #if DEBUG
        if previewMode, let demo = UserDefaults.standard.string(forKey: "ambient.weatherDemo") {
            readings.condition = demo
            readings.rainRate = 0
            readings.day = !demo.contains("Night")
            readings.sunrise = nil
            readings.sunset = nil
        }
        #endif
        for device in devices where device.isOnline {
            if device.isOnlineLight {
                readings.lights = (readings.lights ?? 0) + (device.status ? 1 : 0)
                if device.status { readings.lit.insert(device.room) }
            }
            if device.effectiveMotionActive == true { readings.motion.insert(device.room) }
            if device.type == "thermostat", readings.inside == nil { readings.inside = device.temperature }
        }
        for sensor in securitySensors where sensor.isOnline && sensor.isAvailable && sensor.sensorType == "motion" && sensor.isActive {
            readings.motion.insert(sensor.room ?? sensor.name)
        }
        readings.rooms = Array((readings.motion.sorted() + readings.lit.subtracting(readings.motion).sorted()).prefix(6))
        return readings
    }
}

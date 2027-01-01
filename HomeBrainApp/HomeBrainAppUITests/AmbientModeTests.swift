import XCTest

@MainActor
final class AmbientModeTests: XCTestCase {
    func testLandscapeWeatherAndHome() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("iPad only") }
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let app = XCUIApplication()
        for sample in ["Digital Home", "Summer", "Snow", "Hail", "Rain", "Night", "Fog", "Thunderstorm", "Sunset", "Overcast"] {
            app.launchArguments = ["-ui-preview", "-ui-preview-section", "dashboard", "-ui-preview-dashboard-focus", "weather",
                                   "-ui-preview-weather-source", "tempest", "-ambient.timeout", "2",
                                   "-ambient.scene", sample == "Digital Home" ? sample : "Living Weather",
                                   "-ambient.weatherDemo", sample == "Digital Home" ? "Partly Cloudy" : sample]
            app.launch()
            XCTAssertTrue(app.otherElements["ambient-display"].firstMatch.waitForExistence(timeout: 12))
            if sample != "Digital Home" { XCTAssertTrue(app.staticTexts[sample].firstMatch.exists) }
            sleep(1)
            let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            image.name = sample
            image.lifetime = .keepAlways
            add(image)
        }
    }

    func testAmbientScenes() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ui-preview", "-ambient.motion", "Real-time sunlight", "-ambient.scene", "Living Earth", "-ui-preview-section", "dashboard", "-ui-preview-dashboard-focus", "weather", "-ui-preview-weather-source", "tempest", "-ambient.timeout", "5"]
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        app.launch()
        let button = app.buttons["Ambient scenes"].firstMatch
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("iPad only") }
        XCTAssertTrue(button.waitForExistence(timeout: 20))
        let overlay = app.otherElements["ambient-display"].firstMatch
        XCTAssertTrue(overlay.waitForExistence(timeout: 10))
        func capture(_ name: String) {
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
        sleep(1)
        capture("Sunlight")
        sleep(3)
        capture("SunlightLater")
        overlay.tap()
        XCTAssertTrue(button.waitForExistence(timeout: 3))
        app.launchArguments.removeSubrange(1...4)
        app.launchArguments[app.launchArguments.count - 1] = "60"
        app.launchArguments += ["-ambient.motion", "Rotating", "-ambient.speed", "3"]
        app.launch()
        XCTAssertTrue(button.waitForExistence(timeout: 20))
        for scene in ["Living Earth", "Neural Core", "Solar System", "Liquid Glass", "Digital Home", "Living Weather"] {
            button.tap()
            let item = app.buttons[scene].firstMatch
            XCTAssertTrue(item.waitForExistence(timeout: 3))
            item.tap()
            button.tap()
            app.buttons["Preview now"].firstMatch.tap()
            XCTAssertTrue(overlay.waitForExistence(timeout: 3))
            sleep(1)
            capture(scene)
            if scene == "Living Earth" {
                XCUIDevice.shared.orientation = .portrait
                sleep(1)
                capture("Portrait")
                XCUIDevice.shared.orientation = .landscapeRight
            }
            overlay.tap()
            XCTAssertTrue(button.waitForExistence(timeout: 3))
        }
    }
}

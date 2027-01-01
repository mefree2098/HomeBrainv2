import SceneKit
import JavaScriptCore

// Keep the large SGP4 record set off the UI thread and reuse it between visits.
actor StarlinkCatalog {
    static let shared = StarlinkCatalog()
    private let cache = URL.cachesDirectory.appending(path: "HomeBrain-Starlink.csv")
    private let source = URL(string: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=csv")!
    private var engine: JSContext?
    private var loading = false
    private let defaults = UserDefaults.standard
    private let interval: TimeInterval = 7200
    static let bundledAt: Double = 1798776660

    private func load(_ csv: String) -> Bool {
        guard let count = engine?.objectForKeyedSubscript("loadCatalog")?.call(withArguments: [csv])?.toInt32(),
              count > 0 else { return false }
        defaults.set(Int(count), forKey: "ambient.catalogCount")
        return true
    }

    private func prepare() {
        guard engine == nil, let context = JSContext() else { return }
        for file in ["SatelliteJS", "Propagation"] {
            guard let url = Bundle.main.url(forResource: file, withExtension: "txt"),
                  let code = try? String(contentsOf: url, encoding: .utf8) else { return }
            context.evaluateScript(code)
        }
        engine = context
        if let cached = try? String(contentsOf: cache, encoding: .utf8), load(cached) { return }
        if let url = Bundle.main.url(forResource: "Starlink", withExtension: "csv"),
           let csv = try? String(contentsOf: url, encoding: .utf8), load(csv) {
            defaults.set(Self.bundledAt, forKey: "ambient.catalogTime")
        }
    }

    private func downloadIfDue() async {
        let now = Date.now.timeIntervalSince1970
        let previous = max(defaults.double(forKey: "ambient.catalogTime"), defaults.double(forKey: "ambient.catalogAttempt"))
        guard !loading, now - previous >= interval, !defaults.bool(forKey: "ambient.catalogBlocked") else { return }
        loading = true
        defer { loading = false }
        defaults.set(now, forKey: "ambient.catalogAttempt")
        do {
            let request = URLRequest(url: source, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 35)
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else { return }
            guard http.statusCode == 200 else {
                defaults.set("CelesTrak HTTP \(http.statusCode) · Using saved orbits", forKey: "ambient.catalogMessage")
                if [301,403,404,500].contains(http.statusCode) { defaults.set(true, forKey: "ambient.catalogBlocked") }
                return
            }
            guard data.count < 16_000_000, let csv = String(data: data, encoding: .utf8), load(csv) else {
                defaults.set("Incomplete update · Using saved orbits", forKey: "ambient.catalogMessage")
                return
            }
            try data.write(to: cache, options: .atomic)
            defaults.set(now, forKey: "ambient.catalogTime")
            defaults.removeObject(forKey: "ambient.catalogMessage")
        } catch {
            defaults.set("Offline · Using saved orbits", forKey: "ambient.catalogMessage")
            if !(error is CancellationError) {
                defaults.set(now - interval + 900, forKey: "ambient.catalogAttempt")
            }
        }
    }

    func positions() -> [Float] {
        prepare()
        if !loading { Task { await downloadIfDue() } }
        guard let context = engine,
              let value = context.objectForKeyedSubscript("positions")?.call(withArguments: [Date.now.timeIntervalSince1970]),
              value.isObject else { return [] }
        let length = JSObjectGetTypedArrayLength(context.jsGlobalContextRef, value.jsValueRef, nil)
        guard length > 0, length % 3 == 0,
              let buffer = JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, value.jsValueRef, nil) else { return [] }
        return withExtendedLifetime(value) {
            Array(UnsafeBufferPointer(start: buffer.assumingMemoryBound(to: Float.self), count: length))
        }
    }
}

final class AmbientOrbits {
    let node = SCNNode()
    private var indices: SCNGeometryElement?
    private let material = SCNMaterial()

    init() {
        material.lightingModel = .constant
        material.diffuse.contents = UIColor(red: 0.5, green: 0.94, blue: 1, alpha: 0.84)
        node.renderingOrder = 10
    }

    func refresh() async {
        let points = await StarlinkCatalog.shared.positions()
        guard !Task.isCancelled, !points.isEmpty else { return }
        let count = points.count / 3
        if indices?.primitiveCount != count {
            let element = SCNGeometryElement(indices: (0..<count).map(UInt32.init), primitiveType: .point)
            element.pointSize = 0.008
            element.minimumPointScreenSpaceRadius = 1.4
            element.maximumPointScreenSpaceRadius = 2.1
            indices = element
        }
        let vertices = SCNGeometrySource(data: points.withUnsafeBytes { Data($0) }, semantic: .vertex,
                                         vectorCount: count, usesFloatComponents: true, componentsPerVector: 3,
                                         bytesPerComponent: 4, dataOffset: 0, dataStride: 12)
        let geometry = SCNGeometry(sources: [vertices], elements: [indices!])
        geometry.materials = [material]
        node.geometry = geometry
    }
}

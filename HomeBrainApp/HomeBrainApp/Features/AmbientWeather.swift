import SceneKit
import UIKit

// The six lighting studies share a fixed lake composition. Station readings
// drive the water, airborne precipitation and atmospheric effects separately.
struct AmbientWeather: Equatable {
    var sky: String
    var snow, hail, rain, night, fog, thunder: Bool
    var clouds, strength, drift, season: Float

    init(_ readings: AmbientReadings, at date: Date = .now) {
        let label = readings.condition.lowercased()
        let month = Calendar.current.component(.month, from: date)
        let hour = Calendar.current.component(.hour, from: date)
        let code = readings.weatherCode ?? -1
        let type = readings.stationType
        let storm = readings.strike || label.contains("storm") || [95,96,99].contains(code)
        thunder = storm
        hail = type == 2 || type == 3 || [96,99].contains(code) || label.contains("hail")
        snow = label.contains("snow") || label.contains("sleet") || [71,73,75,77,85,86].contains(code)
        rain = type == 3 || (!snow && type != 2 && (type == 1 || readings.rainRate > 0 ||
            ["rain","shower","drizzle","thunderstorm"].contains(where: label.contains) || [95,96,99].contains(code)))
        fog = label.contains("fog") || label.contains("mist") || label.contains("haze")
        clouds = storm ? 1 : (rain || snow || hail || fog || label.contains("overcast")) ? 0.86 :
            label.contains("partly") ? 0.34 : label.contains("cloud") ? 0.61 : 0
        let light = label.contains("light") || label.contains("drizzle")
        let heavy = storm || label.contains("heavy") || label.contains("violent")
        strength = readings.rainRate > 0 ? Float(min(2.8,0.38+readings.rainRate*3.5)) : heavy ? 2 : light ? 0.45 : 1
        drift = Float(max(-0.75,min(0.75, -sin(readings.bearing * .pi / 180) * readings.wind / 36)))
        season = snow ? 3 : [12,1,2].contains(month) ? 2 : [9,10,11].contains(month) ? 1 : 0
        let rise = readings.sunrise.flatMap { Calendar.current.isDate($0,inSameDayAs: date) ? $0 : nil }
        let set = readings.sunset.flatMap { Calendar.current.isDate($0,inSameDayAs: date) ? $0 : nil }
        if let rise, let set { night = date < rise || date > set }
        else { night = !readings.daylight }
        let morning = rise.map { abs($0.timeIntervalSince(date)) < 2700 } ?? (5...7).contains(hour)
        let evening = set.map { abs($0.timeIntervalSince(date)) < 2700 } ?? (17...19).contains(hour)
        if snow { sky = "snow" }
        else if rain || hail || storm { sky = "storm" }
        else if fog || clouds > 0.55 { sky = "cloud" }
        else if morning || evening { sky = "gold" }
        else if night { sky = "night" }
        else { sky = "base" }
        #if DEBUG
        if label.contains("summer") { season = 0; sky = "base" }
        if label == "sunset" { sky = "gold" }
        #endif
    }
}

@MainActor final class WeatherLandscape {
    private let material = SCNMaterial()
    private let water = SCNMaterial()
    private var state: AmbientWeather?
    private var emitters = [SCNNode]()
    private weak var parent: SCNNode?
    private weak var camera: SCNNode?

    init(root: SCNNode, camera: SCNNode) {
        parent = root
        self.camera = camera
        // The background fills 1.5:1 at a vertical field of view of 53.13°.
        // Perspective particles and water share that camera and depth range.
        let plane = SCNPlane(width: 90,height: 60)
        let backdrop = SCNNode(geometry: plane)
        backdrop.position.z = -40
        plane.materials = [material]
        material.lightingModel = .constant
        root.addChildNode(backdrop)
        fit(aspect: 4.0/3.0)
        material.shaderModifiers = [.surface: """
        #pragma arguments
        float4 climate;
        #pragma body
        float2 uv = _surface.diffuseTexcoord;
        float3 c = _surface.diffuse.rgb;
        float t = scn_frame.time;
        float mist = exp(-9.*abs(uv.y-0.45))*(0.76+0.11*sin(uv.x*13.+t*0.16)+0.06*sin(uv.x*37.-t*.2));
        float foliage = smoothstep(0.025,0.16,c.g-c.r);
        c = mix(c,c*float3(2.4,0.78,0.46),climate.z*foliage);
        c = mix(c,float3(0.63,0.69,0.72),climate.w*(0.2+mist));
        c *= mix(float3(1.),float3(0.096,0.16,0.31),climate.y);
        float flash = pow(saturate(cos(t*0.41)),138.)*climate.x;
        _surface.diffuse.rgb = c + flash*float3(0.17,0.21,0.29)*smoothstep(0.92,1.6,1.68-uv.y);
        """]
        root.addChildNode(lakeMesh())
    }

    func fit(aspect: CGFloat) {
        camera?.camera?.fieldOfView = 2 * atan(min(0.5,0.75/max(0.1,aspect))) * 180 / .pi
        // Keep the right-hand aspens in the frame on narrow displays.
        camera?.position.x = Float(max(0,1.5-aspect)*23)
    }

    // A horizontal mesh in perspective. Each row follows the shoreline
    // projection. The wave field changes height in world space.
    private func lakeMesh() -> SCNNode {
        var points = [SCNVector3](), uv = [CGPoint](), indices = [UInt16]()
        let columns = 180
        for row in 0...86 {
            let v = Float(row)/86
            let distance = 2.4/(0.045+0.18*v)
            for column in 0...columns {
                let u = Float(column)/Float(columns)
                let x = (u-0.5)*0.98*distance
                points.append(SCNVector3(x,-2.4,20-distance))
                uv.append(CGPoint(x: CGFloat(u),y: CGFloat(v)))
                if row > 0 && column > 0 {
                    let k = UInt16(points.count-1), stride = UInt16(columns+1)
                    indices += [k-stride-1,k-stride,k,k-stride-1,k,k-1]
                }
            }
        }
        let mesh = SCNGeometry(sources: [.init(vertices: points),.init(textureCoordinates: uv)],
                               elements: [.init(indices: indices,primitiveType: .triangles)])
        water.isDoubleSided = true
        water.lightingModel = .constant
        water.blendMode = .add
        water.writesToDepthBuffer = false
        water.shaderModifiers = [.geometry: """
        #pragma arguments
        float4 breeze;
        #pragma body
        float3 p = _geometry.position.xyz;
        float t = scn_frame.time;
        _geometry.position.y += (0.008+0.022*breeze.x)*(sin(p.z*4.+p.x*0.74+t)+0.38*sin(p.x*3.-p.z*7.+1.6*t));
        """,.surface: """
        #pragma arguments
        float4 breeze;
        #pragma body
        float2 uv = _surface.diffuseTexcoord;
        float t = scn_frame.time;
        float edge = smoothstep(0.,0.105,min(uv.x,1.-uv.x))*smoothstep(0.,0.16,min(uv.y,1.-uv.y));
        float phase = 310.*uv.y+3.*sin(36.*uv.x+1.8*t)+sin(79.*uv.x-1.1*t)+t*2.;
        float ripples = pow(saturate(cos(phase)*sin(uv.x*166.+t*1.3+uv.y*57.)),9.);
        float shimmer = pow(saturate(sin(uv.x*39.-t+uv.y*130.)*cos(uv.y*448.+t)),28.);
        _surface.diffuse.rgb = breeze.yzw*edge*(ripples*(0.09+0.2*breeze.x)+shimmer*0.32);
        """]
        mesh.materials = [water]
        return SCNNode(geometry: mesh)
    }

    func update(_ weather: AmbientWeather) {
        guard weather != state else { return }
        if state?.sky != weather.sky {
            material.diffuse.contents = UIImage(named: "Lake-"+weather.sky+".png")
        }
        let darken = weather.night && weather.sky != "night"
        let climate = SCNVector4(weather.thunder ? 1 : 0,darken ? 1 : 0,weather.season == 1 ? 1 : 0,weather.fog ? 1 : 0)
        material.setValue(NSValue(scnVector4: climate), forKey: "climate")
        let intensity: Float = weather.night ? 0.085 : weather.clouds > 0.55 ? 0.24 : 0.58
        let breeze = SCNVector4(abs(weather.drift),intensity,weather.sky == "gold" ? intensity*0.58 : intensity,weather.sky == "gold" ? intensity*0.19 : intensity)
        water.setValue(NSValue(scnVector4: breeze), forKey: "breeze")
        if state?.snow != weather.snow || state?.rain != weather.rain || state?.hail != weather.hail {
            emitters.forEach { $0.removeFromParentNode() }
            emitters.removeAll()
            if weather.rain { emit("rain", speed: 15, size: 0.018) }
            if weather.snow { emit("snow", speed: 1.9, size: 0.044) }
            if weather.hail { emit("hail", speed: 11, size: 0.051) }
        }
        for node in emitters {
            guard let system = node.particleSystems?.first else { continue }
            system.birthRate = CGFloat(weather.strength) * (node.name == "rain" ? 1600 : node.name == "hail" ? 550 : 270)
            system.emittingDirection = SCNVector3(weather.drift,-1,0)
        }
        state = weather
    }

    private func emit(_ kind: String, speed: CGFloat, size: CGFloat) {
        let system = SCNParticleSystem()
        system.emitterShape = SCNBox(width: 56,height: 0.05,length: 20,chamferRadius: 0)
        system.particleLifeSpan = 26/speed
        system.particleSize = size
        system.particleSizeVariation = size*0.35
        system.particleColor = UIColor.white.withAlphaComponent(kind == "rain" ? 0.36 : 0.87)
        let sprite = UIGraphicsImageRenderer(size: CGSize(width: 32,height: 32)).image { ctx in
            let cg = ctx.cgContext
            let colors = [UIColor.white.cgColor, UIColor.white.withAlphaComponent(kind == "hail" ? 0.92 : 0.46).cgColor, UIColor.white.withAlphaComponent(0).cgColor]
            if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(),colors: colors as CFArray,locations: [0,0.55,1]) {
                cg.drawRadialGradient(gradient,startCenter: CGPoint(x: 15,y: 15),startRadius: 0,
                                      endCenter: CGPoint(x: 16,y: 16),endRadius: 16,options: [])
            }
        }
        system.particleImage = sprite
        system.particleVelocity = speed
        system.particleVelocityVariation = speed*0.12
        system.birthDirection = .constant
        system.spreadingAngle = kind == "snow" ? 15 : 2
        system.stretchFactor = kind == "rain" ? 0.021 : 0
        system.warmupDuration = 15/speed
        let node = SCNNode()
        node.name = kind
        node.position = SCNVector3(-3,11,8)
        node.addParticleSystem(system)
        parent?.addChildNode(node)
        emitters.append(node)
    }
}

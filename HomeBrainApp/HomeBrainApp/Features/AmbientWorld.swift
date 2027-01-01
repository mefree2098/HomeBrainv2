import SwiftUI
import SceneKit

struct AmbientWorld: UIViewRepresentable {
    let scene: AmbientScene
    let data: AmbientReadings
    let wide: Bool
    @AppStorage("ambient.motion") var motion = EarthMotion.rotating
    @AppStorage("ambient.speed") var speed = 1.0
    @AppStorage("ambient.starlink") var starlink = true
    func makeUIView(context: Context) -> SCNView {
        let view = SCNView()
        view.backgroundColor = .black
        view.preferredFramesPerSecond = 30
        view.isPlaying = true
        view.isUserInteractionEnabled = false
        return view
    }
    func makeCoordinator() -> Studio { Studio() }

    func updateUIView(_ view: SCNView, context: Context) {
        let studio = context.coordinator
        if studio.current != scene {
            studio.install(scene, in: view, readings: data)
        }
        studio.update(data)
        studio.configureEarth(motion, speed: speed, starlink: starlink)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: SCNView, context: Context) -> CGSize? {
        guard let w = proposal.width, let h = proposal.height, w > 0, h > 0 else { return nil }
        let studio = context.coordinator
        studio.camera.camera?.orthographicScale = 4 * max(1, h / w)
        studio.stage.position = wide ? SCNVector3(1.85 * w / h, 0, 0) : SCNVector3(0, 1.65 * h / w, 0)
        if scene == .home {
            studio.stage.position = wide ? V(2.45*w/h,0,0) : V()
            studio.camera.eulerAngles.x = wide ? -0.025 : -0.115
        }
        if scene == .weather { studio.stage.position = V(); studio.fitWeather(w / h) }
        return CGSize(width: w, height: h)
    }

    static func dismantleUIView(_ view: SCNView, coordinator: Studio) {
        coordinator.stopEarth()
        view.isPlaying = false
        view.scene = nil
    }
}

private typealias V = SCNVector3

@MainActor final class Studio {
    let camera = SCNNode()
    let stage = SCNNode()
    private(set) var current: AmbientScene?
    private var last = AmbientReadings()
    private var globe: SCNMaterial?
    private var planetNode: SCNNode?
    private var orbits: AmbientOrbits?
    private var animation: Task<Void, Never>?

    private var earthKey = ""

    func stopEarth() {
        animation?.cancel()
        orbits?.node.removeFromParentNode()
        orbits = nil
        earthKey = ""
    }

    func configureEarth(_ motion: EarthMotion, speed: Double, starlink: Bool) {
        guard current == .earth, let planetNode else { return }
        let key = "\(motion)-\(speed)-\(starlink)"
        guard key != earthKey else { return }
        stopEarth()
        earthKey = key
        planetNode.removeAllActions()
        planetNode.eulerAngles.y = motion == .sunlight ? 1.74533 : 0
        if motion == .rotating { spin(planetNode, 190 / max(0.25, speed)) }
        if starlink {
            let satellites = AmbientOrbits()
            orbits = satellites
            planetNode.addChildNode(satellites.node)
        }
        animation = Task { [weak self] in
            while !Task.isCancelled, self != nil {
                self?.sunlight()
                await self?.orbits?.refresh()
                try? await Task.sleep(for: .seconds(starlink ? 1 : 20))
            }
        }
    }
    private weak var activeScene: SCNScene?
    private var pulse: SCNNode?
    private var dynamic = SCNNode()
    private let blue = UIColor(red: 0.15, green: 0.67, blue: 1, alpha: 1)
    private let gold = UIColor(red: 1, green: 0.63, blue: 0.22, alpha: 1)

    init() {
        camera.camera = SCNCamera()
        camera.camera?.usesOrthographicProjection = true
        camera.camera?.orthographicScale = 4
        camera.position.z = 20
    }

    func install(_ mode: AmbientScene, in view: SCNView, readings: AmbientReadings) {
        stopEarth()
        current = mode
        let scene = SCNScene()
        activeScene = scene
        scene.rootNode.addChildNode(camera)
        scene.rootNode.addChildNode(stage)
        stage.childNodes.forEach { $0.removeFromParentNode() }
        last = readings
        scene.background.contents = texture("stars_milky_way")
        scene.background.intensity = 0.52
        camera.camera?.wantsHDR = [.solar, .neural, .glass].contains(mode)
        camera.camera?.wantsExposureAdaptation = false
        camera.removeAllActions()
        camera.position.x = 0
        camera.eulerAngles = V()
        camera.camera?.bloomThreshold = 0.86
        camera.camera?.bloomIntensity = mode == .neural ? 1.2 : 0.47
        camera.camera?.bloomBlurRadius = 18
        camera.camera?.vignettingIntensity = mode == .earth ? 0 : 0.38
        stage.removeAllActions()
        stage.eulerAngles = V()
        dynamic = SCNNode()
        stage.addChildNode(dynamic)
        if mode == .weather || mode == .home {
            camera.camera?.usesOrthographicProjection = false
            camera.camera?.fieldOfView = 35
            camera.camera?.projectionDirection = .vertical
        } else {
            camera.camera?.usesOrthographicProjection = true
        }
        let key = SCNLight()
        key.type = .directional
        key.intensity = 1200
        let lamp = SCNNode()
        lamp.light = key
        lamp.eulerAngles = V(-0.65, -0.78, 0)
        scene.rootNode.addChildNode(lamp)
        let fill = SCNNode()
        fill.light = SCNLight()
        fill.light?.type = .ambient
        fill.light?.intensity = 230
        fill.light?.color = UIColor(red: 0.62, green: 0.77, blue: 1, alpha: 1)
        scene.rootNode.addChildNode(fill)
        switch mode {
        case .earth: earth()
        case .solar: solar()
        case .glass:
            scene.background.contents = UIColor(red: 0.018, green: 0.01, blue: 0.06, alpha: 1)
            glass()
        case .neural: neural()
        case .home: home(readings, scene)
        case .weather:
            landscape = WeatherLandscape(root: dynamic, camera: camera)
            landscape?.update(AmbientWeather(readings))
        case .off: break
        }
        view.scene = scene
        view.pointOfView = camera
    }

    func update(_ data: AmbientReadings) {
        if current == .earth { sunlight() }
        if current == .weather { landscape?.update(AmbientWeather(data)) }
        guard data != last else { return }
        if current == .neural && (last.lights != data.lights || last.motion != data.motion) {
            pulse?.runAction(.sequence([.scale(to: 1.12, duration: 0.25), .scale(to: 1, duration: 1)]))
        }
        if current == .home && (last.lit != data.lit || last.motion != data.motion), let scene = activeScene { home(data, scene) }
        last = data
    }

    private func texture(_ name: String) -> UIImage? { UIImage(named: "2k_\(name).jpg") }

    @discardableResult private func add(_ geometry: SCNGeometry, _ color: UIColor, to parent: SCNNode,
                                       at position: V = V(), glow: CGFloat = 0) -> SCNNode {
        let node = SCNNode(geometry: geometry)
        let m = SCNMaterial()
        m.diffuse.contents = color
        m.emission.contents = color
        m.emission.intensity = glow
        geometry.materials = [m]
        node.position = position
        parent.addChildNode(node)
        return node
    }

    private func spin(_ node: SCNNode, _ duration: Double, axis: V = V(0, 1, 0)) {
        node.runAction(.repeatForever(.rotate(by: .pi * 2, around: axis, duration: duration)))
    }

    private func earth() {
        let axis = SCNNode()
        axis.eulerAngles.z = -0.31
        stage.addChildNode(axis)
        let sphere = SCNSphere(radius: 2.7)
        sphere.segmentCount = 144
        let planet = add(sphere, .white, to: axis)
        planetNode = planet
        let m = sphere.firstMaterial!
        globe = m
        m.lightingModel = .constant
        m.diffuse.contents = texture("earth_daymap")
        m.emission.contents = texture("earth_nightmap")
        m.shaderModifiers = [.surface: """
        #pragma arguments
        float3 sunVector;
        #pragma body
        float2 uv = _surface.diffuseTexcoord;
        float lon = (uv.x - 0.5) * 6.2831853;
        float lat = (0.5 - uv.y) * 3.14159265;
        float3 local = float3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon));
        float light = dot(sunVector,local);
        float day = smoothstep(-0.13,0.18,light);
        float edge = pow(1.0-saturate(dot(_surface.normal,_surface.view)),3.2);
        _surface.diffuse.rgb *= 0.019 + day * (0.35 + 0.95 * max(light,0.0));
        _surface.emission.rgb = pow(_surface.emission.rgb,float3(0.72)) * (1.0-day)*2.4;
        _surface.emission.rgb += float3(0.055,0.43,1.0)*edge*(0.42+day);
        """]
        sunlight()

        let layer = SCNSphere(radius: 2.719)
        layer.segmentCount = sphere.segmentCount
        let clouds = add(layer, .white, to: planet)
        let mist = clouds.geometry!.firstMaterial!
        mist.diffuse.contents = texture("earth_clouds")
        mist.blendMode = .add
        mist.diffuse.intensity = 0.25
        mist.lightingModel = .constant
        mist.isDoubleSided = false
        mist.writesToDepthBuffer = false
        spin(clouds, 7200)
    }

    private func sunlight() {
        // Apparent solar right ascension and declination relative to Greenwich.
        let days = (Date.now.timeIntervalSince1970 - 946728000) / 86400
        let rad = Double.pi / 180
        let anomaly = (357.529 + 0.98560028 * days) * rad
        let longitude = (280.459 + 0.98564736 * days + 1.915*sin(anomaly) + 0.020*sin(2*anomaly)) * rad
        let obliquity = (23.439 - 0.00000036 * days) * rad
        let sidereal = (280.46061837 + 360.98564736629 * days) * rad
        let x = cos(longitude)
        let y = cos(obliquity)*sin(longitude)
        let sun = V(x*cos(sidereal)+y*sin(sidereal), sin(obliquity)*sin(longitude), y*cos(sidereal)-x*sin(sidereal))
        globe?.setValue(NSValue(scnVector3: sun), forKey: "sunVector")
    }

    private func solar() {
        // A tilted miniature orrery, with illumination from the central star.
        activeScene?.rootNode.childNodes.filter { $0.light?.type == .directional }.forEach { $0.removeFromParentNode() }
        let system = SCNNode()
        stage.addChildNode(system)
        system.eulerAngles = V(0.59, 0, -0.34)
        system.scale = V(0.86,0.86,0.86)
        let sun = add(SCNSphere(radius: 0.68), .white, to: system)
        let surface = sun.geometry!.firstMaterial!
        surface.lightingModel = .constant
        surface.diffuse.contents = texture("sun")
        surface.diffuse.intensity = 2.6
        spin(sun, 92)
        let light = SCNNode()
        light.light = SCNLight()
        light.light?.type = .omni
        light.light?.intensity = 2400
        light.light?.color = UIColor(red: 1, green: 0.86, blue: 0.67, alpha: 1)
        system.addChildNode(light)
        let corona = add(SCNPlane(width: 4,height: 4), .white, to: stage)
        let aura = corona.geometry!.firstMaterial!
        aura.lightingModel = .constant
        aura.blendMode = .add
        aura.writesToDepthBuffer = false
        aura.shaderModifiers = [.surface: """
        #pragma body
        float2 p = _surface.diffuseTexcoord - 0.5;
        float r = max(0., length(p)-0.165);
        float a = atan2(p.y,p.x);
        float ray = 0.7+0.17*sin(43.*a+scn_frame.time)+0.12*cos(79.*a+0.4*scn_frame.time);
        _surface.diffuse.rgb = float3(1.,0.35,0.05)*exp(-17.*r)*(ray+1.3*exp(-68.*r));
        """]
        let names = ["mercury","venus_atmosphere","earth_daymap","mars","jupiter","saturn","uranus","neptune"]
        let sizes: [CGFloat] = [0.071,0.124,0.157,0.086,0.42,0.30,0.185,0.168]
        let distances: [CGFloat] = [0.92,1.18,1.52,1.82,2.28,2.83,3.22,3.56]
        let phases: [Float] = [0.2,2.6,4.2,1.1,3.75,-0.63,2.85,1.37]
        for i in names.indices {
            let orbit = SCNNode()
            system.addChildNode(orbit)
            orbit.eulerAngles.y = phases[i]
            let ring = SCNTorus(ringRadius: distances[i], pipeRadius: 0.0026)
            ring.ringSegmentCount = 240
            ring.pipeSegmentCount = 4
            add(ring, UIColor(white: 0.8,alpha: 0.21), to: system, glow: 0.38)
            let body = add(SCNSphere(radius: sizes[i]), .white, to: orbit, at: V(distances[i],0,0))
            let material = body.geometry!.firstMaterial!
            material.diffuse.contents = texture(names[i])
            material.lightingModel = .lambert
            body.eulerAngles.z = i == 5 ? -0.44 : 0.18
            if i == 5 {
                let m = SCNMaterial()
                m.isDoubleSided = true
                m.lightingModel = .constant
                m.diffuse.contents = UIImage(named: "SaturnRings.png")
                body.addChildNode(SCNNode(geometry: annulus(material: m)))
            }
            spin(body, 60 + Double(i)*7)
            spin(orbit, 49 + Double(i*i)*4)
        }
    }

    private func annulus(material: SCNMaterial) -> SCNGeometry {
        var points = [V](), uv = [CGPoint](), indices = [Int32]()
        for i in 0...192 {
            let angle = Float(i)*2*Float.pi/192
            for r: Float in [0.34,0.71] {
                points.append(V(cos(angle)*r,0,sin(angle)*r))
                uv.append(CGPoint(x: r < 0.5 ? 0 : 1,y: 0.5))
            }
            let n = Int32(2*i)
            if i > 0 { indices += [n-2,n-1,n,n,n-1,n+1] }
        }
        let g = SCNGeometry(sources: [.init(vertices: points), .init(textureCoordinates: uv)],
                            elements: [.init(indices: indices, primitiveType: .triangles)])
        g.materials = [material]
        return g
    }

    private func neural() {
        activeScene?.background.contents = UIColor(red: 0.002,green: 0.009,blue: 0.035,alpha: 1)
        let core = SCNNode()
        stage.addChildNode(core)
        pulse = core
        spin(core, 128, axis: V(0.23,1,0.35))
        // Follow curled filaments through a sphere, with a fine diffuse halo.
        for layer in 0..<3 {
            var positions = [V]()
            for strand in 0..<148 {
                let azimuth = Float(strand)*2.399963
                let latitude = acos(1 - 2*(Float(strand)+0.5)/148)
                for j in 0..<84 {
                    let u = Float(j)/83
                    let noise: Float = layer == 2 ? 0.145 : 0.025
                    let a = azimuth + sin(u*4+latitude)*0.84 + u*1.35 + .random(in: -noise...noise)
                    let b = latitude + 0.36*sin(u*5+azimuth) + .random(in: -noise...noise)
                    let r = (0.15 + 2.47*u) * (1 + 0.07*sin(4*a+3*b)) + Float.random(in: -noise...noise)
                    positions.append(V(r*sin(b)*cos(a),r*cos(b),r*sin(b)*sin(a)))
                }
            }
            let e = SCNGeometryElement(indices: positions.indices.map(UInt16.init), primitiveType: .point)
            e.pointSize = 0.014
            e.minimumPointScreenSpaceRadius = layer == 1 ? 1.8 : 1
            e.maximumPointScreenSpaceRadius = layer == 1 ? 3.2 : 2
            let g = SCNGeometry(sources: [.init(vertices: positions)], elements: [e])
            let cloud = add(g, [blue,UIColor.systemTeal,gold][layer], to: core)
            let m = g.firstMaterial!
            m.lightingModel = .constant
            m.blendMode = .add
            m.writesToDepthBuffer = false
            cloud.eulerAngles.z = Float(layer)*0.3
            m.shaderModifiers = [.geometry: """
            #pragma body
            float3 p = _geometry.position.xyz;
            float r = length(p);
            float t = scn_frame.time;
            float wave = pow(0.5+0.5*cos(3.9*r-1.7*t),9.);
            float a = 0.24*sin(t*0.32 + r*2.2) + 0.16*cos(2.*p.y+t*0.29);
            _geometry.position.xz = float2(p.x*cos(a)-p.z*sin(a),p.z*cos(a)+p.x*sin(a));
            _geometry.position.xyz *= 1.+0.035*wave;
            _geometry.pointSize *= 0.55+1.6*wave;
            """, .surface: """
            #pragma body
            float r = length(_surface.position.xyz-float3(0.,0.,-20.));
            float wave = pow(0.5+0.5*cos(3.9*r-1.7*scn_frame.time),7.);
            _surface.diffuse.rgb *= 0.38+wave*4.;
            """]
        }
    }

    private func glass() {
        // Sweep a circular cross-section along a trefoil. Reflected and refracted
        // directions sample different portions of a moving studio light field.
        func center(_ t: Float) -> SIMD3<Float> {
            SIMD3(sin(t)+2*sin(2*t), cos(t)-2*cos(2*t), -sin(3*t)) * 0.8
        }
        var vertices = [V](), normals = [V](), indices = [Int32]()
        for i in 0...384 {
            let t = Float(i)*Float.pi/192
            let tangent = simd_normalize(center(t+0.001)-center(t-0.001))
            let n = simd_normalize(simd_cross(tangent,SIMD3(0,0,1)))
            let b = simd_cross(tangent,n)
            for j in 0...64 {
                let a = Float(j)*Float.pi/32
                let normal = n*cos(a)+b*sin(a)
                vertices.append(V(center(t)+normal*(0.49+0.105*sin(3*t+0.6))))
                normals.append(V(normal))
                let k = Int32(vertices.count-1)
                if i > 0 && j > 0 { indices += [k-66,k-65,k,k-66,k,k-1] }
            }
        }
        let mesh = SCNGeometry(sources: [.init(vertices: vertices), .init(normals: normals)],
                               elements: [.init(indices: indices,primitiveType: .triangles)])
        let knot = add(mesh,.white,to: stage)
        let m = mesh.firstMaterial!
        m.lightingModel = .constant
        m.isDoubleSided = true
        m.shaderModifiers = [.surface: """
        #pragma body
        float t = scn_frame.time * 0.19;
        float3 n = normalize(_surface.normal);
        float3 v = normalize(_surface.view);
        float3 ref = reflect(-v,n);
        float3 tr = refract(-v,n,0.71);
        float f = pow(1.-abs(dot(v,n)),2.);
        float h = 1.8*ref.y+sin(2.9*ref.x+t)+0.64*sin(4.*tr.y-t);
        float3 rgb = 0.5+0.5*cos(float3(0.,2.,4.)+h*1.27+t+tr.x*2.);
        float3 flow = float3(0.006,0.042,0.21)+rgb*rgb*float3(0.75,0.45,1.12);
        float line = pow(abs(cos(h*1.76)),38.);
        float rim = pow(saturate(0.5+0.5*sin(7.*ref.x+ref.z+t)),11.);
        float band = pow(saturate(0.5+0.5*sin(6.*tr.y+2.*tr.z+t)),4.);
        float3 color = flow*(0.12+band*0.83+f*1.3)+float3(0.93,1.,1.)*(line*0.5+rim*0.22+f*0.84);
        _surface.diffuse.rgb = color + pow(abs(cos(3.2*h)),170.)*0.85;
        """]
        spin(knot, 62, axis: V(0.3,0.85,0.35))
    }
    private func environment(_ scene: SCNScene, _ name: String, strength: CGFloat) {
        guard let url = Bundle.main.url(forResource: name, withExtension: "hdr") else { return }
        scene.background.contents = url
        scene.background.intensity = strength
        scene.lightingEnvironment.contents = url
        scene.lightingEnvironment.intensity = strength
    }

    private var landscape: WeatherLandscape?
    func fitWeather(_ aspect: CGFloat) { landscape?.fit(aspect: aspect) }

    // The owner's model stays in the local app container, outside the distribution bundle.
    private func localHome(_ data: AmbientReadings) -> Bool {
        let url = URL.documentsDirectory.appending(path: "DigitalHome.usdz")
        guard FileManager.default.fileExists(atPath: url.path),
              let model = try? SCNScene(url: url, options: nil) else { return false }
        let asset = model.rootNode.clone()
        let bounds = asset.boundingBox
        let width = bounds.max.x - bounds.min.x
        guard width > 0, width.isFinite else { return false }
        let pivot = SCNNode()
        let scale = 6.55 / width
        pivot.scale = V(scale,scale,scale)
        pivot.position = V(-0.2,-1.17,0)
        asset.position = V(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y,-(bounds.min.z+bounds.max.z)/2)
        pivot.addChildNode(asset)
        dynamic.addChildNode(pivot)
        pivot.eulerAngles = V(0.17,0.32,0)
        let movement = SCNAction.rotateBy(x: 0,y: -0.44,z: 0,duration: 52)
        movement.timingMode = .easeInEaseOut
        pivot.runAction(.repeatForever(.sequence([movement,movement.reversed()])))
        asset.enumerateChildNodes { node, _ in
            guard let materials = node.geometry?.materials else { return }
            for material in materials {
                material.lightingModel = .blinn
                material.isDoubleSided = true
                let name = (node.name ?? material.name ?? "").lowercased()
                if name.contains("glass") {
                    material.emission.contents = UIColor(red: 1,green: 0.61,blue: 0.19,alpha: 1)
                    material.emission.intensity = data.lit.isEmpty ? 0.025 : 0.55
                } else if name.contains("lantern") {
                    material.emission.contents = UIColor.orange
                    material.emission.intensity = data.motion.isEmpty ? 0.52 : 1.4
                }
            }
        }
        return true
    }

    private func home(_ data: AmbientReadings, _ scene: SCNScene) {
        dynamic.childNodes.forEach { $0.removeFromParentNode() }
        environment(scene, "qwantani_moonrise", strength: 0.16)
        let sky = add(SCNPlane(width: 80,height: 48),.white,to: dynamic,at: V(0,0,-30))
        let skyMaterial = sky.geometry!.firstMaterial!
        skyMaterial.lightingModel = .constant
        skyMaterial.diffuse.contents = texture("stars_milky_way")
        skyMaterial.shaderModifiers = [.surface: """
        #pragma body
        float y = _surface.diffuseTexcoord.y;
        float glow = exp(-8.*abs(y-0.59));
        _surface.diffuse.rgb = _surface.diffuse.rgb*0.36 + float3(0.002,0.006,0.024)
            + float3(0.16,0.24,0.49)*glow + float3(0.44,0.17,0.08)*glow*glow;
        """]


        if localHome(data) { return }
        let villa = SCNNode()
        dynamic.addChildNode(villa)
        villa.position = V(0.16,-1.48,0)
        villa.scale = V(0.89,0.89,0.89)
        villa.eulerAngles.y = -0.39
        let drift = SCNAction.rotateBy(x: 0,y: 0.6,z: 0,duration: 41)
        drift.timingMode = .easeInEaseOut
        villa.runAction(.repeatForever(.sequence([drift,drift.reversed()])))
        let stone = UIColor(red: 0.49,green: 0.51,blue: 0.53,alpha: 1)
        let wood = UIColor(red: 0.41,green: 0.21,blue: 0.105,alpha: 1)
        let steel = UIColor(red: 0.055,green: 0.072,blue: 0.09,alpha: 1)
        let warm = UIColor(red: 1,green: 0.63,blue: 0.26,alpha: 1)
        let pane = UIColor(red: 0.07,green: 0.16,blue: 0.24,alpha: 1)
        @discardableResult func block(_ w: CGFloat,_ h: CGFloat,_ d: CGFloat,_ x: Float,_ y: Float,_ z: Float,
                                      _ color: UIColor, _ glow: CGFloat = 0) -> SCNNode {
            let box = SCNBox(width: w,height: h,length: d,chamferRadius: min(0.018,min(w,h,d)/4))
            let object = add(box,color,to: villa,at: V(x,y,z),glow: glow)
            if color == wood || color == stone {
                object.geometry?.firstMaterial?.shaderModifiers = [.surface: """
                #pragma body
                float2 p = _surface.diffuseTexcoord;
                float grain = sin(126.*p.x+2.*sin(p.y*8.+p.x*9.))*sin(34.*p.x+p.y*2.);
                _surface.diffuse.rgb *= 0.75+0.09*grain+0.22*p.y;
                """]
            }
            return object
        }
        block(7.8,0.52,5.4,0,-0.26,0,steel)
        block(7.5,0.09,5.3,0,0,0,stone)
        for floor in 0...1 {
            let base = Float(floor)*1.65
            let offset: Float = floor == 0 ? -0.27 : 0.27
            block(6.7,0.13,3.85,offset,base+1.66,-0.2,stone)
            block(6.48,0.06,3.7,offset,base+1.56,-0.2,wood)
            block(6.25,0.024,0.036,offset,base+1.52,1.58,warm,1.9)
            block(6,1.56,0.09,offset,base+0.78,-1.74,steel)
            for bay in 0...2 {
                let i = floor*3+bay
                let x = offset + Float(bay-1)*2
                let room = data.rooms.indices.contains(i) ? data.rooms[i] : nil
                let on = room.map(data.lit.contains) ?? false
                let motion = room.map(data.motion.contains) ?? false
                let tint = on ? warm : pane
                block(1.93,1.43,0.06,x,base+0.78,-1.6,tint,on ? 1.65 : 0.15)
                block(0.09,1.5,3.18,x-0.97,base+0.78,-0.15,wood)
                block(1.83,0.045,2.9,x,base+0.11,-0.1,wood)
                block(1.26,0.28,0.64,x,base+0.27,0.24,stone)
                block(1.26,0.37,0.12,x,base+0.39,-0.04,stone)
                block(0.022,0.42,0.022,x+0.35,base+1.32,0.19,steel)
                add(SCNSphere(radius: 0.105),on ? warm : stone,to: villa,at: V(x+0.35,base+1.07,0.19),glow: on ? 3 : 0)
                let glass = block(1.96,1.41,0.022,x,base+0.81,1.37,tint,on ? 0.64 : 0)
                glass.opacity = 0.36
                glass.geometry?.firstMaterial?.lightingModel = .blinn
                glass.geometry?.firstMaterial?.roughness.contents = 0.11
                for j in 0...2 { block(0.043,1.49,0.06,x+Float(j-1)*0.975,base+0.8,1.4,steel) }
                if motion {
                    let beacon = block(1.88,0.05,0.05,x,base+0.16,1.47,.cyan,2)
                    beacon.runAction(.repeatForever(.sequence([.fadeOpacity(to: 0.23,duration: 1),.fadeIn(duration: 1)])))
                }
            }
            for j in 0...21 {
                block(0.084,1.53,0.07,offset+3.02,base+0.78,Float(j)*0.145-1.68,wood)
            }
            for j in 0...8 {
                block(0.055,1.51,0.12,offset-3.01+Float(j)*0.094,base+0.8,1.49,wood)
            }
        }
        for j in 0..<4 {
            block(2.35,0.12,0.38,-0.38,0.02-Float(j)*0.1,2.68+Float(j)*0.35,stone)
            block(2.23,0.018,0.04,-0.38,-0.02-Float(j)*0.1,2.87+Float(j)*0.35,warm,1.7)
        }
        // Low planters and ornamental grasses along the illuminated terrace.
        for x: Float in [-2.68,2.3] {
            block(1.68,0.24,0.45,x,0.16,2.1,steel)
            block(1.61,0.022,0.028,x,0.25,2.34,warm,1.4)
            var blades = [V]()
            for _ in 0..<780 {
                let root = V(x+Float.random(in: -0.78...0.78),0.28,Float.random(in: 1.91...2.27))
                blades += [root, V(root.x+Float.random(in: -0.11...0.11),Float.random(in: 0.37...0.64),root.z+0.04)]
            }
            let grass = SCNGeometry(sources: [.init(vertices: blades)], elements: [.init(indices: blades.indices.map(UInt16.init), primitiveType: .line)])
            add(grass, UIColor(red: 0.26,green: 0.49,blue: 0.23,alpha: 1),to: villa,glow: 0.25)
        }
        let mirror = villa.clone()
        mirror.removeAllActions()
        mirror.scale.y *= -1
        mirror.position.y = -2.35
        mirror.opacity = 0.22
        mirror.runAction(.repeatForever(.sequence([drift,drift.reversed()])))
        dynamic.addChildNode(mirror)
        let pool = add(SCNPlane(width: 80,height: 90),.white,to: dynamic,at: V(0,-1.915,0))
        pool.eulerAngles.x = -.pi/2
        pool.renderingOrder = 8
        let lake = pool.geometry!.firstMaterial!
        lake.lightingModel = .constant
        lake.writesToDepthBuffer = false
        lake.transparency = 0.68
        lake.shaderModifiers = [.surface: """
        #pragma body
        float2 p = _surface.diffuseTexcoord*88.;
        float t = scn_frame.time*0.65;
        float waves = sin(38.*p.y+t*2.+sin(p.x*4.+t))+sin(57.*p.y-t+cos(p.x*6.));
        _surface.diffuse.rgb = float3(0.009,0.022,0.05)+float3(0.03,0.065,0.11)*pow(saturate(0.5+0.25*waves),6.);
        """]

    }
}

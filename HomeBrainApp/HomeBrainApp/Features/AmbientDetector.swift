import AVFoundation
import Vision

// All capture state and inference are confined to the serial queue.
nonisolated final class AmbientDetector: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private let queue = DispatchQueue(label: "HomeBrain.ambient.capture", qos: .utility)
    private var session: AVCaptureSession?
    private var rotation: AVCaptureDevice.RotationCoordinator?
    private var observation: NSKeyValueObservation?
    private var report: (@MainActor @Sendable (Double) -> Void)?
    private var lastFrame = -Double.infinity
    private let faces = VNDetectFaceRectanglesRequest()
    private let bodies = VNDetectHumanRectanglesRequest()

    func start(_ report: @escaping @MainActor @Sendable (Double) -> Void) {
        queue.async { [self] in
            guard session == nil,
                  let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front),
                  let input = try? AVCaptureDeviceInput(device: camera) else { return }
            let capture = AVCaptureSession()
            capture.sessionPreset = .vga640x480
            let output = AVCaptureVideoDataOutput()
            output.alwaysDiscardsLateVideoFrames = true
            output.setSampleBufferDelegate(self, queue: queue)
            guard capture.canAddInput(input) else { return }
            capture.addInput(input)
            guard capture.canAddOutput(output) else { return }
            capture.addOutput(output)
            if let connection = output.connection(with: .video) {
                rotation = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: nil)
                observation = rotation?.observe(\.videoRotationAngleForHorizonLevelCapture, options: [.initial, .new]) { [weak self] coordinator, _ in
                    let angle = coordinator.videoRotationAngleForHorizonLevelCapture
                    self?.queue.async {
                        if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
                    }
                }
            }
            self.report = report
            session = capture
            lastFrame = -.infinity
            capture.startRunning()
        }
    }

    func stop() {
        queue.async { [self] in
            report = nil
            observation = nil
            rotation = nil
            session?.stopRunning()
            session = nil
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        guard time - lastFrame >= 0.24, let report, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        lastFrame = time
        let handler = VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up)
        do { try handler.perform([faces, bodies]) } catch { return }
        // Normalize against the short edge so range stays consistent when mounted vertically.
        let ratio = Double(CVPixelBufferGetWidth(buffer)) / Double(min(CVPixelBufferGetHeight(buffer), CVPixelBufferGetWidth(buffer)))
        let face = faces.results?.filter { $0.confidence > 0.65 }.map { $0.boundingBox.width }.max() ?? 0
        let body = bodies.results?.filter { $0.confidence > 0.7 }.map { $0.boundingBox.width }.max() ?? 0
        let size = max(face, body / 3) * ratio
        if size > 0 { Task { @MainActor in report(size) } }
    }
}

import CoreFoundation
import CoreGraphics
import Foundation
import ImageIO
@preconcurrency import ScreenCaptureKit
import UniformTypeIdentifiers

enum Capture {
    static func dimensions(width: CGFloat, height: CGFloat, pointScale: CGFloat) -> (Int, Int) {
        let scale = min(pointScale, 1600 / max(width, height))
        return (max(1, Int((width * scale).rounded())), max(1, Int((height * scale).rounded())))
    }

    static func outline(_ element: CGRect, in window: CGRect, width: Int, height: Int) -> CGRect? {
        let visible = element.intersection(window)
        guard visible.isNull == false, visible.isEmpty == false else { return nil }
        let scaleX = CGFloat(width) / window.width
        let scaleY = CGFloat(height) / window.height
        let left = floor((visible.minX - window.minX) * scaleX)
        let top = floor((visible.minY - window.minY) * scaleY)
        let right = ceil((visible.maxX - window.minX) * scaleX)
        let bottom = ceil((visible.maxY - window.minY) * scaleY)
        return CGRect(x: left, y: top, width: right - left, height: bottom - top)
    }

    static func requestedRect(_ value: Any?) -> CGRect? {
        guard let rect = value as? JSON, rect.count == 4,
              let x = finiteNumber(rect["x"]), let y = finiteNumber(rect["y"]),
              let width = finiteNumber(rect["width"]), width > 0,
              let height = finiteNumber(rect["height"]), height > 0 else { return nil }
        return validRect(CGRect(x: x, y: y, width: width, height: height))
    }

    static func region(_ args: JSON) throws -> CGRect? {
        let keys = ["x", "y", "width", "height"]
        if keys.allSatisfy({ args[$0] == nil }) { return nil }
        guard args["rect"] == nil, let x = integer(args["x"]), let y = integer(args["y"]),
              let width = integer(args["width"]), let height = integer(args["height"]),
              (0...100_000).contains(x), (0...100_000).contains(y),
              (1...100_000).contains(width), (1...100_000).contains(height) else { throw Refusal.invalid }
        return CGRect(x: x, y: y, width: width, height: height)
    }

    @MainActor
    static func read(_ target: DesktopWindow, element: CGRect?, region: CGRect? = nil, desktopRect: CGRect? = nil,
                     revalidate: () throws -> Void) async throws -> JSON {
        let window = target.bounds
        let absolute = region?.offsetBy(dx: window.minX, dy: window.minY)
        if let absolute, !window.contains(absolute) { throw Refusal.invalid }

        let captured = try await windowImage(target, revalidate: revalidate)
        let crop: CGRect
        let pixels: CGImage
        if let absolute {
            let x = CGFloat(captured.width) / window.width
            let y = CGFloat(captured.height) / window.height
            let left = ceil((absolute.minX - window.minX) * x)
            let top = ceil((absolute.minY - window.minY) * y)
            let right = floor((absolute.maxX - window.minX) * x)
            let bottom = floor((absolute.maxY - window.minY) * y)
            guard right > left, bottom > top else { throw Refusal.invalid }
            crop = CGRect(x: left, y: top, width: right - left, height: bottom - top)
            guard let cropped = captured.cropping(to: crop) else { throw Refusal.capture }
            pixels = cropped
        } else if let desktopRect {
            // Nova supplies an absolute Quartz rectangle, which may straddle a window edge.
            guard let area = outline(desktopRect, in: window, width: captured.width, height: captured.height) else {
                throw Refusal("capture-outside-window", "Choose a capture rectangle that overlaps the selected window.")
            }
            guard let cropped = captured.cropping(to: area) else { throw Refusal.capture }
            crop = area
            pixels = cropped
        } else {
            crop = CGRect(x: 0, y: 0, width: captured.width, height: captured.height)
            pixels = captured
        }
        let rect: CGRect? = element.flatMap {
            outline($0, in: window, width: captured.width, height: captured.height)
        }.map { $0.intersection(crop) }.flatMap { rect in
            rect.isNull || rect.isEmpty ? nil : rect.offsetBy(dx: -crop.minX, dy: -crop.minY)
        }
        let image = try rect.map { try draw($0, on: pixels) } ?? pixels
        let png = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else {
            throw Refusal.capture
        }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { throw Refusal.capture }
        var result: JSON = ["mimeType": "image/png", "png": png.base64EncodedString(), "width": image.width, "height": image.height]
        if let rect { result["outline"] = wireBounds(rect) }
        return result
    }

    @MainActor
    static func windowImage(_ target: DesktopWindow, revalidate: () throws -> Void) async throws -> CGImage {
        let filtered: SCContentFilter
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            guard let window = content.windows.first(where: { $0.windowID == target.id }),
                  window.owningApplication?.processID == target.pid,
                  window.owningApplication?.bundleIdentifier == target.identity.bundle,
                  AX.sameGeometry(window.frame, target.bounds) else { throw Refusal.capture }
            filtered = SCContentFilter(desktopIndependentWindow: window)
        } catch {
            if CGPreflightScreenCaptureAccess() == false { throw Refusal.screenRecording }
            throw Refusal.capture
        }
        try revalidate()
        let config = SCStreamConfiguration()
        let (width, height) = dimensions(width: target.bounds.width, height: target.bounds.height,
                                         pointScale: max(1, CGFloat(filtered.pointPixelScale)))
        config.width = width
        config.height = height
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true
        let captured: CGImage
        do {
            captured = try await SCScreenshotManager.captureImage(contentFilter: filtered, configuration: config)
        } catch {
            if CGPreflightScreenCaptureAccess() == false { throw Refusal.screenRecording }
            throw Refusal.capture
        }
        try revalidate()
        guard captured.width <= 1600, captured.height <= 1600 else { throw Refusal.capture }
        return captured
    }

    private static func draw(_ outline: CGRect, on image: CGImage) throws -> CGImage {
        guard let context = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8,
                                      bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw Refusal.capture }
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let rect = CGRect(x: outline.minX, y: CGFloat(image.height) - outline.maxY, width: outline.width, height: outline.height)
        let border: CGFloat = 3
        context.setFillColor(red: 34 / 255, green: 136 / 255, blue: 1, alpha: 1)
        if rect.width <= border * 2 || rect.height <= border * 2 {
            context.fill(rect)
        } else {
            context.fill([CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: border),
                          CGRect(x: rect.minX, y: rect.maxY - border, width: rect.width, height: border),
                          CGRect(x: rect.minX, y: rect.minY + border, width: border, height: rect.height - border * 2),
                          CGRect(x: rect.maxX - border, y: rect.minY + border, width: border, height: rect.height - border * 2)])
        }
        guard let output = context.makeImage() else { throw Refusal.capture }
        return output
    }
}

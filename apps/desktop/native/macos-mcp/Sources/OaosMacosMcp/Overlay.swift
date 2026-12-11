import AppKit

@MainActor
private final class StopButton: NSButton {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

@MainActor
final class Overlay: NSObject {
    private var frame: NSWindow?
    private var pill: NSPanel?
    private var stop: (() -> Void)?

    private func configure(_ window: NSWindow, ignoresMouse: Bool) {
        window.level = .screenSaver
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.ignoresMouseEvents = ignoresMouse
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        window.isReleasedWhenClosed = false
    }

    func show(around bounds: CGRect, stop: @escaping () -> Void) {
        self.stop = stop
        if frame == nil {
            let frame = NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: true)
            configure(frame, ignoresMouse: true)
            let border = NSView()
            border.wantsLayer = true
            border.layer?.borderWidth = 3
            border.layer?.borderColor = NSColor(srgbRed: 34 / 255, green: 136 / 255, blue: 1, alpha: 1).cgColor
            frame.contentView = border
            self.frame = frame

            let pill = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
            configure(pill, ignoresMouse: false)
            pill.hidesOnDeactivate = false
            let button = StopButton(title: "Stop", target: self, action: #selector(stopClicked))
            button.bezelStyle = .rounded
            button.sendAction(on: .leftMouseDown)
            button.setAccessibilityLabel("Stop desktop control")
            pill.contentView = button
            self.pill = pill
        }
        move(around: bounds)
    }

    func move(around bounds: CGRect) {
        guard let frame, let pill, let primary = NSScreen.screens.first else { return }
        let rect = CGRect(x: bounds.minX, y: primary.frame.maxY - bounds.maxY, width: bounds.width, height: bounds.height)
        let screen = NSScreen.screens.max { left, right in
            area(rect.intersection(left.frame)) < area(rect.intersection(right.frame))
        } ?? primary
        let visible = screen.visibleFrame
        let width: CGFloat = 76
        let height: CGFloat = 32
        let x = min(max(rect.maxX - width - 8, visible.minX), visible.maxX - width)
        let y = min(max(rect.maxY + 4, visible.minY), visible.maxY - height)
        let pillRect = CGRect(x: x, y: y, width: width, height: height)
        if frame.frame != rect { frame.setFrame(rect, display: true) }
        if pill.frame != pillRect { pill.setFrame(pillRect, display: true) }
        if frame.isVisible == false {
            frame.orderFrontRegardless()
            pill.orderFrontRegardless()
        }
    }

    private func area(_ rect: CGRect) -> CGFloat { rect.isNull ? 0 : rect.width * rect.height }

    var isVisible: Bool { frame?.isVisible == true && pill?.isVisible == true }

    var pointerOverStop: Bool {
        guard let pill, pill.isVisible else { return false }
        return pill.frame.contains(NSEvent.mouseLocation)
    }

    func hide() {
        frame?.orderOut(nil)
        pill?.orderOut(nil)
    }

    @objc private func stopClicked() { stop?() }
}

import Carbon.HIToolbox
import Foundation

enum ShortcutKey {
    static let unsupported = Refusal("not-allowed", "The current keyboard layout cannot safely send this shortcut. Use the app’s menu instead.")

    // Command can use a different mapping from plain text. Refuse ambiguous
    // layouts and never fall back to a physical US key position.
    static func resolve(_ letter: String, translate: (UInt16, Bool) -> String?) throws -> UInt16 {
        let codes: [UInt16] = Array(0...35) + Array(37...47) + [50]
        let candidates = codes.filter { translate($0, true)?.lowercased() == letter }
        guard candidates.count == 1, let code = candidates.first,
              translate(code, false)?.lowercased() == letter else { throw unsupported }
        return code
    }

    @MainActor
    static func current(_ letter: String) throws -> UInt16 {
        guard let source = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue() else { throw unsupported }
        return try key(letter, source: source)
    }

    @MainActor
    static func key(_ letter: String, source: TISInputSource) throws -> UInt16 {
        guard let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { throw unsupported }
        let data = Unmanaged<CFData>.fromOpaque(property).takeUnretainedValue()
        return try withExtendedLifetime((source, data)) {
            guard CFDataGetLength(data) >= MemoryLayout<UCKeyboardLayout>.size,
                  let bytes = CFDataGetBytePtr(data) else { throw unsupported }
            let layout = UnsafeRawPointer(bytes).assumingMemoryBound(to: UCKeyboardLayout.self)
            let keyboard = UInt32(LMGetKbdType())
            return try resolve(letter) { code, command in
                var deadKey: UInt32 = 0
                var length = 0
                var character: UniChar = 0
                let status = UCKeyTranslate(layout, code, UInt16(kUCKeyActionDown),
                                            command ? UInt32(cmdKey) >> 8 : 0, keyboard, 0,
                                            &deadKey, 1, &length, &character)
                guard status == noErr, deadKey == 0, length == 1, character < 128 else { return nil }
                return String(decoding: [character], as: UTF16.self)
            }
        }
    }
}

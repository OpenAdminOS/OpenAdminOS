// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "OaosMacosMcp",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "oaos-macos-mcp", targets: ["OaosMacosMcp"])],
    targets: [
        .executableTarget(
            name: "OaosMacosMcp",
            // Let the hello gate answer on macOS versions without SCScreenshotManager.
            linkerSettings: [.unsafeFlags(["-Xlinker", "-weak_framework", "-Xlinker", "ScreenCaptureKit"])]
        ),
        .testTarget(name: "OaosMacosMcpTests", dependencies: ["OaosMacosMcp"])
    ]
)

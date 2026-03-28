// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "GPUMonitor",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "GPUMonitor",
            path: "Sources",
            linkerSettings: [
                .linkedFramework("IOKit"),
                .linkedFramework("Metal"),
            ]
        )
    ]
)

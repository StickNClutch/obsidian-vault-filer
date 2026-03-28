import Foundation
import Metal
import IOKit

// MARK: - GPU Info via Metal

struct GPUInfo {
    let name: String
    let registryID: UInt64
    let maxThreadgroupMemoryLength: Int
    let maxThreadsPerThreadgroup: MTLSize
    let recommendedMaxWorkingSetSize: UInt64
    let currentAllocatedSize: Int
    let hasUnifiedMemory: Bool
}

func getMetalGPUInfo() -> GPUInfo? {
    guard let device = MTLCreateSystemDefaultDevice() else {
        print("Error: Metal is not supported on this device.")
        return nil
    }

    return GPUInfo(
        name: device.name,
        registryID: device.registryID,
        maxThreadgroupMemoryLength: device.maxThreadgroupMemoryLength,
        maxThreadsPerThreadgroup: device.maxThreadsPerThreadgroup,
        recommendedMaxWorkingSetSize: device.recommendedMaxWorkingSetSize,
        currentAllocatedSize: device.currentAllocatedSize,
        hasUnifiedMemory: device.hasUnifiedMemory
    )
}

// MARK: - IOKit GPU Performance Statistics

struct GPUPerformanceStats {
    let deviceUtilization: Int?       // percentage 0-100
    let inUseSystemMemory: UInt64?    // bytes
    let allocatedSystemMemory: UInt64? // bytes
    let recoveryCount: Int?
    let allStats: [(String, Any)]
}

func getIOKitGPUStats() -> [GPUPerformanceStats] {
    var results: [GPUPerformanceStats] = []

    let matchDict = IOServiceMatching("IOAccelerator")
    var iterator: io_iterator_t = 0
    let result = IOServiceGetMatchingServices(kIOMainPortDefault, matchDict, &iterator)

    guard result == KERN_SUCCESS else {
        print("Failed to find IOAccelerator services.")
        return results
    }

    var service: io_service_t = IOIteratorNext(iterator)
    while service != 0 {
        var properties: Unmanaged<CFMutableDictionary>?
        let kr = IORegistryEntryCreateCFProperties(service, &properties, kCFAllocatorDefault, 0)

        if kr == KERN_SUCCESS, let props = properties?.takeRetainedValue() as? [String: Any] {
            if let perfStats = props["PerformanceStatistics"] as? [String: Any] {
                let utilization = perfStats["Device Utilization %"] as? Int
                    ?? perfStats["GPU Activity(%)"] as? Int
                let inUse = perfStats["In use system memory"] as? UInt64
                    ?? (perfStats["In use system memory"] as? Int).map { UInt64($0) }
                let allocated = perfStats["Alloc system memory"] as? UInt64
                    ?? (perfStats["Alloc system memory"] as? Int).map { UInt64($0) }
                let recovery = perfStats["Recovery Count"] as? Int

                let allStats = perfStats.map { ($0.key, $0.value) }
                    .sorted { $0.0 < $1.0 }

                results.append(GPUPerformanceStats(
                    deviceUtilization: utilization,
                    inUseSystemMemory: inUse,
                    allocatedSystemMemory: allocated,
                    recoveryCount: recovery,
                    allStats: allStats
                ))
            }
        }

        IOObjectRelease(service)
        service = IOIteratorNext(iterator)
    }

    IOObjectRelease(iterator)
    return results
}

// MARK: - Formatting Helpers

func formatBytes(_ bytes: UInt64) -> String {
    let mb = Double(bytes) / 1_048_576
    if mb >= 1024 {
        return String(format: "%.2f GB", mb / 1024)
    }
    return String(format: "%.1f MB", mb)
}

func formatBytes(_ bytes: Int) -> String {
    formatBytes(UInt64(bytes))
}

// MARK: - Display

func printHeader(_ title: String) {
    let line = String(repeating: "─", count: 60)
    print("\n\(line)")
    print("  \(title)")
    print(line)
}

func printGPUInfo(_ info: GPUInfo) {
    printHeader("GPU Device Information")
    print("  Name:                    \(info.name)")
    print("  Unified Memory:          \(info.hasUnifiedMemory ? "Yes" : "No")")
    print("  Registry ID:             \(info.registryID)")
    print("  Recommended Max Working Set: \(formatBytes(info.recommendedMaxWorkingSetSize))")
    print("  Current Allocated:       \(formatBytes(info.currentAllocatedSize))")
    print("  Max Threadgroup Memory:  \(formatBytes(info.maxThreadgroupMemoryLength))")
    print("  Max Threads/Threadgroup: \(info.maxThreadsPerThreadgroup.width)×\(info.maxThreadsPerThreadgroup.height)×\(info.maxThreadsPerThreadgroup.depth)")
}

func printPerformanceStats(_ stats: GPUPerformanceStats, index: Int) {
    printHeader("GPU Performance Statistics (Accelerator \(index))")

    if let util = stats.deviceUtilization {
        let bar = String(repeating: "█", count: util / 2) + String(repeating: "░", count: 50 - util / 2)
        print("  GPU Utilization:  [\(bar)] \(util)%")
    } else {
        print("  GPU Utilization:  N/A")
    }

    if let inUse = stats.inUseSystemMemory {
        print("  In-Use Memory:    \(formatBytes(inUse))")
    }
    if let alloc = stats.allocatedSystemMemory {
        print("  Allocated Memory: \(formatBytes(alloc))")
    }
    if let recovery = stats.recoveryCount {
        print("  Recovery Count:   \(recovery)")
    }
}

func printDetailedStats(_ stats: GPUPerformanceStats, index: Int) {
    printHeader("All IOKit Stats (Accelerator \(index))")
    for (key, value) in stats.allStats {
        let displayValue: String
        if let intVal = value as? Int {
            displayValue = "\(intVal)"
        } else if let uint64Val = value as? UInt64 {
            displayValue = "\(uint64Val)"
        } else {
            displayValue = "\(value)"
        }
        print("  \(key.padding(toLength: 40, withPad: " ", startingAt: 0)) \(displayValue)")
    }
}

// MARK: - Live Monitoring Mode

func runLiveMonitor(interval: TimeInterval, verbose: Bool) {
    print("\n  Live GPU Monitor (updates every \(Int(interval))s, press Ctrl+C to stop)\n")

    signal(SIGINT) { _ in
        print("\n\n  Monitor stopped.")
        exit(0)
    }

    while true {
        // Clear screen
        print("\u{1B}[2J\u{1B}[H", terminator: "")
        print("  GPU Monitor — \(Date().formatted(date: .abbreviated, time: .standard))")

        if let info = getMetalGPUInfo() {
            print("  Device: \(info.name) | Unified Memory: \(info.hasUnifiedMemory ? "Yes" : "No")")
            print("  Working Set Limit: \(formatBytes(info.recommendedMaxWorkingSetSize)) | Allocated: \(formatBytes(info.currentAllocatedSize))")
        }

        let allStats = getIOKitGPUStats()
        for (i, stats) in allStats.enumerated() {
            print("")
            if let util = stats.deviceUtilization {
                let barWidth = 50
                let filled = util * barWidth / 100
                let bar = String(repeating: "█", count: filled) + String(repeating: "░", count: barWidth - filled)
                print("  Accelerator \(i) Utilization: [\(bar)] \(util)%")
            }
            if let inUse = stats.inUseSystemMemory {
                print("  In-Use Memory: \(formatBytes(inUse))")
            }
            if let alloc = stats.allocatedSystemMemory {
                print("  Allocated Memory: \(formatBytes(alloc))")
            }

            if verbose {
                print("")
                for (key, value) in stats.allStats {
                    print("    \(key.padding(toLength: 40, withPad: " ", startingAt: 0)) \(value)")
                }
            }
        }

        if allStats.isEmpty {
            print("\n  No IOAccelerator statistics available.")
        }

        Thread.sleep(forTimeInterval: interval)
    }
}

// MARK: - Main

func printUsage() {
    print("""
    Usage: GPUMonitor [options]

    Options:
      --live [seconds]   Live monitoring mode (default: 2s interval)
      --verbose          Show all IOKit performance counters
      --help             Show this help message

    Examples:
      GPUMonitor                   One-time GPU stats snapshot
      GPUMonitor --live            Live monitor, updating every 2 seconds
      GPUMonitor --live 5          Live monitor, updating every 5 seconds
      GPUMonitor --verbose         Snapshot with all raw IOKit counters
      GPUMonitor --live --verbose  Live monitor with full stats
    """)
}

let args = CommandLine.arguments
var verbose = args.contains("--verbose")
var liveMode = args.contains("--live")
let helpMode = args.contains("--help")

if helpMode {
    printUsage()
    exit(0)
}

var liveInterval: TimeInterval = 2.0
if liveMode, let liveIndex = args.firstIndex(of: "--live"),
   liveIndex + 1 < args.count,
   let customInterval = Double(args[liveIndex + 1]) {
    liveInterval = customInterval
}

if liveMode {
    runLiveMonitor(interval: liveInterval, verbose: verbose)
} else {
    // One-time snapshot
    if let info = getMetalGPUInfo() {
        printGPUInfo(info)
    }

    let allStats = getIOKitGPUStats()
    if allStats.isEmpty {
        print("\n  No IOAccelerator performance statistics found.")
    } else {
        for (i, stats) in allStats.enumerated() {
            printPerformanceStats(stats, index: i)
            if verbose {
                printDetailedStats(stats, index: i)
            }
        }
    }
    print("")
}

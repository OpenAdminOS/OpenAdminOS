import Foundation

struct CliOptions {
    static let name = "oaos-macos-mcp"
    static let version = "0.1.0"
    static let usage = "Usage: oaos-macos-mcp [serve] (--host | --tools <csv> [--exclude-tools <csv>] --audit-log <path> | --version | --help)\nEnv: OAOS_MCP_TOOLS, OAOS_MCP_EXCLUDE_TOOLS, OAOS_MCP_AUDIT_LOG"

    var requireHost = false
    var enabledTools: Set<String>?
    var auditLogPath: String?
    var showVersion = false
    var showHelp = false

    static func parse(_ args: [String], environment: [String: String] = ProcessInfo.processInfo.environment) throws -> Self {
        var options = Self()
        var include: String?
        var exclude: String?
        var index = args.first == "serve" ? 1 : 0
        while index < args.count {
            let flag = args[index]
            func value() throws -> String {
                index += 1
                guard index < args.count, args[index].hasPrefix("-") == false,
                      args[index].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false else {
                    throw Refusal("invalid-option", "\(flag) requires a value.")
                }
                return args[index]
            }

            switch flag {
            case "--host": options.requireHost = true
            case "--version", "-v": options.showVersion = true
            case "--help", "-h": options.showHelp = true
            case "--tools": include = try value()
            case "--exclude-tools": exclude = try value()
            case "--audit-log": options.auditLogPath = try value()
            default: throw Refusal("invalid-option", "Unknown argument '\(flag)'.")
            }
            index += 1
        }

        if options.requireHost, include != nil || exclude != nil || options.auditLogPath != nil {
            throw Refusal("invalid-option", "--host cannot be combined with --tools, --exclude-tools or --audit-log.")
        }
        if options.requireHost || options.showHelp || options.showVersion { return options }

        let valid = Set(Catalog.tools.map { $0.0 })
        func toolNames(_ csv: String?) throws -> Set<String> {
            let names = Set((csv ?? "").split(separator: ",").map {
                $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            }.filter { $0.isEmpty == false })
            let unknown = names.subtracting(valid)
            guard unknown.isEmpty else {
                throw Refusal("invalid-option", "Unknown tool(s): \(unknown.sorted().joined(separator: ", ")). Valid tools: \(valid.sorted().joined(separator: ", ")).")
            }
            return names
        }

        func nonBlank(_ value: String?) -> String? {
            value?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false ? value : nil
        }

        include = include ?? nonBlank(environment["OAOS_MCP_TOOLS"])
        exclude = exclude ?? nonBlank(environment["OAOS_MCP_EXCLUDE_TOOLS"])
        let enabled = try toolNames(include).subtracting(toolNames(exclude))
        guard !enabled.isEmpty else {
            throw Refusal("invalid-option", "Standalone mode requires at least one enabled tool. Set --tools or OAOS_MCP_TOOLS and check exclusions.")
        }
        guard let path = nonBlank(options.auditLogPath ?? environment["OAOS_MCP_AUDIT_LOG"]) else {
            throw Refusal("invalid-option", "Standalone mode requires a local audit log. Set --audit-log or OAOS_MCP_AUDIT_LOG to a writable file path.")
        }
        options.enabledTools = enabled
        options.auditLogPath = path
        return options
    }
}

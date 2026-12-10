import type { DesktopMcpSetupClient } from "@openadminos/agent-sdk";

const serverName = "oaos-desktop";

export function desktopMcpInstallUrl(client: DesktopMcpSetupClient, helperPath: string): string {
  const config = {
    command: helperPath,
    args: ["--tools", "desktop_list_windows,desktop_snapshot,desktop_find"],
  };
  if (client === "vscode") {
    const install = { name: serverName, type: "stdio", ...config };
    return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(install))}`;
  }
  const install = new URL("cursor://anysphere.cursor-deeplink/mcp/install");
  install.searchParams.set("name", serverName);
  install.searchParams.set("config", Buffer.from(JSON.stringify(config), "utf8").toString("base64"));
  return install.toString();
}

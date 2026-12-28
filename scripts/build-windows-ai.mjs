import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import signing from "../apps/desktop/scripts/sign-windows.cjs";

const desktop = fileURLToPath(new URL("../apps/desktop/", import.meta.url));
const project = join(desktop, "native/windows-ai");
const output = join(desktop, "electron/native/windows-ai");
const required = process.env.OPENADMINOS_REQUIRE_WINDOWS_AI === "1";
const check = process.argv.includes("--check");
const signed = !check && Boolean(process.env.AZURE_CLIENT_SECRET);
// Independent of Electron. Increment for any change to the installed helper or SDK.
const version = "1.0.0.0";

rmSync(output, { recursive: true, force: true });
if (process.platform !== "win32" || (!required && !signed && !check)) {
  if (required) throw new Error("Windows AI packaging requires a Windows runner.");
  console.log("Skipping Windows AI packaging outside the Windows distribution and CI builds.");
  process.exit(0);
}
// The release workflow permits unsigned packages only for unpublished validation builds.
if (required && !signed && process.env.OPENADMINOS_ALLOW_UNSIGNED_WINDOWS !== "1") {
  throw new Error("Windows AI distribution requires Windows signing credentials.");
}
const run = (file, args) => execFileSync(file, args, { cwd: project, stdio: "inherit" });
const read = (file, args) => execFileSync(file, args, { cwd: project, encoding: "utf8" }).trim();
const template = readFileSync(join(project, "AppxManifest.xml"), "utf8");
mkdirSync(output, { recursive: true });
let publisher;
for (const arch of ["x64", "arm64"]) {
  const rid = `win-${arch}`;
  const stage = resolve(project, "bin/msix", arch);
  rmSync(stage, { recursive: true, force: true });
  run("dotnet", ["restore", "--locked-mode", "-r", rid, "-p:Configuration=Release"]);
  run("dotnet", ["publish", "--no-restore", "-c", "Release", "-r", rid, "-p:DebugType=None", "-o", stage]);
  const executable = join(stage, "oaos-windows-ai.exe");
  for (const file of [executable, join(stage, "Microsoft.Windows.AI.Text.dll"), join(stage, "Microsoft.Windows.Workloads.dll")]) {
    if (!existsSync(file)) throw new Error(`Missing Windows AI dependency ${file}`);
  }
  if (signed) signing.sign({ path: executable });
  // Azure rotates short-lived signing certificates. MSIX requires the entire
  // subject of the real certificate, including its non-ASCII attributes.
  const subject = signed ? read("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
    `(Get-AuthenticodeSignature -LiteralPath '${executable.replaceAll("'", "''")}').SignerCertificate.Subject`])
    : "CN=OpenAdminOS Windows AI CI";
  if (!subject || (publisher && publisher !== subject)) throw new Error("Windows AI signer mismatch.");
  publisher = subject;
  const manifest = template.replace("@arch@", arch).replace("@version@", version)
    .replace("@publisher@", () => publisher.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"));
  writeFileSync(join(stage, "AppxManifest.xml"), manifest);
  for (const logo of ["Square44x44Logo.png", "Square150x150Logo.png"]) {
    copyFileSync(join(desktop, "build", logo), join(stage, logo));
  }
  const msix = join(output, `windows-ai-${arch}.msix`);
  const tools = read("dotnet", ["msbuild", "-nologo", "-getProperty:WindowsSdkBuildToolsBinVersionedArchFolder"]);
  run(join(tools, "makeappx.exe"), ["pack", "/o", "/d", stage, "/p", msix]);
  if (signed) signing.sign({ path: msix });
}
writeFileSync(join(output, "identity.json"), JSON.stringify({ publisher, version }));

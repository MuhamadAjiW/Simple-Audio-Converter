import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as ResEdit from "resedit";

const targets = {
  "windows-x64": { bun: "bun-windows-x64", exe: "simple-audio-converter.exe", ort: ["win32", "x64"] },
  "darwin-arm64": { bun: "bun-darwin-arm64", exe: "simple-audio-converter", ort: ["darwin", "arm64"] },
  "linux-x64": { bun: "bun-linux-x64", exe: "simple-audio-converter", ort: ["linux", "x64"] },
} as const;

const repo = join(import.meta.dir, "..");
const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const { values } = parseArgs({ options: { target: { type: "string", default: "windows-x64" } } });
if (values.target === "android-arm64") {
  await import("./bundle-android.ts");
  process.exit(0);
}
const name = values.target as keyof typeof targets;
const target = targets[name];
if (!target) fail(`Unknown target ${values.target}. Use ${[...Object.keys(targets), "android-arm64"].join(", ")}.`);

const vendor = join(repo, "vendor", "voxcpm", name);
const ort = join(repo, "node_modules", "onnxruntime-node", "bin", "napi-v6", ...target.ort);
if (!existsSync(vendor) || readdirSync(vendor).length === 0) {
  fail(`vendor/voxcpm/${name}/ is missing or empty. Build voxcpm2-cli for ${name} first.`);
}
if (!existsSync(ort)) fail(`ONNX Runtime has no binding for ${name}. Run bun install.`);

const out = join(repo, "dist", name);
const exe = join(out, target.exe);
rmSync(out, { recursive: true, force: true });
// The executable carries these and unpacks them on first start, as bin/ and ort/ by their last two path parts.
const staged = join(out, "runtime");
cpSync(vendor, join(staged, "bin"), { recursive: true });
cpSync(ort, join(staged, "ort"), { recursive: true });
const carried = ["bin", "ort"].flatMap((folder) =>
  readdirSync(join(staged, folder)).map((file) => join(staged, folder, file)),
);

// A compile for this machine copies the running Bun, and Homebrew's requires the macOS it was built on.
const compiler = name === "darwin-arm64" ? officialBun() : process.execPath;
const build = Bun.spawnSync(
  [
    compiler,
    "build",
    "--compile",
    `--target=${target.bun}`,
    "--asset-naming=[dir]/[name].[ext]",
    "src/main.ts",
    "src/server.ts",
    ...carried,
    "--outfile",
    exe,
  ],
  { cwd: repo, stdio: ["ignore", "inherit", "inherit"] },
);
rmSync(staged, { recursive: true, force: true });
if (build.exitCode !== 0) fail(`bun build exited with code ${build.exitCode}`);
if (name === "windows-x64") {
  useIcon(exe);
  useWindowsSubsystem(exe);
}
const release =
  name === "darwin-arm64"
    ? zipApp(exe, join(out, "simple-audio-converter-macos-arm64.zip"))
    : name === "linux-x64"
      ? tarball(exe, join(out, "simple-audio-converter-linux-x64.tar.gz"))
      : exe;
console.log(`Bundled ${release}, ${Math.round(statSync(release).size / 1e6)} MB`);

/** Wraps the executable in an app with the icon, signs it ad hoc, and zips it as the release file. */
function zipApp(exe: string, zip: string): string {
  const app = join(out, "Simple Audio Converter.app");
  const { version } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { version: string };
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  mkdirSync(join(app, "Contents", "Resources"));
  renameSync(exe, join(app, "Contents", "MacOS", target.exe));
  cpSync(join(repo, "assets", "icon.icns"), join(app, "Contents", "Resources", "icon.icns"));
  writeFileSync(join(app, "Contents", "Info.plist"), infoPlist(version));
  // Apple silicon runs no unsigned code, and without a Developer ID an ad hoc signature is the one available.
  run(["codesign", "--force", "--deep", "--sign", "-", app]);
  run(["ditto", "-c", "-k", "--keepParent", app, zip]);
  return zip;
}

function infoPlist(version: string): string {
  const keys: Record<string, string> = {
    CFBundleName: "Simple Audio Converter",
    CFBundleDisplayName: "Simple Audio Converter",
    CFBundleIdentifier: "io.github.muhamadajiw.simple-audio-converter",
    CFBundleExecutable: target.exe,
    CFBundleIconFile: "icon",
    CFBundlePackageType: "APPL",
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSMinimumSystemVersion: "14.0",
    NSMicrophoneUsageDescription: "Records a voice sample or a recording to convert.",
  };
  const entries = Object.entries(keys).map(([key, value]) => `  <key>${key}</key><string>${value}</string>`);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<plist version="1.0"><dict>`,
    ...entries,
    `  <key>NSHighResolutionCapable</key><true/>`,
    `</dict></plist>`,
    "",
  ].join("\n");
}

/** Bun's release build of the running version, which runs on macOS 13 and later. */
function officialBun(): string {
  const dir = join(repo, "build", `bun-v${Bun.version}`);
  const bun = join(dir, "bun-darwin-aarch64", "bun");
  if (!existsSync(bun)) {
    const zip = join(dir, "bun.zip");
    mkdirSync(dir, { recursive: true });
    run(["curl", "-fsSL", "-o", zip, `https://github.com/oven-sh/bun/releases/download/bun-v${Bun.version}/bun-darwin-aarch64.zip`]);
    run(["ditto", "-x", "-k", zip, dir]);
  }
  return bun;
}

/** Packs the executable so it keeps its execute permission through the download. */
function tarball(exe: string, file: string): string {
  run(["tar", "--no-xattrs", "--no-mac-metadata", "--uid", "0", "--gid", "0", "-czf", file, "-C", out, target.exe]);
  return file;
}

function run(argv: string[]) {
  const result = Bun.spawnSync(argv, { stdio: ["ignore", "inherit", "inherit"] });
  if (result.exitCode !== 0) fail(`${argv[0]} exited with code ${result.exitCode}`);
}

/** Replaces Bun's icon with the app's, for Explorer, the taskbar and the window. */
function useIcon(exe: string) {
  const pe = ResEdit.NtExecutable.from(readFileSync(exe), { ignoreCert: true });
  const section = pe.getSectionByEntry(ResEdit.Format.ImageDirectoryEntry.Resource);
  if (!section) fail(`${exe} has no resources`);
  // ResEdit refuses resources that sit before another section, as Bun's sit before `.bun`, which Bun finds by name.
  const resources = new (ResEdit.NtExecutableResource as unknown as new () => ResEdit.NtExecutableResource)();
  const raw = resources as unknown as { sectionDataHeader: unknown; parse(section: unknown, ignore: boolean): void };
  raw.sectionDataHeader = { ...section.info };
  raw.parse(section, false);
  const icons = ResEdit.Data.IconFile.from(readFileSync(join(repo, "assets", "icon.ico")));
  resources.entries = resources.entries.filter(({ type }) => type !== RT_ICON && type !== RT_GROUP_ICON);
  // Explorer shows the first group, and the window loads IDI_APPLICATION, 32512, from the executable.
  for (const id of [1, 32512]) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      id,
      1033,
      icons.icons.map(({ data }) => data),
    );
  }
  resources.outputResource(pe);
  writeFileSync(exe, new Uint8Array(pe.generate()));
}

/** Marks the executable as a windowed app, so Windows opens no console beside the window. */
function useWindowsSubsystem(exe: string) {
  const bytes = readFileSync(exe);
  const pe = bytes.readUInt32LE(0x3c);
  const optional = pe + 24;
  if (bytes.toString("latin1", pe, pe + 4) !== "PE\0\0" || bytes.readUInt16LE(optional) !== 0x20b) {
    fail(`${exe} is not a 64-bit Windows executable`);
  }
  // Bun cannot set the subsystem when it cross-compiles; it sits 68 bytes into the PE32+ optional header.
  bytes.writeUInt16LE(2, optional + 68);
  writeFileSync(exe, bytes);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

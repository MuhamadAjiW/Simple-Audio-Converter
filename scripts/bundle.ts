import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as ResEdit from "resedit";

const targets = {
  "windows-x64": { bun: "bun-windows-x64", exe: "Simple Audio Converter.exe", ort: ["win32", "x64"] },
  "darwin-arm64": { bun: "bun-darwin-arm64", exe: "Simple Audio Converter", ort: ["darwin", "arm64"] },
} as const;

const repo = join(import.meta.dir, "..");
const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const { values } = parseArgs({ options: { target: { type: "string", default: "windows-x64" } } });
const name = values.target as keyof typeof targets;
const target = targets[name];
if (!target) fail(`Unknown target ${values.target}. Use ${Object.keys(targets).join(" or ")}.`);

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

const build = Bun.spawnSync(
  [
    process.execPath,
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
console.log(`Bundled ${exe}, ${Math.round(statSync(exe).size / 1e6)} MB`);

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

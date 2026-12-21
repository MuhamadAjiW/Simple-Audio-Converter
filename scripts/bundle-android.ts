import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Builds the Android app: the page, the texts, the model list and VoxCPM2's command go into the APK, which is then signed.
const repo = join(import.meta.dir, "..");
const android = join(repo, "android");
const generated = join(android, "app", "build", "generated", "bundle");
const vendor = join(repo, "vendor", "voxcpm", "android-arm64");
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Library", "Android", "sdk");
const keystore = process.env.SIGNING_KEYSTORE;
const password = process.env.SIGNING_PASSWORD_FILE;
const debugKey = join(homedir(), ".android", "debug.keystore");
// Without the release key, a test build is signed with Android's debug key; Android won't install it over a release.
const signing =
  keystore && password ? ["--ks", keystore, "--ks-pass", `file:${password}`] : ["--ks", debugKey, "--ks-pass", "pass:android"];

if (!existsSync(join(vendor, "voxcpm2-cli")))
  fail("vendor/voxcpm/android-arm64/ is empty. Run scripts/build-voxcpm.sh android-arm64 first.");
if (!(keystore && password) && !existsSync(debugKey)) {
  fail(
    "Set SIGNING_KEYSTORE and SIGNING_PASSWORD_FILE for the release key, or build any app once in Android Studio to make its debug key.",
  );
}

rmSync(generated, { recursive: true, force: true });
const assets = join(generated, "assets");
run(["bun", "build", "src/web/page.html", "--outdir", join(assets, "web"), "--minify"], repo);
cpSync(join(repo, "LICENSE"), join(assets, "LICENSE"));
cpSync(join(repo, "NOTICE"), join(assets, "NOTICE"));
cpSync(join(repo, "src", "server", "models.json"), join(assets, "models.json"));

// Android installs only files named lib*.so from the APK, so the command travels as one.
const libs = join(generated, "jniLibs", "arm64-v8a");
mkdirSync(libs, { recursive: true });
for (const file of readdirSync(vendor)) {
  cpSync(join(vendor, file), join(libs, file === "voxcpm2-cli" ? "libvoxcpm2cli.so" : file));
}

run(["./gradlew", "--quiet", "assembleRelease"], android, { ANDROID_HOME: sdk });
const unsigned = join(android, "app", "build", "outputs", "apk", "release", "app-release-unsigned.apk");
const tools = readdirSync(join(sdk, "build-tools")).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const apksigner = join(sdk, "build-tools", tools.at(-1) ?? "", "apksigner");
const out = join(repo, "dist", "android-arm64");
const apk = join(out, `simple-audio-converter-android-arm64${keystore && password ? "" : "-debug"}.apk`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run([apksigner, "sign", ...signing, "--out", apk, unsigned], repo);
rmSync(`${apk}.idsig`, { force: true });
console.log(`Bundled ${apk}, ${Math.round(statSync(apk).size / 1e6)} MB`);

function run(argv: string[], cwd: string, env: Record<string, string> = {}) {
  const result = Bun.spawnSync(argv, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "inherit", "inherit"] });
  if (result.exitCode !== 0) fail(`${argv[0]} exited with code ${result.exitCode}`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Compiles the Android app's Kotlin with warnings as errors; it needs the Android SDK, and no native build.
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(homedir(), "Library", "Android", "sdk");
if (!existsSync(join(sdk, "platforms"))) {
  console.error(`No Android SDK at ${sdk}. Install it, or set ANDROID_HOME to where it is.`);
  process.exit(1);
}

const gradle = Bun.spawnSync(["./gradlew", "--quiet", "compileReleaseKotlin"], {
  cwd: join(import.meta.dir, "..", "android"),
  env: { ...process.env, ANDROID_HOME: sdk },
  stdio: ["ignore", "inherit", "inherit"],
});
process.exit(gradle.exitCode ?? 1);

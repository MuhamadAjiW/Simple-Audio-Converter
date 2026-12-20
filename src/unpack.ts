import { chmod, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { embedded, runtimeDir } from "./paths.ts";

/** Writes the files the executable carries to the runtime folder once, and removes older executables' copies. */
export async function unpack() {
  if (!(await stat(runtimeDir).catch(() => null))) {
    const staging = `${runtimeDir}.${process.pid}`;
    await rm(staging, { recursive: true, force: true });
    for (const { path, file } of embedded) {
      const target = join(staging, path);
      await mkdir(dirname(target), { recursive: true });
      await Bun.write(target, file);
      if (path.startsWith("bin/")) await chmod(target, 0o755);
    }
    // A folder that exists is complete, because it appears only by this rename.
    await rename(staging, runtimeDir).catch(async (error) => {
      if (!(await stat(runtimeDir).catch(() => null))) throw error;
      await rm(staging, { recursive: true, force: true });
    });
  }
  const parent = dirname(runtimeDir);
  for (const name of await readdir(parent)) {
    const path = join(parent, name);
    if (path !== runtimeDir) await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}

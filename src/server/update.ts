import { spawn } from "node:child_process";
import { access, constants, copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { version } from "../../package.json";
import { appPath, compiled, updateDir } from "../desktop/paths.ts";
import type { Change, UpdateInfo, UpdateState } from "../shared/api.ts";
import { download } from "./models.ts";

export const repo = "MuhamadAjiW/Simple-Audio-Converter";
// A run from source can point at a fake GitHub, for the flows; a built app always asks GitHub.
const releases = (!compiled && process.env.SIMPLE_AUDIO_CONVERTER_RELEASES) || `https://api.github.com/repos/${repo}/releases?per_page=100`;
const asset =
  ({ win32: "simple-audio-converter.exe", darwin: "simple-audio-converter-macos-arm64.zip" } as Record<string, string>)[process.platform] ??
  "simple-audio-converter-linux-x64.tar.gz";

/** A newer release's file for this system, pinned by GitHub's hash of it. */
type Release = { version: string; url: string; size: number; sha256: string };

/** One release in GitHub's answer, with only the fields the app reads. */
type GitHubRelease = {
  tag_name: string;
  prerelease: boolean;
  published_at: string;
  body: string | null;
  assets: { name: string; size: number; digest?: string | null; browser_download_url: string }[];
};

/** A reason the app gives as it is, unlike a failed connection. */
class Refusal extends Error {}

let state: UpdateState = { phase: "idle" };
let release: Release | null = null;
let changes: Change[] = [];
let downloading: AbortController | null = null;

export function update(): UpdateInfo {
  return { current: version, install: "restart", state, changes };
}

/** Whether version `a` comes after `b`, both as `1.2.3`. */
function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((each) => each.split(".").map(Number)) as [number[], number[]];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const fileOf = (release: Release) => join(updateDir, `${release.version}-${asset}`);

/** The releases in GitHub's answer that have every field the app reads; an answer that is not a list is refused. */
function parseReleases(json: unknown): GitHubRelease[] {
  if (!Array.isArray(json)) throw new Refusal("GitHub sent an answer the app can't read. Try again later.");
  const text = (value: unknown) => typeof value === "string";
  return json.filter(
    (each): each is GitHubRelease =>
      text(each?.tag_name) &&
      typeof each.prerelease === "boolean" &&
      text(each.published_at) &&
      (each.body === null || text(each.body)) &&
      Array.isArray(each.assets) &&
      each.assets.every(
        (file: Record<string, unknown> | null) =>
          text(file?.name) &&
          typeof file?.size === "number" &&
          text(file.browser_download_url) &&
          (file.digest == null || text(file.digest)),
      ),
  );
}

/** Asks GitHub for its releases, and offers the newest when it is newer than this app. */
export async function check() {
  if (state.phase === "downloading") return update();
  state = { phase: "checking" };
  try {
    const response = await fetch(releases, {
      headers: { accept: "application/vnd.github+json", "user-agent": "simple-audio-converter" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Refusal(`GitHub answered ${response.status}. Try again later.`);
    const later = parseReleases(await response.json().catch(() => null))
      .map((each) => ({ ...each, version: /^v?(\d+\.\d+\.\d+)$/.exec(each.tag_name)?.[1] ?? "" }))
      .filter((each) => each.version && !each.prerelease && newer(each.version, version))
      .sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
    const newest = later[0];
    if (!newest) {
      state = { phase: "latest" };
      return update();
    }
    const file = newest.assets.find(({ name }) => name === asset);
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(file?.digest ?? "")?.[1];
    if (!file || !sha256) throw new Refusal(`Version ${newest.version} has no file for this system yet.`);
    release = { version: newest.version, url: file.browser_download_url, size: file.size, sha256 };
    changes = later.map((each) => ({ version: each.version, date: each.published_at, notes: each.body ?? "" }));
    const have = await Bun.file(fileOf(release)).exists();
    state = have ? { phase: "ready", version: newest.version } : { phase: "available", version: newest.version, size: file.size };
  } catch (error) {
    const message = error instanceof Refusal ? error.message : "Couldn't reach GitHub. Check the internet connection.";
    state = { phase: "failed", message };
  }
  return update();
}

/** Why this copy of the app cannot replace itself, or null when it can. */
async function refusal(): Promise<string | null> {
  if (!compiled) return "Updates install only in the built app.";
  const path = appPath;
  if (path.includes("/AppTranslocation/")) {
    return "macOS runs this app from a temporary copy. Move it to Applications, open it from there, then try again.";
  }
  try {
    await access(dirname(path), constants.W_OK);
  } catch {
    return `The app can't write to ${dirname(path)}. Move it to a folder you own, then try again.`;
  }
  return null;
}

/** Starts downloading the update on offer, carrying on from an earlier part. */
export async function startDownload() {
  if (state.phase !== "available" || !release) return update();
  const refused = await refusal();
  if (refused) {
    state = { phase: "failed", message: refused };
    return update();
  }
  const { version: next, size } = release;
  const controller = new AbortController();
  downloading = controller;
  state = { phase: "downloading", version: next, size, received: 0 };
  download(
    { path: fileOf(release), url: release.url, sha256: release.sha256, size, name: "The update" },
    (received) => {
      if (state.phase === "downloading") state = { ...state, received };
    },
    controller.signal,
  ).then(
    () => {
      state = { phase: "ready", version: next };
    },
    (error: Error) => {
      state = controller.signal.aborted ? { phase: "available", version: next, size } : { phase: "failed", message: error.message };
    },
  );
  return update();
}

export function cancel() {
  downloading?.abort();
  return update();
}

/** Puts the new app beside the old one: the executable itself, or what its archive holds. */
async function stage(file: string, next: string): Promise<string> {
  if (process.platform === "win32") {
    await copyFile(file, next);
    return next;
  }
  await mkdir(next);
  const argv = process.platform === "darwin" ? ["ditto", "-x", "-k", file, next] : ["tar", "-xzf", file, "-C", next];
  const unpacked = Bun.spawnSync(argv, { stdio: ["ignore", "ignore", "pipe"] });
  if (unpacked.exitCode !== 0) throw new Error(`The update could not be unpacked. ${unpacked.stderr.toString().trim()}`);
  const entry = (await readdir(next)).find((name) => !name.startsWith(".") && name !== "__MACOSX");
  if (!entry) throw new Error("The update is empty.");
  return join(next, entry);
}

/** Starts the app at `path` on its own, so it outlives this one. */
function relaunch(path: string) {
  const browser = process.argv.includes("--browser") ? ["--browser"] : [];
  if (process.platform === "darwin") {
    spawn("open", ["-n", path, ...(browser.length ? ["--args", ...browser] : [])], { stdio: "ignore" });
  } else if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", path, ...browser], { stdio: "ignore", windowsHide: true });
  } else {
    spawn(path, browser, { detached: true, stdio: "ignore" }).unref();
  }
}

/** Swaps the downloaded app in for this one and starts it; the caller then quits. Returns false when it could not. */
export async function install(): Promise<boolean> {
  if (state.phase !== "ready" || !release) return false;
  const refused = await refusal();
  const path = appPath;
  const next = `${path}.new`;
  const old = `${path}.old`;
  try {
    if (refused) throw new Refusal(refused);
    await rm(next, { recursive: true, force: true });
    await rm(old, { recursive: true, force: true });
    const fresh = await stage(fileOf(release), next);
    // A running executable or bundle can be renamed, though not deleted on Windows.
    await rename(path, old);
    await rename(fresh, path).catch(async (error) => {
      await rename(old, path);
      throw error;
    });
    await rm(next, { recursive: true, force: true });
    relaunch(path);
    return true;
  } catch (error) {
    await rm(next, { recursive: true, force: true }).catch(() => {});
    const message = error instanceof Refusal ? error.message : `The update could not be installed. ${(error as Error).message}`;
    state = { phase: "failed", message };
    return false;
  }
}

/** Removes what an installed update left: the replaced app, and downloads no newer than this one. */
async function tidy() {
  const path = appPath;
  await rm(`${path}.old`, { recursive: true, force: true }).catch(() => {});
  await rm(`${path}.new`, { recursive: true, force: true }).catch(() => {});
  for (const name of await readdir(updateDir).catch(() => [])) {
    const made = /^(\d+\.\d+\.\d+)-/.exec(name)?.[1];
    if (!made || !newer(made, version)) await rm(join(updateDir, name), { force: true }).catch(() => {});
  }
}

if (compiled) {
  void tidy();
  // The replaced executable stays locked on Windows until its process exits.
  setTimeout(() => void tidy(), 10_000);
}

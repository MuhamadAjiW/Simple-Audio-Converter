import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import license from "../LICENSE" with { type: "text" };
import notice from "../NOTICE" with { type: "text" };

export const terms = { license, notice };

// A change to either text asks the person to accept again.
const digest = new Bun.CryptoHasher("sha256").update(license).update(notice).digest("hex");

/** Where this person's settings live, which WIN_VOICE_DATA replaces for a test. */
function folder(): string {
  if (process.env.WIN_VOICE_DATA) return process.env.WIN_VOICE_DATA;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Win Voice");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Win Voice");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "win-voice");
}

const file = () => join(folder(), "accepted-terms");

export async function accepted(): Promise<boolean> {
  const saved = Bun.file(file());
  return (await saved.exists()) && (await saved.text()).trim() === digest;
}

export async function accept() {
  await mkdir(folder(), { recursive: true });
  await Bun.write(file(), digest);
}

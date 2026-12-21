import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import license from "../../LICENSE" with { type: "text" };
import notice from "../../NOTICE" with { type: "text" };
import { dataDir } from "../desktop/paths.ts";

export const terms = { license, notice };

// A change to either text asks the person to accept again.
const digest = new Bun.CryptoHasher("sha256").update(license).update(notice).digest("hex");

const file = () => join(dataDir(), "accepted-terms");

export async function accepted(): Promise<boolean> {
  const saved = Bun.file(file());
  return (await saved.exists()) && (await saved.text()).trim() === digest;
}

export async function accept() {
  await mkdir(dataDir(), { recursive: true });
  await Bun.write(file(), digest);
}

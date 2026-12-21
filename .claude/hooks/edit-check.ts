// PostToolUse hook: runs the checks that cover the edited file and reports a failure back to the agent.
// Exit 2 shows the failure; any error of its own exits 0, so a broken hook never stops work.
import { relative } from "node:path";

type Input = { tool_input?: { file_path?: string } };

try {
  const repo = `${import.meta.dir}/../..`;
  const input = (await Bun.stdin.json()) as Input;
  const file = relative(repo, input.tool_input?.file_path ?? "");
  const runs: string[][] = [];
  if (!file.startsWith("..") && /\.(ts|css|html|json|md)$/.test(file) && !file.startsWith("android/")) {
    runs.push(["bunx", "biome", "check", "--colors=off", file]);
  }
  if (/^(\.claude|\.agents)\/|\.md$/.test(file)) runs.push(["bun", "scripts/check-harness.ts"]);
  if (file === "package.json") runs.push(["bun", "scripts/check-deps.ts"]);
  for (const argv of runs) {
    const run = Bun.spawnSync(argv, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
    if (run.exitCode !== 0) {
      console.error(`${file} fails a check. Fix it before you go on.\n\n${run.stdout}${run.stderr}`.trim());
      process.exit(2);
    }
  }
} catch {
  process.exit(0);
}

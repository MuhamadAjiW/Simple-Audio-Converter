import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";

// Checks the agent harness: each skill, rule and agent has the frontmatter its loader reads, and every relative link resolves.
const repo = join(import.meta.dir, "..");
const problems: string[] = [];
const at = (path: string) => relative(repo, path);

function frontmatter(path: string): Record<string, string> | null {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(path, "utf8"));
  if (!match?.[1]) return null;
  const fields: Record<string, string> = {};
  let last = "";
  for (const line of match[1].split("\n")) {
    const field = /^([a-z-]+):\s*(.*)$/.exec(line);
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (field?.[1]) {
      last = field[1];
      fields[last] = field[2] ?? "";
    } else if (item?.[1] && last) fields[last] = `${fields[last] ?? ""} ${item[1]}`.trim();
  }
  return fields;
}

function needs(path: string, fields: string[]) {
  const found = frontmatter(path);
  if (!found) return void problems.push(`${at(path)} has no frontmatter.`);
  for (const field of fields) if (!found[field]?.trim()) problems.push(`${at(path)} has no "${field}" in its frontmatter.`);
  return found;
}

const skills = join(repo, ".agents", "skills");
for (const name of readdirSync(skills)) {
  const file = join(skills, name, "SKILL.md");
  if (!existsSync(file)) {
    problems.push(`${at(join(skills, name))} has no SKILL.md.`);
    continue;
  }
  const fields = needs(file, ["name", "description"]);
  if (fields && fields.name !== name) problems.push(`${at(file)} is named "${fields.name}", not its folder's "${name}".`);
}

const link = join(repo, ".claude", "skills");
if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() || readlinkSync(link) !== "../.agents/skills") {
  problems.push(".claude/skills must be a link to ../.agents/skills.");
}

for (const file of readdirSync(join(repo, ".claude", "rules"))) needs(join(repo, ".claude", "rules", file), ["description", "paths"]);
for (const file of readdirSync(join(repo, ".claude", "agents"))) needs(join(repo, ".claude", "agents", file), ["name", "description"]);

const tracked = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard", "*.md"], { cwd: repo })
  .stdout.toString()
  .split("\n")
  .filter(Boolean);
for (const file of tracked) {
  const path = join(repo, file);
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (!target || /^(https?:|mailto:|#)/.test(target)) continue;
    const resolved = join(dirname(path), decodeURIComponent(target.split("#")[0] ?? ""));
    if (!existsSync(resolved)) problems.push(`${file} links to ${target}, which does not exist.`);
  }
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

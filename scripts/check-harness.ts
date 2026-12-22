import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";

// Checks the agent harness: each skill, rule and agent has the frontmatter its loader reads, and every relative link and its heading resolve.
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

const files = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repo }).stdout.toString().split("\n");
for (const file of readdirSync(join(repo, ".claude", "rules"))) {
  const fields = needs(join(repo, ".claude", "rules", file), ["description", "paths"]);
  for (const pattern of fields?.paths?.split(/\s+/).map((each) => each.replace(/^["']|["']$/g, "")) ?? []) {
    const glob = new Bun.Glob(pattern);
    if (pattern && !files.some((each) => glob.match(each)))
      problems.push(`.claude/rules/${file} has the path ${pattern}, which matches no file.`);
  }
}
for (const file of readdirSync(join(repo, ".claude", "agents"))) needs(join(repo, ".claude", "agents", file), ["name", "description"]);

// QA screenshots and videos go to the pull request as attachments, not into the repository.
const media = /\.(png|jpe?g|gif|webp|svg|mp4|webm|mov)$/i;
const mediaFolders = ["assets/", "docs/screenshots/", "android/app/src/main/res/"];
for (const file of files) {
  if (media.test(file) && !mediaFolders.some((folder) => file.startsWith(folder)))
    problems.push(`${file} is an image or a video outside the app's assets; attach it to the pull request and keep it in test-results/.`);
}

const prose = (path: string) => readFileSync(path, "utf8").replace(/```[\s\S]*?```/g, "");

/** The anchors GitHub gives a Markdown file's headings. */
function anchors(path: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  for (const [, heading] of prose(path).matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const slug = (heading ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    found.add(count ? `${slug}-${count}` : slug);
  }
  return found;
}

for (const file of files.filter((each) => each.endsWith(".md"))) {
  const path = join(repo, file);
  if (!existsSync(path)) continue;
  for (const [, target] of prose(path).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (!target || /^(https?:|mailto:)/.test(target)) continue;
    const [place = "", anchor] = target.split("#");
    const resolved = place ? join(dirname(path), decodeURIComponent(place)) : path;
    if (!existsSync(resolved)) problems.push(`${file} links to ${target}, which does not exist.`);
    else if (anchor && resolved.endsWith(".md") && !anchors(resolved).has(anchor))
      problems.push(`${file} links to ${target}, a heading that does not exist.`);
  }
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

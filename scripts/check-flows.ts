export {};

// Refuses a test outside the flow suite, and a flow that sleeps, skips or reaches past what a person sees.
const files = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"])
  .stdout.toString()
  .split("\n")
  .filter(Boolean);
const banned: [RegExp, string][] = [
  [/\bwaitForTimeout\(|\bsetTimeout\(|\bBun\.sleep\(/, "sleeps. Wait with expect() on what the page shows."],
  [/\b(test|describe)\.(skip|fixme|only)\b/, "skips tests or runs only some. Fix or delete the flow."],
  [/getByTestId|data-testid/, "finds an element by test id. Find it by role, label or text."],
];
const problems: string[] = [];
for (const file of files) {
  if (!/\.(spec|test)\.[cm]?[jt]sx?$/.test(file)) continue;
  if (!file.startsWith("test/flows/")) {
    problems.push(`${file} is a test outside test/flows/. Write it as a flow.`);
    continue;
  }
  const text = await Bun.file(file).text();
  for (const [pattern, message] of banned) if (pattern.test(text)) problems.push(`${file} ${message}`);
}
if (problems.length) {
  for (const line of problems) console.error(line);
  process.exit(1);
}

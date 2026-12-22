import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

// Writes src/web/i18n/en.json, every English source the page translates; with --check, fails when it is stale.
const repo = join(import.meta.dir, "..");
const web = join(repo, "src", "web");
const target = join(web, "i18n", "en.json");
const strings = new Map<string, string | { one: string; other: string }>();
const problems: string[] = [];

function add(source: string, value: string | { one: string; other: string }, where: string) {
  const known = strings.get(source);
  if (known !== undefined && JSON.stringify(known) !== JSON.stringify(value)) {
    problems.push(`${where} uses "${source}" as a different kind of source than before. Give it its own English.`);
  }
  strings.set(source, value);
}

const literal = (node: ts.Node | undefined) => (node && ts.isStringLiteralLike(node) ? node.text : null);

for (const path of new Bun.Glob("**/*.ts").scanSync(web)) {
  const file = join(web, path);
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const at = `${relative(repo, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      const [first, one, other] = node.arguments;
      if (node.expression.text === "t") {
        const text = literal(first);
        if (text === null) problems.push(`${at} calls t() with no string literal, so its English can't be listed.`);
        else add(text, text, at);
      } else if (node.expression.text === "plural") {
        const forms = { one: literal(one), other: literal(other) };
        if (forms.one === null || forms.other === null) problems.push(`${at} calls plural() with forms that aren't string literals.`);
        else add(forms.one, { one: forms.one, other: forms.other }, at);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const html = join(web, "page.html");
let open: { text: string } | null = null;
new HTMLRewriter()
  .on("[data-t]", {
    element(element) {
      const entry = { text: "" };
      open = entry;
      element.onEndTag(() => {
        open = null;
        add(entry.text, entry.text, relative(repo, html));
      });
    },
    text(chunk) {
      if (open) open.text += chunk.text;
    },
  })
  .on("[data-t] *", {
    element(element) {
      problems.push(`${relative(repo, html)} has a <${element.tagName}> inside a data-t element. Mark the text's own element.`);
    },
  })
  .on("[data-t-attrs]", {
    element(element) {
      for (const name of (element.getAttribute("data-t-attrs") ?? "").split(" ").filter(Boolean)) {
        const value = element.getAttribute(name);
        if (value) add(value, value, relative(repo, html));
        else problems.push(`${relative(repo, html)} lists ${name} in data-t-attrs on a <${element.tagName}> without it.`);
      }
    },
  })
  .transform(readFileSync(html, "utf8"));

for (const source of strings.keys()) {
  if (source.includes("&")) problems.push(`"${source}" has an HTML entity or &, which the page and this list read differently.`);
}
if (problems.length) {
  for (const line of problems) console.error(line);
  process.exit(1);
}

const sorted = Object.fromEntries([...strings].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const text = `${JSON.stringify(sorted, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (!existsSync(target) || readFileSync(target, "utf8") !== text) {
    console.error(`${relative(repo, target)} is stale. Run bun run strings.`);
    process.exit(1);
  }
} else writeFileSync(target, text);

// PreToolUse hook: refuses a commit that skips the Git hooks, a merge, and a dependency added without an exact version.
// Exit 2 blocks the call and shows the reason; any error of its own exits 0, so a broken hook never stops work.
export {};

type Input = { tool_name?: string; tool_input?: { command?: string; file_path?: string; content?: string; new_string?: string } };

function deny(reason: string): never {
  console.error(reason);
  process.exit(2);
}

try {
  const input = (await Bun.stdin.json()) as Input;
  const command = input.tool_input?.command ?? "";
  if (input.tool_name === "Bash") {
    if (/\bgit\b[^;&|]*\bcommit\b[^;&|]*(--no-verify|\s-[a-zA-Z]*n[a-zA-Z]*\b)/.test(command)) {
      deny("A commit here runs the Git hooks. Fix what they report instead of skipping them.");
    }
    if (/\bgh\s+pr\s+merge\b|\bgh\s+api\b[^;&|]*\/pulls\/\d+\/merge\b/.test(command)) {
      deny("The maintainer merges every pull request. Stop once the checks pass, and report the link.");
    }
    const add = /\bbun\s+(add|install|i)\s+([^;&|]*)/.exec(command);
    if (add?.[2] && /(^|\s)[@a-z]/.test(add[2]) && !/(^|\s)(-E|--exact)(\s|$)/.test(add[2])) {
      deny("Add dependencies with an exact version: bun add --exact <name>@<version>.");
    }
  }
  const path = input.tool_input?.file_path ?? "";
  const text = input.tool_input?.content ?? input.tool_input?.new_string ?? "";
  if (path.endsWith("/package.json") && /"[\^~*]|"latest"/.test(text)) {
    deny("package.json pins every dependency to an exact version, with no range and no latest.");
  }
} catch {
  process.exit(0);
}

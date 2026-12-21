// PreToolUse hook: exit 2 blocks the call with the reason, and an error of its own exits 0 so a broken hook never stops work.
export {};

type Input = {
  tool_name?: string;
  tool_input?: { command?: string; file_path?: string; content?: string; new_string?: string; edits?: { new_string?: string }[] };
};

function deny(reason: string): never {
  console.error(reason);
  process.exit(2);
}

try {
  const input = (await Bun.stdin.json()) as Input;
  // Quoted text, such as a commit message, is not a flag.
  const command = (input.tool_input?.command ?? "").replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
  if (input.tool_name === "Bash") {
    if (/\bgit\b[^;&|]*\bcommit\b[^;&|]*(--no-verify|\s-[a-zA-Z]*n[a-zA-Z]*\b)/.test(command)) {
      deny("A commit here runs the Git hooks. Fix what they report instead of skipping them.");
    }
    if (/\bgit\s+push\b[^;&|]*(\s|:)(refs\/heads\/)?main(\s|$)/.test(command)) {
      deny("Changes reach main through a pull request that the maintainer merges. Push a branch instead.");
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
  const edits = input.tool_input?.edits?.map((edit) => edit.new_string ?? "") ?? [];
  const text = [input.tool_input?.content ?? "", input.tool_input?.new_string ?? "", ...edits].join("\n");
  if (path.endsWith("/package.json") && /"[\^~*]|"latest"/.test(text)) {
    deny("package.json pins every dependency to an exact version, with no range and no latest.");
  }
} catch {
  process.exit(0);
}

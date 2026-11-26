/** Recognize local interactive launches. Only a resume selector is ever replayed.
 * Restrict selectors to literals that remain literal inside double quotes in
 * bash, PowerShell and cmd.exe, including when loaded from a hand-edited file.
 */
export function validCodexTarget(target: unknown): target is string {
  return typeof target === 'string' && target.length <= 256 && target === target.trim()
    && /^[\p{L}\p{N}_][\p{L}\p{N}\p{M} ._-]*$/u.test(target);
}

export function codexResumeCommand(target?: string): string {
  return validCodexTarget(target) ? `codex resume "${target}"` : 'codex resume';
}

const executable = /^(?:&\s+)?(?:"(?:[^"]*[/\\])?codex(?:\.(?:exe|cmd|ps1))?"|'(?:[^']*[/\\])?codex(?:\.(?:exe|cmd|ps1))?'|(?:[^\s"';&|<>]*[/\\])?codex(?:\.(?:exe|cmd|ps1))?)(?=\s|$)/i;
const optionValues = new Set(['-m', '--model', '-p', '--profile', '-s', '--sandbox', '-a', '--ask-for-approval', '-c', '--config', '--enable', '--disable', '--add-dir', '-i', '--image']);
const switches = new Set(['--no-alt-screen', '--no-daemon', '--search', '--oss', '--strict-config', '--full-auto', '--dangerously-bypass-approvals-and-sandbox']);
const otherCommands = new Set(['agents', 'exec', 'e', 'review', 'login', 'logout', 'mcp', 'plugin', 'app-server', 'remote-control', 'completion', 'update', 'doctor', 'sandbox', 'debug', 'apply', 'a', 'queue', 'archive', 'delete', 'migrate-rollouts', 'migrate-nfs-db', 'unarchive', 'cloud', 'exec-server', 'features', 'help']);

export function classifyCodex(line: string): { kind: 'codex'; resumeTarget?: string; launchCwd?: string } | undefined {
  const command = line.trim();
  const head = executable.exec(command);
  if (!head || /[\r\n]/.test(command)) {
    return undefined;
  }
  // Parse simple literal arguments. Compound shell commands and expansions
  // cannot reliably identify one interactive session.
  const tail = command.slice(head[0].length);
  const next = /\s+(?:"([^"$`\\]*)"|'([^']*)'|([^\s"';&|<>()$`]+))(?=\s|$)/gy;
  const positional: string[] = [];
  let launchCwd: string | undefined;
  let i = 0;
  const args: string[] = [];
  while (i < tail.length) {
    const match = next.exec(tail);
    if (!match) {
      return undefined;
    }
    args.push(match[1] ?? match[2] ?? match[3]);
    i = next.lastIndex;
  }
  for (i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-C' || arg === '--cd') {
      launchCwd = args[++i];
      if (!launchCwd) { return undefined; }
    } else if (optionValues.has(arg)) {
      if (++i >= args.length) { return undefined; }
    } else if (arg.startsWith('--') && optionValues.has(arg.split('=', 1)[0]) && arg.includes('=')) {
      continue;
    } else if (switches.has(arg) || (positional[0] === 'resume' && ['--last', '--all'].includes(arg))) {
      continue;
    } else if (arg.startsWith('-')) {
      return undefined;
    } else {
      positional.push(arg);
    }
  }
  const [verb, selector] = positional;
  if (otherCommands.has(verb)) { return undefined; }
  const result: { kind: 'codex'; resumeTarget?: string; launchCwd?: string } = { kind: 'codex' };
  if (launchCwd) { result.launchCwd = launchCwd; }
  if (verb === 'resume' && validCodexTarget(selector) && !args.includes('--last')) {
    result.resumeTarget = selector;
  }
  return result;
}

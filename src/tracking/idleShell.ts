import { readFile } from 'node:fs/promises';

/** A native VS Code revive can recreate a named tab with a fresh shell.
 * Only auto-start in a known Linux shell with the foreground and no children.
 * Other platforms and ambiguous jobs can use the manual resume command.
 */
export async function isIdleLinuxShell(pid: number): Promise<boolean> {
  if (process.platform !== 'linux' || !Number.isSafeInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    const root = `/proc/${pid}`;
    const [stat, children] = await Promise.all([
      readFile(`${root}/stat`, 'utf8'),
      readFile(`${root}/task/${pid}/children`, 'utf8'),
    ]);
    const match = /^\d+ \((bash|zsh|fish|pwsh|sh|dash|ksh)\) (.+)$/.exec(stat.trim());
    if (!match || children.trim()) { return false; }
    const [, , group, , tty, foreground] = match[2].split(' ');
    return Number(tty) > 0 && Number(group) > 0 && group === foreground;
  } catch {
    return false;
  }
}

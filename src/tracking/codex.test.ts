import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { buildEntryForCommand, renamedEntry, revertToPlainOnCommandEnd } from './entryTransitions';
import { entriesToCreate, resumeCommandFor } from '../restore/restorePlan';
import { parseState } from '../state/types';

const cwd = path.resolve('/workspace');
const build = (command: string, name = 'case') => buildEntryForCommand(command, name, cwd);
const uuid = '1776bcae-52bd-445a-8225-c8eed5723245';

describe('Codex tracking and restore', () => {
  it.each(['codex', 'codex --no-alt-screen', 'codex "look at this"', 'codex resume', 'codex resume --last', 'codex fork ' + uuid])('opens the picker for %s', command => {
    expect(resumeCommandFor(build(command))).toBe('codex resume');
  });
  it.each(['codex exec task', 'codex --version', 'codex resume --help', 'codex login', 'codex app-server', 'codex-other', 'echo codex', 'codex --remote ws://remote', 'codex; echo other'])('ignores %s', command => {
    expect(build(command).kind).toBe('plain');
  });
  it('keeps two conversations independent across save, tab rename and restore', () => {
    const first = build('codex resume ' + uuid);
    const renamed = renamedEntry('renamed tab', first)!;
    const second = build('codex -m test resume "other case"', 'second');
    const saved = parseState(JSON.stringify({ version: 1, terminals: [renamed, second] }));
    expect(entriesToCreate(saved.terminals, new Map()).map(resumeCommandFor)).toEqual([
      `codex resume "${uuid}"`, 'codex resume "other case"',
    ]);
    expect(revertToPlainOnCommandEnd(renamed, 'renamed tab')?.kind).toBe('plain');
  });
  it('recognizes PowerShell invocations and a custom working directory', () => {
    const entry = build(`& 'C:\\Tools\\codex.cmd' resume 'other case'`);
    expect(resumeCommandFor(entry)).toBe('codex resume "other case"');
    expect(build('codex -C subdir resume --all ' + uuid).cwd).toBe(path.join(cwd, 'subdir'));
  });
  it.each(['--last', 'name; more', '$(whoami)', 'n"ame', 'n%ame', 'x\ny', 'x\n', 'bad`name', null, {}])('rejects unsafe targets from the state file', target => {
    const state = parseState(JSON.stringify({ version: 1, terminals: [{ kind: 'codex', resumeTarget: target }] }));
    expect(resumeCommandFor(state.terminals[0])).toBe('codex resume');
  });
});

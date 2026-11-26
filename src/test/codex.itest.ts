import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { activateExtension, closeAllTerminals, readStateFile, waitFor, writeStateFile } from './testUtil';

describe('Codex terminal restoration', () => {
  it('opens two named terminals and passes the correct resume arguments to each CLI', async function () {
    if (process.platform !== 'linux') { this.skip(); }
    this.timeout(30000);
    await activateExtension();
    closeAllTerminals();

    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'terminal-manager-codex-'));
    const config = vscode.workspace.getConfiguration('terminal.integrated');
    const before = config.inspect<Record<string, string>>('env.linux')?.workspaceValue;
    const fake = path.join(root, 'codex');
    const targets = ['work item A', 'work-item-B'];
    try {
      await fs.writeFile(fake, '#!/bin/sh\nprintf "%s\\n" "$@" > "$PWD/args"\nexec sleep 15\n', { mode: 0o755 });
      await config.update('env.linux', { ...before, PATH: root + ':${env:PATH}' }, vscode.ConfigurationTarget.Workspace);
      const saved = targets.map((target, i) => ({ kind: 'codex', name: 'itest-tab-' + i, cwd: path.join(root, String(i)), resumeTarget: target }));
      await Promise.all(saved.map(entry => fs.mkdir(entry.cwd)));
      await writeStateFile(saved);
      await vscode.commands.executeCommand('terminalManager.restoreStateNow');
      for (const entry of saved) {
        const marker = path.join(entry.cwd, 'args');
        await waitFor(async () => (await fs.readFile(marker, 'utf8')) === 'resume\n' + entry.resumeTarget + '\n');
      }
      await vscode.commands.executeCommand('terminalManager.saveStateNow');
      const state = await readStateFile();
      for (const entry of saved) {
        assert.ok(state?.terminals.some(t => t.name === entry.name && t.resumeTarget === entry.resumeTarget));
      }
    } finally {
      closeAllTerminals();
      await config.update('env.linux', before, vscode.ConfigurationTarget.Workspace);
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

import * as vscode from 'vscode';
import { WorkspaceTerminalState } from '../state/types';
import { entriesToCreate, resumeCommandFor } from './restorePlan';
import { TerminalTracker } from '../tracking/terminalTracker';
import { sleep } from '../sleep';

export async function restoreTerminals(state: WorkspaceTerminalState, tracker: TerminalTracker): Promise<void> {
  const toCreate = entriesToCreate(state.terminals, tracker.currentNameCounts());
  const staggerMs = vscode.workspace.getConfiguration('terminalManager').get<number>('restoreStaggerMs', 150);

  // Staggered rather than a tight loop -- restoring many terminals at once
  // (each a real OS process spawn, more so for claude/kubectl/ssh entries)
  // would otherwise spike CPU and spawn everything in one burst.
  for (let i = 0; i < toCreate.length; i++) {
    const entry = toCreate[i];
    const terminal = vscode.window.createTerminal({ name: entry.name, cwd: entry.cwd });
    tracker.trackRestored(terminal, entry);
    const command = resumeCommandFor(entry);
    if (command) {
      terminal.sendText(command);
    }
    if (staggerMs > 0 && i < toCreate.length - 1) {
      await sleep(staggerMs);
    }
  }
}

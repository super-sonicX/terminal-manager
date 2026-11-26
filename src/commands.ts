import * as vscode from 'vscode';
import { selectWindowList, setEmptyWindowTracking, StateRepository } from './state/storage';
import { validCodexTarget } from './tracking/codex';
import { emptyState } from './state/types';
import { TerminalTracker } from './tracking/terminalTracker';
import { restoreTerminals } from './restore/restoreTerminals';

export function registerCommands(
  context: vscode.ExtensionContext,
  repository: StateRepository,
  tracker: TerminalTracker,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('terminalManager.recoverWindowList', async () => {
      const state = await selectWindowList(context);
      if (state) { await restoreTerminals(state, tracker); }
    }),
    vscode.commands.registerCommand('terminalManager.linkCodex', async () => {
      const terminal = vscode.window.activeTerminal;
      if (!terminal) { return; }
      const target = await vscode.window.showInputBox({
        title: 'Link this terminal to a Codex conversation',
        prompt: 'Enter the session UUID (shown by /status) or its unique saved Codex chat name.',
        value: terminal.name,
        validateInput: (value) => validCodexTarget(value) ? undefined : 'Use a session UUID or a name containing letters, numbers, spaces, dots, underscores or hyphens.',
      });
      if (target && vscode.window.terminals.includes(terminal)) {
        await tracker.linkCodex(terminal, target);
      }
    }),
    vscode.commands.registerCommand('terminalManager.resumeCodex', () => {
      const terminal = vscode.window.activeTerminal;
      if (!terminal || !tracker.resumeCodex(terminal)) {
        void vscode.window.showInformationMessage('Select a saved Codex terminal at a shell prompt.');
      }
    }),
    vscode.commands.registerCommand('terminalManager.saveStateNow', async () => {
      await tracker.flush();
      void vscode.window.showInformationMessage('Terminal State Manager: state saved.');
    }),
    vscode.commands.registerCommand('terminalManager.restoreStateNow', async () => {
      await restoreTerminals(await repository.load(), tracker);
    }),
    vscode.commands.registerCommand('terminalManager.clearState', async () => {
      await repository.save(emptyState());
      void vscode.window.showInformationMessage('Terminal State Manager: saved state cleared.');
    }),
  );
}

const DISABLED_MESSAGE =
  'Run Terminal State Manager: Enable in this window, then reload it to start tracking.';

/** Keeps the commands visible/discoverable in the Command Palette even when off, rather than having them silently not exist. */
export function registerDisabledCommands(context: vscode.ExtensionContext): void {
  const showDisabledMessage = () => void vscode.window.showInformationMessage(DISABLED_MESSAGE);
  context.subscriptions.push(
    vscode.commands.registerCommand('terminalManager.recoverWindowList', showDisabledMessage),
    vscode.commands.registerCommand('terminalManager.linkCodex', showDisabledMessage),
    vscode.commands.registerCommand('terminalManager.resumeCodex', showDisabledMessage),
    vscode.commands.registerCommand('terminalManager.saveStateNow', showDisabledMessage),
    vscode.commands.registerCommand('terminalManager.restoreStateNow', showDisabledMessage),
    vscode.commands.registerCommand('terminalManager.clearState', showDisabledMessage),
  );
}

/**
 * Written to the *workspace* settings target specifically (.vscode/settings.json),
 * never Global/User -- these settings are deliberately per-project opt-in, so a
 * command run from one workspace must never flip the default for every other
 * project you open.
 */
async function updateWorkspaceSetting(context: vscode.ExtensionContext, key: string, value: boolean, friendlyName: string): Promise<void> {
  try {
    if (vscode.workspace.workspaceFolders?.length) {
      await vscode.workspace.getConfiguration('terminalManager').update(key, value, vscode.ConfigurationTarget.Workspace);
    } else if (key === 'enabled') {
      await setEmptyWindowTracking(context, value);
    } else {
      void vscode.window.showInformationMessage('File logging requires an open folder. This window logs to the Terminal State Manager output channel.');
      return;
    }
  } catch (err) {
    void vscode.window.showErrorMessage(
      `Terminal State Manager: couldn't update "${friendlyName}" -- ${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  // activate() only reads this setting once at startup, so it doesn't take
  // effect live -- offer to reload rather than leaving the user to guess why
  // nothing changed.
  const choice = await vscode.window.showInformationMessage(
    `Terminal State Manager: ${friendlyName} ${value ? 'enabled' : 'disabled'} for this workspace. Reload the window for it to take effect.`,
    'Reload Window',
  );
  if (choice === 'Reload Window') {
    void vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/** Registered unconditionally (regardless of terminalManager.enabled) since "Enable" must work precisely while currently disabled, and vice versa. */
export function registerToggleCommands(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('terminalManager.enable', () => updateWorkspaceSetting(context, 'enabled', true, 'tracking')),
    vscode.commands.registerCommand('terminalManager.disable', () => updateWorkspaceSetting(context, 'enabled', false, 'tracking')),
    vscode.commands.registerCommand('terminalManager.enableLogging', () => updateWorkspaceSetting(context, 'debugLogging', true, 'debug logging')),
    vscode.commands.registerCommand('terminalManager.disableLogging', () => updateWorkspaceSetting(context, 'debugLogging', false, 'debug logging')),
  );
}

const SUPPRESS_ENABLE_PROMPT_KEY = 'terminalManager.suppressEnablePrompt';

/**
 * Surfaces the Enable command itself on activation rather than relying on the
 * user already knowing it exists from the README or a Command Palette
 * search. Suppression is workspace-scoped (workspaceState), not global --
 * unlike the Claude version-mismatch warning, this is specifically about
 * *this* project not being enabled, so dismissing it here shouldn't silently
 * suppress it in every other project too.
 */
export async function maybeShowEnablePrompt(context: vscode.ExtensionContext): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    return; // nothing to enable without a workspace folder to write settings into
  }
  if (context.workspaceState.get<boolean>(SUPPRESS_ENABLE_PROMPT_KEY)) {
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    'Terminal State Manager is available for this workspace but not enabled. Enable it to start tracking and restoring terminals here.',
    'Enable',
    "Don't show again",
  );
  if (choice === 'Enable') {
    await vscode.commands.executeCommand('terminalManager.enable');
  } else if (choice === "Don't show again") {
    await context.workspaceState.update(SUPPRESS_ENABLE_PROMPT_KEY, true);
  }
}

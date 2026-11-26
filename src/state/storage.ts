import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { WorkspaceTerminalState, emptyState, parseState } from './types';

export interface StateRepository {
  load(): Promise<WorkspaceTerminalState>;
  save(state: WorkspaceTerminalState): Promise<void>;
  /** The file this repository reads/writes, if resolvable right now -- used to recognize an external write to it (e.g. an editor save) as distinct from our own. */
  fileUri(): vscode.Uri | undefined;
}

class FileStateRepository implements StateRepository {
  private writes = Promise.resolve();

  constructor(private readonly uri: vscode.Uri) {}
  fileUri(): vscode.Uri {
    return this.uri;
  }

  async load(): Promise<WorkspaceTerminalState> {
    const uri = this.uri;
    await this.writes;
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return parseState(Buffer.from(bytes).toString('utf8'));
    } catch {
      return emptyState();
    }
  }

  save(state: WorkspaceTerminalState): Promise<void> {
    const uri = this.uri;
    const bytes = Buffer.from(JSON.stringify(state, null, 2), 'utf8');
    const write = this.writes.then(async () => {
      const dir = vscode.Uri.joinPath(uri, '..');
      await vscode.workspace.fs.createDirectory(dir);
      const temp = vscode.Uri.joinPath(dir, `.${randomUUID()}.tmp`);
      await vscode.workspace.fs.writeFile(temp, bytes);
      try {
        await vscode.workspace.fs.rename(temp, uri, { overwrite: true });
      } catch (error) {
        await vscode.workspace.fs.delete(temp).then(undefined, () => {});
        throw error;
      }
    });
    this.writes = write.catch(() => {});
    return write;
  }
}

function windowLists(context: vscode.ExtensionContext): vscode.Uri {
  return vscode.Uri.joinPath(context.globalStorageUri, 'window-lists');
}

export async function emptyWindowTrackingEnabled(context: vscode.ExtensionContext): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(vscode.Uri.joinPath(windowLists(context), 'enabled'));
    return true;
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') { return false; }
    throw error;
  }
}

export async function setEmptyWindowTracking(context: vscode.ExtensionContext, enabled: boolean): Promise<void> {
  const dir = windowLists(context);
  const marker = vscode.Uri.joinPath(dir, 'enabled');
  if (enabled) {
    await vscode.workspace.fs.createDirectory(dir);
    await vscode.workspace.fs.writeFile(marker, new Uint8Array());
  } else if (await emptyWindowTrackingEnabled(context)) {
    await vscode.workspace.fs.delete(marker);
  }
}

export async function createStateRepository(context: vscode.ExtensionContext): Promise<StateRepository> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    return new FileStateRepository(vscode.Uri.joinPath(folder.uri, '.vscode', 'terminal-state-manager.json'));
  }

  const directory = windowLists(context);
  const existingId = context.workspaceState.get<string>('terminalManager.windowListId');
  if (existingId) {
    return new FileStateRepository(vscode.Uri.joinPath(directory, existingId + '.json'));
  }
  // A fresh SSH connection can allocate a new empty-window ID. Seed its own
  // file from the most recent backup, retaining the source for manual recovery.
  const id = randomUUID();
  const repository = new FileStateRepository(vscode.Uri.joinPath(directory, id + '.json'));
  const [previous] = await readWindowLists(context);
  if (previous) { await repository.save(previous); }
  await context.workspaceState.update('terminalManager.windowListId', id);
  return repository;
}

async function readWindowLists(context: vscode.ExtensionContext): Promise<WorkspaceTerminalState[]> {
  const dir = windowLists(context);
  let files: [string, vscode.FileType][];
  try {
    files = await vscode.workspace.fs.readDirectory(dir);
  } catch (error) {
    if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') { throw error; }
    files = [];
  }
  const lists = await Promise.all(files.filter(([name, type]) => type === vscode.FileType.File && name.endsWith('.json'))
    .map(async ([name]) => new FileStateRepository(vscode.Uri.joinPath(dir, name)).load()));
  return lists.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

export async function selectWindowList(context: vscode.ExtensionContext): Promise<WorkspaceTerminalState | undefined> {
  const lists = await readWindowLists(context);
  const items = lists.filter(state => state.terminals.length).map(state => ({ label: state.terminals.map(t => t.name).join(', '), description: state.savedAt, state }));
  if (!items.length) {
    void vscode.window.showInformationMessage('No saved terminal lists from folderless windows were found.');
    return undefined;
  }
  return (await vscode.window.showQuickPick(items, { title: 'Recover a saved terminal list from this host' }))?.state;
}

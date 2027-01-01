import { describe, expect, it } from 'vitest';
import { computerName, folderOpenPlan, openedPlace, shellOpenPlan } from '../desk-shell.mjs';

describe('opening a folder on this computer', () => {
  it('uses Explorer on Windows and a file manager on Linux, and refuses a broken path', () => {
    expect(folderOpenPlan('win32', 'C:\\Projects\\toy')).toEqual({ command: 'explorer.exe', args: ['C:\\Projects\\toy'], method: 'Explorer' });
    expect(folderOpenPlan('linux', '/home/user/toy').command).toBe('xdg-open');
    expect(folderOpenPlan('darwin', '/Users/example/toy')).toBeNull();
    expect(folderOpenPlan('win32', 'C:\\bad\npath')).toBeNull();
    expect(computerName('win32').es).toBe('Windows');
    expect(computerName('darwin').en).toBe('Mac');
    expect(shellOpenPlan('win32', 'C:\\Projects\\toy').method).toBe('Command Prompt');
    expect(shellOpenPlan('linux', '/home/user/toy').command).toBe('x-terminal-emulator');
    expect(shellOpenPlan('win32', 'C:\\bad&path')).toBeNull();
    expect(openedPlace('Command Prompt').es).toBe('la ventana de comandos');
    expect(openedPlace('Explorer').es).toBe('el Explorador');
  });
});

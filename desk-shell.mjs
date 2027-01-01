export function folderOpenPlan(platform, targetPath) {
  const path = String(targetPath || '');
  if (!path || /[\0\r\n]/.test(path)) return null;
  if (platform === 'win32') return { command: 'explorer.exe', args: [path], method: 'Explorer' };
  if (platform === 'linux') return { command: 'xdg-open', args: [path], method: 'file manager' };
  return null;
}

export function pageOpenPlan(platform, url) {
  const target = String(url || '');
  if (!target.startsWith('https://') || /[\0\r\n]/.test(target)) return null;
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '', target], method: 'browser' };
  if (platform === 'darwin') return { command: 'open', args: [target], method: 'browser' };
  if (platform === 'linux') return { command: 'xdg-open', args: [target], method: 'browser' };
  return null;
}

export function computerName(platform) {
  if (platform === 'darwin') return { en: 'Mac', es: 'Mac' };
  if (platform === 'win32') return { en: 'Windows', es: 'Windows' };
  if (platform === 'linux') return { en: 'Linux', es: 'Linux' };
  return { en: 'this computer', es: 'esta computadora' };
}

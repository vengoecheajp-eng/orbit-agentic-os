export function folderOpenPlan(platform, targetPath) {
  const path = String(targetPath || '');
  if (!path || /[\0\r\n]/.test(path)) return null;
  if (platform === 'win32') return { command: 'explorer.exe', args: [path], method: 'Explorer' };
  if (platform === 'linux') return { command: 'xdg-open', args: [path], method: 'file manager' };
  return null;
}

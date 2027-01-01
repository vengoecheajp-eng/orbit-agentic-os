import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function createMemoryPage({ memoryDirectory, maxBytes, skillFileIdentity, sameSkillFileIdentity }) {
  const MEMORY_DIR = memoryDirectory;
  const MAX_PROJECT_MEMORY_BYTES = maxBytes;
  function unsafeProjectMemory(message) {
    const error = new Error(`Unsafe Project Brain storage: ${message}`);
    error.code = 'ORBIT_UNSAFE_PROJECT_MEMORY';
    return error;
  }
  function getProjectMemoryPath(project) {
    if (project.repoPath && existsSync(project.repoPath)) {
      const repository = realpathSync(project.repoPath);
      const repositoryStat = lstatSync(repository);
      if (!repositoryStat.isDirectory()) throw unsafeProjectMemory('the connected repository is not a directory.');
      const file = resolve(repository, 'PROJECT_MEMORY.md');
      if (dirname(file) !== repository) throw unsafeProjectMemory('the memory file escaped the repository.');
      return file;
    }
    const id = String(project.id || '');
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id)) throw unsafeProjectMemory('the project ID is not safe for local storage.');
    const boundary = realpathSync(MEMORY_DIR);
    const file = resolve(boundary, `${id}.md`);
    if (dirname(file) !== boundary) throw unsafeProjectMemory('the memory file escaped Orbit storage.');
    return file;
  }

  function readProjectMemoryFile(filePath) {
    let descriptor;
    try {
      const before = lstatSync(filePath);
      if (!before.isFile()) throw unsafeProjectMemory('PROJECT_MEMORY.md is a symlink or non-regular file.');
      descriptor = openSync(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
      const stat = fstatSync(descriptor);
      if (!stat.isFile() || !sameSkillFileIdentity(stat, skillFileIdentity(before))) throw unsafeProjectMemory('PROJECT_MEMORY.md changed or is not a regular file.');
      if (Number(stat.size) > MAX_PROJECT_MEMORY_BYTES) throw unsafeProjectMemory('PROJECT_MEMORY.md exceeds the 1 MB safety limit.');
      const bytes = readFileSync(descriptor);
      if (bytes.length > MAX_PROJECT_MEMORY_BYTES) throw unsafeProjectMemory('PROJECT_MEMORY.md exceeds the 1 MB safety limit.');
      return { content: bytes.toString('utf8'), identity: skillFileIdentity(stat), path: filePath };
    } catch (error) {
      if (error.code === 'ELOOP') throw unsafeProjectMemory('PROJECT_MEMORY.md must not be a symbolic link.');
      throw error;
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }

  return { getProjectMemoryPath, readProjectMemoryFile, unsafeProjectMemory };
}

import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

export function createProjectBrain({ unsafeProjectMemory, skillFileIdentity, sameSkillFileIdentity }) {
  function scanProjectStack(repoPath) {
    if (!repoPath || !existsSync(repoPath)) return { stack: 'Not detected', dependencies: [], scripts: {} };
    let repository;
    try {
      repository = realpathSync(repoPath);
      if (!lstatSync(repository).isDirectory()) return { stack: 'Not detected', dependencies: [], scripts: {} };
    } catch { return { stack: 'Not detected', dependencies: [], scripts: {} }; }
    const pkgPath = join(repository, 'package.json');
    let dependencies = [];
    let scripts = {};
    if (existsSync(pkgPath)) {
      let descriptor;
      try {
        const before = lstatSync(pkgPath);
        if (!before.isFile()) throw unsafeProjectMemory('package.json is a symlink or non-regular file.');
        descriptor = openSync(pkgPath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
        const stat = fstatSync(descriptor);
        if (!stat.isFile() || !sameSkillFileIdentity(stat, skillFileIdentity(before))) throw unsafeProjectMemory('package.json changed or is not a regular file.');
        if (Number(stat.size) > 2 * 1024 * 1024) throw unsafeProjectMemory('package.json exceeds the 2 MB safety limit.');
        const bytes = readFileSync(descriptor);
        if (bytes.length > 2 * 1024 * 1024) throw unsafeProjectMemory('package.json exceeds the 2 MB safety limit.');
        const pkg = JSON.parse(bytes.toString('utf8'));
        dependencies = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
        scripts = pkg.scripts || {};
      } catch (error) {
        if (error.code === 'ORBIT_UNSAFE_PROJECT_MEMORY') throw error;
        if (error.code === 'ELOOP') throw unsafeProjectMemory('package.json must not be a symbolic link.');
      }
      finally { if (descriptor !== undefined) closeSync(descriptor); }
    }
    const detectedFrameworks = [];
    if (dependencies.some(d => d.includes('react'))) detectedFrameworks.push('React');
    if (dependencies.some(d => d.includes('next'))) detectedFrameworks.push('Next.js');
    if (dependencies.some(d => d.includes('vue'))) detectedFrameworks.push('Vue');
    if (dependencies.some(d => d.includes('vite'))) detectedFrameworks.push('Vite');
    if (dependencies.some(d => d.includes('tailwind'))) detectedFrameworks.push('Tailwind CSS');
    if (dependencies.some(d => d.includes('express'))) detectedFrameworks.push('Express');
    if (dependencies.some(d => d.includes('supabase'))) detectedFrameworks.push('Supabase');
    if (dependencies.some(d => d.includes('prisma'))) detectedFrameworks.push('Prisma');
    if (dependencies.some(d => d.includes('vitest'))) detectedFrameworks.push('Vitest');
    if (dependencies.some(d => d.includes('jest'))) detectedFrameworks.push('Jest');

    return {
      stack: detectedFrameworks.length ? detectedFrameworks.join(' + ') : 'Standard Web (HTML/JS)',
      dependencies: dependencies.slice(0, 20),
      scripts
    };
  }

  function generateDefaultMemory(project) {
    const scan = scanProjectStack(project.repoPath);
    const devCmd = scan.scripts.dev ? 'npm run dev' : scan.scripts.start ? 'npm start' : 'n/a';
    const buildCmd = scan.scripts.build ? 'npm run build' : 'n/a';
    const testCmd = scan.scripts.test ? 'npm test' : 'n/a';

    return `# Project Memory: ${project.name}
Last updated: ${new Date().toISOString().slice(0, 10)}

## 1. Purpose & Target Users
${project.summary || 'Core initiative and digital product.'}
Target audience: Primary users and key stakeholders of ${project.name}.

## 2. Technical Stack & Architecture
- Frameworks: ${scan.stack}
- Repository Root: ${project.repoPath || 'Unlinked'}
- Deployment: ${project.deployedUrl || 'Vercel / Production environment'}

## 3. Dev, Test & Build Commands
- Run dev server: \`${devCmd}\`
- Run build verification: \`${buildCmd}\`
- Run tests: \`${testCmd}\`

## 4. Immutable Rules & Guardrails
- Work only on designated task branches; never push or merge directly to main.
- Never hardcode secrets, API keys, private tokens, or credentials in repository files.
- Preserve existing tests, documentation, and architecture patterns.
- Keep the user interface responsive, clean, and accessible.
- Maintain test and build integrity before concluding any task.

## 5. Approved Decisions & Completed Features
- Initial project architecture and baseline workspace initialized.
${(project.tasks || []).filter(t => t[2]).map(t => `- Completed: ${t[0]}`).join('\n')}

## 6. Known Debt & Active Goals
- Active Next Milestone: ${project.next || 'Define next milestone'}
`;
  }


  return { generateDefaultMemory, scanProjectStack };
}

export function projectDirectoryName(name) {
  const slug = String(name || 'orbit-mvp')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return slug || 'orbit-mvp';
}

export function starterWorkspaceFiles(project = {}) {
  const appTitle = JSON.stringify(project.name);
  const appSummary = JSON.stringify(project.summary || 'Your new Orbit MVP is ready for its first feature.');
  const taskList = JSON.stringify((project.tasks || []).map(task => Array.isArray(task) ? task[0] : task.title).filter(Boolean).slice(0, 4));
  return {
    '.gitignore': 'node_modules\ndist\n.env\n.env.*\n!.env.example\n.DS_Store\n',
    '.env.example': '# Add only public, non-secret client configuration here.\n# Keep real API keys in your local .env file.\n',
    'README.md': `# ${project.name}\n\nCreated locally by Orbit Idea Foundry.\n\n## Start\n\n\`npm install\`\n\`npm run dev\`\n\n## Verify\n\n\`npm run build\`\n\nSee \`PROJECT_MEMORY.md\` before assigning work to an agent.\n`,
    'package.json': JSON.stringify({
      name: projectDirectoryName(project.name),
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
      dependencies: { '@vitejs/plugin-react': '^6.1.1', vite: '^8.3.0', react: '^19.3.0', 'react-dom': '^19.3.0' }
    }, null, 2) + '\n',
    'vite.config.js': "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({ plugins: [react()] });\n",
    'index.html': '<!doctype html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Orbit MVP</title></head>\n  <body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n',
    'src/main.jsx': "import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './styles.css';\n\ncreateRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);\n",
    'src/App.jsx': `const projectName = ${appTitle};\nconst summary = ${appSummary};\nconst starterTasks = ${taskList};\n\nexport default function App() {\n  return (\n    <main className=\"app\">\n      <p className=\"eyebrow\">ORBIT MVP STARTER</p>\n      <h1>{projectName}</h1>\n      <p className=\"summary\">{summary}</p>\n      <section>\n        <h2>First milestones</h2>\n        <ol>{starterTasks.map(task => <li key={task}>{task}</li>)}</ol>\n      </section>\n      <p className=\"hint\">This starter is intentionally small. Use Orbit to delegate each milestone in an isolated branch.</p>\n    </main>\n  );\n}\n`,
    'src/styles.css': ':root { font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #17211e; background: #f6f8f7; }\n* { box-sizing: border-box; }\nbody { margin: 0; }\n.app { width: min(720px, calc(100% - 40px)); margin: 12vh auto; padding: 42px; border: 1px solid #dce7e0; border-radius: 24px; background: #fff; box-shadow: 0 24px 70px rgba(20, 42, 31, .09); }\n.eyebrow { color: #34795d; font-size: 12px; font-weight: 800; letter-spacing: .11em; }\nh1 { font-size: clamp(2.4rem, 7vw, 4.5rem); margin: .15em 0; }\n.summary { font-size: 1.1rem; line-height: 1.6; color: #4e6156; }\nsection { margin-top: 32px; padding-top: 22px; border-top: 1px solid #e5ece8; }\nli { margin: 10px 0; }\n.hint { margin-top: 30px; color: #728178; font-size: .9rem; }\n'
  };
}

export const OPEN_MODELS = Object.freeze([
  {
    id: 'llama3.2:3b',
    name: 'Llama 3.2 (3B)',
    tag: 'Small and fast',
    ram: '~2 GB',
    minRam: 8,
    job: 'small',
    desc: 'Muy rápido. Sirve para cambiar un texto, un botón o un color sin mandar nada a internet.',
    descEn: 'Very fast. Good for a text, a button, or a color, without sending anything to the internet.'
  },
  {
    id: 'qwen2.5-coder:7b',
    name: 'Qwen 2.5 Coder (7B)',
    tag: 'Code, smaller',
    ram: '~4.7 GB',
    minRam: 16,
    job: 'code',
    desc: 'Modelo abierto para escribir código y pruebas. Cabe en una computadora de 16 GB.',
    descEn: 'Open model for writing code and tests. Fits on a 16 GB computer.'
  },
  {
    id: 'qwen2.5-coder:14b',
    name: 'Qwen 2.5 Coder (14B)',
    tag: 'Code, stronger',
    ram: '~9 GB',
    minRam: 32,
    job: 'code',
    desc: 'El mismo oficio, más fuerte. Pide una computadora con bastante memoria.',
    descEn: 'The same job, stronger. It wants a computer with plenty of memory.'
  },
  {
    id: 'deepseek-r1:8b',
    name: 'DeepSeek-R1 (8B)',
    tag: 'Thinks step by step',
    ram: '~4.9 GB',
    minRam: 16,
    job: 'think',
    desc: 'Modelo abierto que piensa el problema paso a paso. No es el más rápido.',
    descEn: 'Open model that thinks through a problem one step at a time. It is not the fastest.'
  },
  {
    id: 'deepseek-r1:14b',
    name: 'DeepSeek-R1 (14B)',
    tag: 'Thinks harder',
    ram: '~9 GB',
    minRam: 32,
    job: 'think',
    desc: 'Piensa más despacio y con más cuidado. Úsalo cuando la tarea sea difícil.',
    descEn: 'Thinks more slowly and more carefully. Use it when the task is hard.'
  },
  {
    id: 'gemma2:9b',
    name: 'Gemma 2 (9B)',
    tag: 'General helper',
    ram: '~5.4 GB',
    minRam: 16,
    job: 'general',
    desc: 'Modelo abierto de Google para explicar, resumir y ayudar con el proyecto.',
    descEn: 'Google’s open model for explaining, summarizing, and helping with the project.'
  },
  {
    id: 'mistral:7b',
    name: 'Mistral (7B)',
    tag: 'General helper',
    ram: '~4.1 GB',
    minRam: 16,
    job: 'general',
    desc: 'Modelo abierto para leer el proyecto y responder en simple.',
    descEn: 'Open model for reading the project and answering in plain words.'
  }
]);

export function openModelById(id) {
  return OPEN_MODELS.find(model => model.id === id) || null;
}

export function pickOpenModel(ramGb) {
  const ram = Number(ramGb) || 0;
  const fit = OPEN_MODELS.filter(model => model.job === 'code' && ram >= model.minRam);
  return fit.at(-1) || OPEN_MODELS.find(model => model.job === 'small');
}

export function safeOpenModelName(value) {
  const name = String(value || '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,80}$/.test(name)) return '';
  return name;
}

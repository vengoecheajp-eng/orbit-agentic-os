export function generateFallbackConciergeReply(messages, lang = 'es') {
  const lastMsg = (messages[messages.length - 1]?.content || '').toLowerCase();
  const isEn = lang === 'en';

  if (/codex|chatgpt|openai/i.test(lastMsg)) {
    return isEn
      ? '⚡ **Codex (OpenAI)** is our most powerful agent for direct repository code edits. It requires an active **ChatGPT Plus ($20/mo)** or Team subscription. To link it, simply click "Terminal Sign In" above and authorize in your browser. There is zero per-token cost in Orbit!'
      : '⚡ **Codex (OpenAI)** es nuestro agente más potente para editar código directamente en repositorios. Requiere una suscripción activa a **ChatGPT Plus ($20/mes)** o Team. Para vincularlo, simplemente haz clic en el botón "Iniciar Sesión en Terminal" que tienes arriba y autoriza en tu navegador. ¡No tiene costo por token!';
  }
  if (/claude|anthropic|sonnet/i.test(lastMsg)) {
    return isEn
      ? '🟣 **Claude Code** uses Claude Sonnet by default (set `ORBIT_CLAUDE_MODEL` to change it) and is exceptional for refactoring, subtle bug hunting, and architectural auditing. It requires a **Claude Pro ($20/mo)** subscription or credits in console.anthropic.com. Click "Terminal Sign In" to connect it to your machine.'
      : '🟣 **Claude Code** usa Claude Sonnet por defecto (cambia `ORBIT_CLAUDE_MODEL` para elegir otro) y es excepcional para refactorizar código, encontrar bugs sutiles y auditar arquitectura. Requiere una suscripción a **Claude Pro ($20/mes)** o saldo en console.anthropic.com. Haz clic en "Iniciar Sesión en Terminal" para vincularlo a tu Mac.';
  }
  if (/deepseek/i.test(lastMsg)) {
    return isEn
      ? '🐳 **DeepSeek Cloud** is ideal for state-of-the-art math, logic, and deep reasoning at the world\'s lowest cost. It does not require a fixed monthly subscription; platform.deepseek.com grants free welcome credits upon signup, and then you pay pennies per usage.'
      : '🐳 **DeepSeek Cloud** es ideal si buscas el máximo poder de razonamiento matemático y lógica al costo más bajo del mundo. No requiere suscripción mensual fija; al registrarte en platform.deepseek.com te dan saldo de bienvenida gratis y luego pagas centavos por uso.';
  }
  if (/gemini|google/i.test(lastMsg)) {
    return isEn
      ? '✨ **Gemini Pro (Google AI Studio)** offers an **Official Free Tier** without any monthly cost. It is great for analyzing entire codebases with its 1M+ token context window. Just visit aistudio.google.com/app/apikey and paste your key.'
      : '✨ **Gemini Pro (Google AI Studio)** tiene un **Tier Gratuito Oficial** muy generoso sin costo mensual. Es fantástico para analizar proyectos enteros con su ventana de contexto de 1 millón de tokens. Solo ve a aistudio.google.com/app/apikey y copia tu clave.';
  }
  if (/local|gratis|free|offline|ollama/i.test(lastMsg)) {
    return isEn
      ? '🦙 The local option with **Ollama** is 100% free, private, and offline! It runs directly on your machine\'s hardware without sending code to the internet. We recommend downloading **Qwen 2.5 Coder (7B or 14B)** for coding or **DeepSeek-R1 (8B)** for reasoning.'
      : '🦙 ¡La opción local con **Ollama** es 100% gratuita y privada! Corre directamente en el chip de tu máquina sin enviar datos a internet. Te recomiendo descargar **Qwen 2.5 Coder (7B o 14B)** para programar o **DeepSeek-R1 (8B)** para razonar.';
  }
  return isEn
    ? 'Hello! 👋 I am your Orbit Setup Concierge Agent. I am here to help you select and activate the AI models that best fit your workflow. Ask me about subscriptions (ChatGPT Plus for Codex, Claude Pro for Claude), how to get free keys (Gemini), or how to stay 100% local and free with Ollama.'
    : '¡Hola! 👋 Soy tu Agente Concierge de Orbit. Estoy aquí para ayudarte a elegir y activar los modelos que mejor se adapten a tu trabajo. Puedes preguntarme sobre suscripciones (ChatGPT Plus para Codex, Claude Pro para Claude), cómo conseguir claves gratuitas (Gemini) o cómo quedarte 100% local y gratis con Ollama.';
}


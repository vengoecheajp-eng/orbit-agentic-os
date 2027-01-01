export function grokSeat(providers) {
  const grok = (Array.isArray(providers) ? providers : []).find(item => item.id === 'xai');
  if (!grok) return { ready: false, en: 'Grok is not on this list yet.', es: 'Grok todavía no está en esta lista.' };
  if (!grok.available) return { ready: false, en: 'Grok is off. Turn it on in Settings with its key, then it can join the race.', es: 'Grok está apagado. Enciéndelo en Ajustes con su llave y ya puede entrar en la carrera.' };
  return { ready: true, en: 'Grok is on. You can put it in this race.', es: 'Grok está encendido. Puedes ponerlo en esta carrera.' };
}

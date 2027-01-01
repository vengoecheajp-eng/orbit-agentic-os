export function isDirectReviewProvider(provider, isCloudPlan = () => false) {
  return provider === 'local' || provider === 'gemini' || provider === 'deepseek' || Boolean(isCloudPlan(provider));
}

export function reviewMode(value) {
  const mode = String(value || 'off');
  if (!['off', 'advisory', 'required'].includes(mode)) throw new Error('Review mode must be off, advisory, or required.');
  return mode;
}

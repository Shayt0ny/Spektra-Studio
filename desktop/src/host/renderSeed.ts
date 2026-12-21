// Keep stochastic film effects tied to the source in both renderer choices.
// Switching processors must not also draw a new grain sample for comparison.
export function renderSeed(path: string): number {
  let seed = 2166136261;
  const text = path.replaceAll('\\', '/').toLowerCase();
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 16777619);
  return seed >>> 0;
}

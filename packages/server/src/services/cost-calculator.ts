import { MODEL_PRICING, normalizeModelName, extendedContextModels, extendedContextFamilies } from '../config.js';

export function getContextLimit(model: string): number {
  if (/\[1[mM]\]/i.test(model)) return 1_000_000;

  const normalized = normalizeModelName(model);
  if (extendedContextModels.has(normalized)) return 1_000_000;

  const lower = normalized.toLowerCase();
  for (const family of extendedContextFamilies) {
    if (lower.includes(family)) return 1_000_000;
  }

  const pricing = MODEL_PRICING[normalized];
  if (pricing) return pricing.contextWindow;

  for (const [key, value] of Object.entries(MODEL_PRICING)) {
    if (normalized.includes(key) || key.includes(normalized)) return value.contextWindow;
  }
  return 200_000;
}

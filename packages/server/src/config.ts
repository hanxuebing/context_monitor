import { readFileSync } from 'fs';
import { join } from 'path';
import type { ModelConfig } from './types.js';

export const CLAUDE_HOME = process.env.CLAUDE_HOME ||
  (process.platform === 'win32'
    ? `${process.env.USERPROFILE}\\.claude`
    : `${process.env.HOME}/.claude`);

export const SERVER_PORT = parseInt(process.env.PORT || '3456');
export const WS_PORT = SERVER_PORT;

export const MODEL_PRICING: Record<string, ModelConfig> = {
  'claude-opus-4-6': {
    contextWindow: 200_000,
    maxOutput: 32_000,
  },
  'claude-sonnet-4-6': {
    contextWindow: 200_000,
    maxOutput: 16_384,
  },
  'claude-haiku-4-5-20251001': {
    contextWindow: 200_000,
    maxOutput: 8_192,
  },
  'deepseek-v4-pro': {
    contextWindow: 128_000,
    maxOutput: 8_192,
  },
  'deepseek-v4-flash': {
    contextWindow: 128_000,
    maxOutput: 8_192,
  },
  'glm-5.1': {
    contextWindow: 128_000,
    maxOutput: 4_096,
  },
};

export function normalizeModelName(model: string): string {
  const parts = model.split('/');
  const name = parts[parts.length - 1];
  return name.replace(/\[1[mM]\]$/i, '');
}

export const extendedContextModels: Set<string> = new Set();
export const extendedContextFamilies: Set<string> = new Set();

loadExtendedContextSettings();

function loadExtendedContextSettings(): void {
  try {
    const settingsPath = join(CLAUDE_HOME, 'settings.json');
    const content = readFileSync(settingsPath, 'utf-8');
    const settings = JSON.parse(content);
    const env = settings?.env;
    if (!env || typeof env !== 'object') return;

    for (const [key, value] of Object.entries(env)) {
      if (typeof value !== 'string' || !/\[1[mM]\]/i.test(value)) continue;
      const familyMatch = key.match(/^ANTHROPIC_DEFAULT_([A-Z]+)_MODEL$/);
      if (!familyMatch) continue;
      extendedContextFamilies.add(familyMatch[1].toLowerCase());
      extendedContextModels.add(normalizeModelName(value));
    }
  } catch {}
}

export function encodePath(fsPath: string): string {
  return fsPath
    .replace(/:\\/g, '--')
    .replace(/\\/g, '-')
    .replace(/\//g, '-')
    .replace(/_/g, '-');
}

export function decodePath(encoded: string): string {
  if (process.platform === 'win32') {
    return encoded.replace('--', ':\\').replace(/-/g, '\\');
  }
  return '/' + encoded.replace(/-/g, '/');
}

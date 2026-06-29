import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathExists } from '../util.js';
import type { PluginHooks } from '../types.js';

export function loadPluginHooks(pluginsDir: string): PluginHooks[] {
  return loadPluginHooksSync(pluginsDir);
}

export function loadPluginHooksSync(pluginsDir: string): PluginHooks[] {
  if (!pluginsDir) return [];
  const hooks: PluginHooks[] = [];
  try {
    if (!pathExistsSync(pluginsDir)) return [];
    const files = readdirSync(pluginsDir);
    for (const f of files) {
      if (!f.endsWith('.js') && !f.endsWith('.cjs') && !f.endsWith('.mjs')) continue;
      try {
        const full = join(pluginsDir, f);
        const mod = require(full);
        const hookObj: PluginHooks = mod.default ?? mod;
        if (hookObj && typeof hookObj === 'object') {
          hooks.push(hookObj);
        }
      } catch {
        // ignore failed plugin
      }
    }
  } catch {
    return [];
  }
  return hooks;
}

function pathExistsSync(p: string): boolean {
  try {
    require('fs').statSync(p);
    return true;
  } catch {
    return false;
  }
}

function readdirSync(p: string): string[] {
  return require('fs').readdirSync(p);
}

export { pathExists };
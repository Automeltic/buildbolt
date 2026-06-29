export interface ParsedArgs {
  command: string;
  flags: Record<string, string | boolean>;
  positional: string[];
  raw: string[];
}

export function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  let command = '';
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  let i = 0;

  while (i < args.length) {
    const a = args[i];
    if (a === '--help' || a === '-h') {
      flags.help = true;
      i++;
      continue;
    }
    if (a === '--version' || a === '-v') {
      flags.version = true;
      i++;
      continue;
    }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 2;
      } else {
        flags[key] = true;
        i++;
      }
      continue;
    }
    if (a.startsWith('-') && a.length === 2) {
      const key = a.slice(1);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = next;
        i += 2;
      } else {
        flags[key] = true;
        i++;
      }
      continue;
    }
    if (!command) {
      command = a;
    } else {
      positional.push(a);
    }
    i++;
  }

  return { command, flags, positional, raw: args };
}

export function flagString(flags: Record<string, string | boolean>, key: string, fallback: string): string {
  const v = flags[key];
  if (v === undefined || v === false) return fallback;
  if (v === true) return fallback;
  return String(v);
}

export function flagBool(flags: Record<string, string | boolean>, key: string, fallback = false): boolean {
  const v = flags[key];
  if (v === undefined) return fallback;
  if (v === true) return true;
  if (v === false) return false;
  return String(v) === 'true' || String(v) === '1' || String(v) === 'yes';
}
export function minimatchWrapper(path: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (matchPattern(path, pattern)) return true;
  }
  return false;
}

function matchPattern(path: string, pattern: string): boolean {
  const negate = pattern.startsWith('!');
  if (negate) pattern = pattern.slice(1);
  const matched = globMatch(path, pattern);
  return negate ? !matched : matched;
}

function globMatch(path: string, pattern: string): boolean {
  const regex = globToRegex(pattern);
  return regex.test(path);
}

function globToRegex(pattern: string): RegExp {
  let re = '';
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        re += '.*';
        i += 2;
      } else {
        re += '[^/]*';
        i++;
      }
    } else if (c === '?') {
      re += '[^/]';
      i++;
    } else if (c === '[') {
      let j = i + 1;
      let cls = '';
      while (j < pattern.length && pattern[j] !== ']') {
        cls += pattern[j];
        j++;
      }
      re += `[${cls}]`;
      i = j + 1;
    } else if (c === '{') {
      let j = i + 1;
      let opts = '';
      while (j < pattern.length && pattern[j] !== '}') {
        opts += pattern[j];
        j++;
      }
      const alts = opts.split(',').map((o) => escapeRegex(o)).join('|');
      re += `(?:${alts})`;
      i = j + 1;
    } else if ('.+()|^$\\'.includes(c)) {
      re += `\\${c}`;
      i++;
    } else {
      re += c;
      i++;
    }
  }
  return new RegExp(`^${re}$`);
}

function escapeRegex(s: string): string {
  return s.replace(/[.+()|^$\\]/g, '\\$&');
}
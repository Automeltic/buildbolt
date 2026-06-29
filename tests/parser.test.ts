import { describe, it, expect } from 'vitest';
import { parseArgs, flagString, flagBool } from '../src/cli/parser.js';

describe('parseArgs', () => {
  it('parses command and positional', () => {
    const a = parseArgs(['node', 'buildbolt', 'build', 'Dockerfile.prod']);
    expect(a.command).toBe('build');
    expect(a.positional).toEqual(['Dockerfile.prod']);
  });

  it('parses string flags with values', () => {
    const a = parseArgs(['node', 'buildbolt', 'build', '--tag', 'myimage:1', '--dockerfile', 'Dockerfile']);
    expect(a.flags.tag).toBe('myimage:1');
    expect(a.flags.dockerfile).toBe('Dockerfile');
  });

  it('parses boolean flags', () => {
    const a = parseArgs(['node', 'buildbolt', 'build', '--json', '--no-cache']);
    expect(a.flags.json).toBe(true);
    expect(a.flags['no-cache']).toBe(true);
  });

  it('parses short flags', () => {
    const a = parseArgs(['node', 'buildbolt', 'build', '-t', 'img:latest']);
    expect(a.flags.t).toBe('img:latest');
  });

  it('handles help and version', () => {
    expect(parseArgs(['node', 'buildbolt', '--help']).flags.help).toBe(true);
    expect(parseArgs(['node', 'buildbolt', '--version']).flags.version).toBe(true);
  });

  it('flagString returns fallback', () => {
    expect(flagString({}, 'missing', 'def')).toBe('def');
    expect(flagString({ x: 'val' }, 'x', 'def')).toBe('val');
  });

  it('flagBool returns fallback', () => {
    expect(flagBool({}, 'x', false)).toBe(false);
    expect(flagBool({ x: true }, 'x', false)).toBe(true);
  });
});
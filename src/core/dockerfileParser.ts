import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface ParsedDockerfile {
  stages: ParsedStage[];
}

export interface ParsedStage {
  name: string | null;
  baseImage: string;
  startIndex: number;
  endIndex: number;
  layers: ParsedLayer[];
}

export interface ParsedLayer {
  index: number;
  instruction: string;
  args: string;
  command: string;
  files: string[];
}

const COPY_INSTRUCTIONS = new Set(['COPY', 'ADD']);

export async function parseDockerfile(dockerfilePath: string): Promise<ParsedDockerfile> {
  const content = await readFile(dockerfilePath, 'utf8');
  return parseDockerfileContent(content);
}

export function parseDockerfileContent(content: string): ParsedDockerfile {
  const instructions = tokenizeDockerfile(content);
  const stages: ParsedStage[] = [];
  let currentStage: ParsedStage | null = null;
  let layerIndex = 0;
  let stageIndex = 0;

  for (const instr of instructions) {
    const cmd = instr.instruction.toUpperCase();
    const args = instr.args.trim();

    if (cmd === 'FROM') {
      if (currentStage) {
        currentStage.endIndex = stageIndex - 1;
        stages.push(currentStage);
      }
      const { image, name } = parseFrom(args);
      currentStage = {
        name,
        baseImage: image,
        startIndex: stageIndex,
        endIndex: stageIndex,
        layers: []
      };
      layerIndex = 0;
      stageIndex++;
    }

    if (currentStage) {
      const files = COPY_INSTRUCTIONS.has(cmd) ? extractCopyFiles(args) : [];
      const command = `${cmd} ${args}`.trim();
      currentStage.layers.push({
        index: layerIndex++,
        instruction: cmd,
        args,
        command,
        files
      });
      stageIndex++;
    }
  }

  if (currentStage) {
    currentStage.endIndex = stageIndex - 1;
    stages.push(currentStage);
  }

  if (stages.length === 0) {
    throw new Error('Dockerfile must contain at least one FROM instruction');
  }

  return { stages };
}

interface RawInstruction {
  instruction: string;
  args: string;
}

function tokenizeDockerfile(content: string): RawInstruction[] {
  const lines = content.split(/\r?\n/);
  const result: RawInstruction[] = [];
  let current: RawInstruction | null = null;
  let buffer = '';

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line || line.startsWith('#')) {
      if (current) buffer += '\n';
      continue;
    }

    const continuation = line.endsWith('\\');
    const actual = continuation ? line.slice(0, -1) : line;

    if (current) {
      buffer += (buffer ? ' ' : '') + actual.trim();
      if (!continuation) {
        const spaceIdx = buffer.indexOf(' ');
        const instr = spaceIdx === -1 ? buffer : buffer.slice(0, spaceIdx);
        const rest = spaceIdx === -1 ? '' : buffer.slice(spaceIdx + 1);
        result.push({ instruction: instr, args: rest });
        current = null;
        buffer = '';
      }
      continue;
    }

    if (continuation) {
      current = { instruction: '', args: '' };
      buffer = actual.trim();
    } else {
      const spaceIdx = actual.indexOf(' ');
      const instr = spaceIdx === -1 ? actual : actual.slice(0, spaceIdx);
      const rest = spaceIdx === -1 ? '' : actual.slice(spaceIdx + 1);
      result.push({ instruction: instr, args: rest });
    }
  }

  if (current && buffer) {
    const spaceIdx = buffer.indexOf(' ');
    const instr = spaceIdx === -1 ? buffer : buffer.slice(0, spaceIdx);
    const rest = spaceIdx === -1 ? '' : buffer.slice(spaceIdx + 1);
    result.push({ instruction: instr, args: rest });
  }

  return result;
}

function parseFrom(args: string): { image: string; name: string | null } {
  const parts = args.split(/\s+/).filter(Boolean);
  const image = parts[0] || '';
  let name: string | null = null;
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].toUpperCase() === 'AS' && parts[i + 1]) {
      name = parts[i + 1];
      break;
    }
  }
  return { image, name };
}

function extractCopyFiles(args: string): string[] {
  const parts = args.split(/\s+/).filter(Boolean);
  const files: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i].toUpperCase() === 'COPY' || parts[i].toUpperCase() === 'ADD') continue;
    if (parts[i].startsWith('--')) continue;
    if (parts[i] === '&&' || parts[i] === '||') continue;
    files.push(parts[i]);
  }
  return files;
}

export function resolveStageByIndex(parsed: ParsedDockerfile, index: number): ParsedStage | undefined {
  return parsed.stages[index];
}

export function countStages(parsed: ParsedDockerfile): number {
  return parsed.stages.length;
}

export async function loadDockerignore(contextDir: string): Promise<string[]> {
  try {
    const content = await readFile(join(contextDir, '.dockerignore'), 'utf8');
    return content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
  } catch {
    return [];
  }
}
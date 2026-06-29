import { describe, it, expect } from 'vitest';
import { parseDockerfileContent } from '../src/core/dockerfileParser.js';

describe('dockerfileParser', () => {
  it('parses single-stage Dockerfile', () => {
    const content = `
      FROM node:20-alpine
      WORKDIR /app
      COPY package.json .
      RUN npm install
      COPY . .
      CMD ["node", "index.js"]
    `;
    const parsed = parseDockerfileContent(content);
    expect(parsed.stages).toHaveLength(1);
    expect(parsed.stages[0].baseImage).toBe('node:20-alpine');
    expect(parsed.stages[0].name).toBeNull();
    expect(parsed.stages[0].layers.length).toBe(5);
    expect(parsed.stages[0].layers[0].instruction).toBe('WORKDIR');
    const copyLayer = parsed.stages[0].layers.find((l) => l.instruction === 'COPY' && l.files.length > 0);
    expect(copyLayer).toBeDefined();
    expect(copyLayer!.files).toContain('package.json');
  });

  it('parses multi-stage Dockerfile with named stages', () => {
    const content = `
      FROM node:20 AS builder
      WORKDIR /src
      COPY . .
      RUN npm run build

      FROM nginx:alpine AS runtime
      COPY --from=builder /src/dist /usr/share/nginx/html
    `;
    const parsed = parseDockerfileContent(content);
    expect(parsed.stages).toHaveLength(2);
    expect(parsed.stages[0].name).toBe('builder');
    expect(parsed.stages[1].name).toBe('runtime');
    expect(parsed.stages[0].baseImage).toBe('node:20');
    expect(parsed.stages[1].baseImage).toBe('nginx:alpine');
  });

  it('handles line continuations', () => {
    const content = `
      FROM alpine:latest
      RUN apt-get update && \\
          apt-get install -y curl && \\
          rm -rf /var/lib/apt/lists/*
    `;
    const parsed = parseDockerfileContent(content);
    expect(parsed.stages[0].layers).toHaveLength(2);
    const run = parsed.stages[0].layers.find((l) => l.instruction === 'RUN');
    expect(run).toBeDefined();
    expect(run!.args).toContain('apt-get');
    expect(run!.args).toContain('curl');
  });

  it('ignores comments and blank lines', () => {
    const content = `# comment
      FROM alpine:latest

      # another comment
      RUN echo hi
    `;
    const parsed = parseDockerfileContent(content);
    expect(parsed.stages[0].layers).toHaveLength(2);
  });

  it('throws on empty Dockerfile', () => {
    expect(() => parseDockerfileContent('')).toThrow();
  });
});
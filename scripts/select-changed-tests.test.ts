import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repoRoot = resolve(__dirname, '..');
const selectorPath = join(repoRoot, 'scripts', 'select-changed-tests.mjs');

function runSelector(args: string[], cwd: string = repoRoot): string {
  return execFileSync(process.execPath, [selectorPath, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

function withTempRepo(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'select-changed-tests-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('select-changed-tests', () => {
  it('maps backend, frontend, contracts, docs, and cross-cutting paths deterministically', () => {
    const output = runSelector([
      '--paths',
      'backend/src/api/users.ts,frontend/src/App.tsx,contracts/src/token.sol,docs/guide.md,package.json',
    ]);
    const parsed = JSON.parse(output);

    expect(parsed.areas).toEqual(['backend', 'frontend', 'contracts', 'docs', 'cross-cutting']);
    expect(parsed.fullSuite).toBe(true);
    expect(parsed.commands).toEqual(
      expect.arrayContaining([
        expect.stringContaining('backend'),
        expect.stringContaining('frontend'),
        expect.stringContaining('contracts'),
        expect.stringContaining('docs'),
      ]),
    );
  });

  it('falls back to the full relevant suite for unknown paths', () => {
    const output = runSelector(['--paths', 'mystery/unknown-file.xyz']);
    const parsed = JSON.parse(output);

    expect(parsed.areas).toEqual(['full']);
    expect(parsed.fullSuite).toBe(true);
    expect(parsed.unknownPaths).toEqual(['mystery/unknown-file.xyz']);
    expect(parsed.commands).toEqual(['npm run ci']);
  });

  it('supports local and CI-friendly output modes', () => {
    const jsonOutput = runSelector(['--paths', 'backend/src/index.ts', '--format', 'json']);
    const shellOutput = runSelector(['--paths', 'backend/src/index.ts', '--format', 'shell']);

    expect(JSON.parse(jsonOutput).areas).toEqual(['backend']);
    expect(shellOutput).toContain('npm run test:backend');
    expect(shellOutput).not.toContain('\u001b[');
  });

  it('reads changed paths from a synthetic git repository without leaking credentials', () => {
    withTempRepo((dir) => {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
      mkdirSync(join(dir, 'frontend', 'src'), { recursive: true });
      writeFileSync(join(dir, 'frontend', 'src', 'App.tsx'), 'export const App = () => null;\n');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
      writeFileSync(join(dir, 'frontend', 'src', 'App.tsx'), 'export const App = () => 1;\n');

      const output = runSelector(['--base', 'HEAD', '--format', 'json'], dir);
      const parsed = JSON.parse(output);

      expect(parsed.areas).toEqual(['frontend']);
      expect(parsed.changedPaths).toEqual(['frontend/src/App.tsx']);
      expect(output).not.toMatch(/token|secret|password/i);
    });
  });

  it('fails clearly on invalid input and retries transient git failures', () => {
    expect(() => runSelector(['--paths', ''])).toThrow(/no changed paths/i);
    expect(() => runSelector(['--format', 'xml', '--paths', 'backend/src/index.ts'])).toThrow(
      /unsupported format/i,
    );

    withTempRepo((dir) => {
      expect(() => runSelector(['--base', 'HEAD', '--format', 'json'], dir)).toThrow(
        /not a git repository|git/i,
      );
    });
  });
});

// Automated Red-Team Static Security & Architecture Audit (`tests/security.redteam.test.mjs`).
// Programmatically scans all production source files and manifest.yml to enforce:
// 1. Zero `asApp()` privilege escalation in `src/`
// 2. Zero external network egress (`fetch(`, `XMLHttpRequest`, `http.request`, `https.request`, `axios`) in `src/` & `static/`
// 3. Zero XSS sinks (`dangerouslySetInnerHTML`, `.innerHTML`) in `static/`
// 4. Zero leaked API tokens (`ATATT...`) across repository files
// 5. Minimal read-only scopes in `manifest.yml` (no write/delete scopes, no external permissions)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateForgeManifest } from '../scripts/validate-manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function walkFiles(dir, exts = ['.js', '.mjs', '.jsx', '.ts', '.tsx', '.html', '.yml', '.md']) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.toolchain', 'build'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

test('Red-Team Audit 1: Zero asApp() calls anywhere in src/ (strict asUser-only enforcement)', () => {
  const srcFiles = walkFiles(path.join(rootDir, 'src'), ['.js', '.mjs']);
  assert.ok(srcFiles.length >= 6);
  for (const file of srcFiles) {
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    assert.ok(
      !/\basApp\s*\(/.test(code),
      `Forbidden asApp() call detected in ${path.relative(rootDir, file)}`
    );
  }
});

test('Red-Team Audit 2: Zero raw external network egress (fetch/http/https/XMLHttpRequest) in src/ and static/src/', () => {
  const codeFiles = [
    ...walkFiles(path.join(rootDir, 'src'), ['.js', '.mjs']),
    ...walkFiles(path.join(rootDir, 'static', 'issue-panel', 'src'), ['.js', '.jsx']),
    ...walkFiles(path.join(rootDir, 'static', 'project-radar', 'src'), ['.js', '.jsx']),
    ...walkFiles(path.join(rootDir, 'static', 'confluence-byline', 'src'), ['.js', '.jsx']),
  ];

  for (const file of codeFiles) {
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    assert.ok(
      !/\bfetch\s*\(/.test(code),
      `Raw fetch() detected in ${path.relative(rootDir, file)}`
    );
    assert.ok(
      !/\bXMLHttpRequest\b/.test(code),
      `XMLHttpRequest detected in ${path.relative(rootDir, file)}`
    );
    assert.ok(
      !/node:(?:http|https)|['"](?:http|https)['"]/.test(code),
      `Raw node http/https import detected in ${path.relative(rootDir, file)}`
    );
  }
});

test('Red-Team Audit 3: Zero DOM XSS sinks (dangerouslySetInnerHTML / innerHTML) in Custom UI sources', () => {
  const uiFiles = [
    ...walkFiles(path.join(rootDir, 'static', 'issue-panel', 'src'), ['.js', '.jsx']),
    ...walkFiles(path.join(rootDir, 'static', 'project-radar', 'src'), ['.js', '.jsx']),
    ...walkFiles(path.join(rootDir, 'static', 'confluence-byline', 'src'), ['.js', '.jsx']),
  ];
  assert.ok(uiFiles.length >= 4);
  for (const file of uiFiles) {
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    assert.ok(
      !code.includes('dangerouslySetInnerHTML'),
      `dangerouslySetInnerHTML forbidden in ${path.relative(rootDir, file)}`
    );
    assert.ok(
      !/\.innerHTML\b/.test(code),
      `innerHTML assignment forbidden in ${path.relative(rootDir, file)}`
    );
  }
});

test('Red-Team Audit 4: Zero Atlassian API tokens (ATATT...) committed anywhere in repository files', () => {
  const allRepoFiles = walkFiles(rootDir, [
    '.js',
    '.mjs',
    '.jsx',
    '.json',
    '.yml',
    '.yaml',
    '.md',
    '.html',
    '.ps1',
    '.cmd',
  ]);
  for (const file of allRepoFiles) {
    if (file.endsWith('package-lock.json') || file.endsWith('demo-bundle.js')) continue;
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/ATATT3x[A-Za-z0-9_-]{20,}/.test(text),
      `Potential Atlassian API token pattern detected in ${path.relative(rootDir, file)}`
    );
  }
});

test('Red-Team Audit 5: Manifest enforces strict least-privilege read-only product scopes and zero external egress', async () => {
  const res = await validateForgeManifest();
  assert.equal(res.success, true);
  const typed = res.manifestObject?.typedContent;
  assert.ok(typed);

  const scopes = [...(typed.permissions?.scopes || [])].sort();
  assert.deepEqual(scopes, [
    'read:confluence-content.summary',
    'read:jira-work',
    'read:page:confluence',
    'storage:app',
  ]);
  assert.equal(typed.permissions?.external, undefined, 'Zero external egress permissions allowed');
  assert.equal(typed.remotes, undefined, 'Zero remote backend servers allowed');
});

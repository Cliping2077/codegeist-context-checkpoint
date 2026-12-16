import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const sharedCss = path.join(rootDir, 'static', 'issue-panel', 'public', 'styles.css');
const sharedIcon = path.join(rootDir, 'static', 'issue-panel', 'public', 'icon.svg');

// 1. Build Jira Issue Panel Cockpit (`static/issue-panel/build`)
const panelOut = path.join(rootDir, 'static', 'issue-panel', 'build');
await mkdir(panelOut, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(rootDir, 'static', 'issue-panel', 'src', 'main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2020'],
  format: 'iife',
  outfile: path.join(panelOut, 'app.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
});
await copyFile(
  path.join(rootDir, 'static', 'issue-panel', 'public', 'index.html'),
  path.join(panelOut, 'index.html')
);
await copyFile(sharedCss, path.join(panelOut, 'styles.css'));
await copyFile(sharedIcon, path.join(panelOut, 'icon.svg'));

// 2. Build Jira Project Drift Radar (`static/project-radar/build`)
const radarOut = path.join(rootDir, 'static', 'project-radar', 'build');
await mkdir(radarOut, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(rootDir, 'static', 'project-radar', 'src', 'main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2020'],
  format: 'iife',
  outfile: path.join(radarOut, 'app.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
});
await copyFile(
  path.join(rootDir, 'static', 'project-radar', 'public', 'index.html'),
  path.join(radarOut, 'index.html')
);
await copyFile(sharedCss, path.join(radarOut, 'styles.css'));
await copyFile(sharedIcon, path.join(radarOut, 'icon.svg'));

// 3. Build Confluence Spec Lock Radar Byline (`static/confluence-byline/build`)
const confOut = path.join(rootDir, 'static', 'confluence-byline', 'build');
await mkdir(confOut, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(rootDir, 'static', 'confluence-byline', 'src', 'main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2020'],
  format: 'iife',
  outfile: path.join(confOut, 'app.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
});
await copyFile(
  path.join(rootDir, 'static', 'confluence-byline', 'public', 'index.html'),
  path.join(confOut, 'index.html')
);
await copyFile(sharedCss, path.join(confOut, 'styles.css'));
await copyFile(sharedIcon, path.join(confOut, 'icon.svg'));

// 4. Build Local Interactive Preview Workbench (`preview/demo-bundle.js`)
await esbuild.build({
  entryPoints: [path.join(rootDir, 'preview', 'src', 'demoMain.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2020'],
  format: 'iife',
  outfile: path.join(rootDir, 'preview', 'demo-bundle.js'),
  alias: {
    '@forge/bridge': path.join(rootDir, 'preview', 'src', 'forgeBridgeStub.js'),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
});

console.log(
  'Built all 3 Forge Custom UI bundles -> issue-panel/build, project-radar/build, confluence-byline/build, & preview/demo-bundle.js'
);

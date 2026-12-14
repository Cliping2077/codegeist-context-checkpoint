import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'static', 'issue-panel', 'public');
const outDir = path.join(rootDir, 'static', 'issue-panel', 'build');

await mkdir(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'static', 'issue-panel', 'src', 'main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2020'],
  format: 'iife',
  outfile: path.join(outDir, 'app.js'),
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

for (const asset of ['index.html', 'styles.css', 'icon.svg']) {
  await copyFile(path.join(publicDir, asset), path.join(outDir, asset));
}

console.log('Custom UI bundle built successfully -> static/issue-panel/build/');

import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const { FullValidationProcessor } = require('@forge/manifest');

export async function validateForgeManifest() {
  const manifestPath = path.join(rootDir, 'manifest.yml');
  const processor = new FullValidationProcessor({});
  const result = await processor.process(manifestPath);
  return {
    success: result.success === true && (!result.errors || result.errors.length === 0),
    errors: result.errors || [],
    warnings: result.warnings || [],
    manifestObject: result.manifestObject || null,
  };
}

if (process.argv[1]?.endsWith('validate-manifest.mjs')) {
  const res = await validateForgeManifest();
  if (!res.success) {
    console.error('Forge manifest validation FAILED:', JSON.stringify(res.errors, null, 2));
    process.exit(1);
  }
  console.log('Forge manifest FullValidationProcessor PASSED (0 errors).');
}

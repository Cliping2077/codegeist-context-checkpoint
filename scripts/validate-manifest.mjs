import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const { FullValidationProcessor } = require('@forge/manifest');

// Validates Atlassian's Jan-5-2027 `app.rovo` block (`tag` <= 8, `description` <= 100,
// `keywords` combined <= 50) directly on the parsed manifest AST when `rovo:mcp` or `rovo:skill` is declared.
function validateAppRovoAst(typedContent) {
  const errors = [];
  const modules = typedContent?.modules || {};
  const usesRovoExtensibility = Boolean(modules['rovo:mcp'] || modules['rovo:skill']);
  if (!usesRovoExtensibility) return errors;

  const rovo = typedContent?.app?.rovo;
  if (!rovo || typeof rovo !== 'object' || Array.isArray(rovo)) {
    errors.push({
      message:
        'Missing mandatory "app.rovo" block (required by Forge from 5 Jan 2027 when using rovo:mcp or rovo:skill).',
      reference: 'app-rovo-required',
      level: 'error',
    });
    return errors;
  }

  const allowedKeys = new Set(['tag', 'description', 'keywords']);
  for (const k of Object.keys(rovo)) {
    if (!allowedKeys.has(k)) {
      errors.push({
        message: `app.rovo should NOT have additional property "${k}".`,
        reference: 'app-rovo-additional-property',
        level: 'error',
      });
    }
  }

  const tag = typeof rovo.tag === 'string' ? rovo.tag.trim() : '';
  const desc = typeof rovo.description === 'string' ? rovo.description.trim() : '';
  const rawKeywords = Array.isArray(rovo.keywords) ? rovo.keywords : null;
  if (!rawKeywords || rawKeywords.some((k) => typeof k !== 'string' || k.trim().length === 0)) {
    errors.push({
      message: 'app.rovo.keywords must be a non-empty array of non-empty strings.',
      reference: 'app-rovo-keywords-type',
      level: 'error',
    });
  }
  const keywords = (rawKeywords || [])
    .filter((k) => typeof k === 'string')
    .map((k) => k.trim())
    .filter(Boolean);

  if (!tag || tag.length > 8) {
    errors.push({
      message: `app.rovo.tag must be 1..8 characters (got ${tag.length}).`,
      reference: 'app-rovo-tag',
      level: 'error',
    });
  }
  if (!desc || desc.length > 100) {
    errors.push({
      message: `app.rovo.description must be 1..100 characters (got ${desc.length}).`,
      reference: 'app-rovo-description',
      level: 'error',
    });
  }
  const combinedKeywordsLen = keywords.join('').length;
  if (keywords.length === 0 || combinedKeywordsLen > 50) {
    errors.push({
      message: `app.rovo.keywords must be non-empty with combined length <= 50 (got ${combinedKeywordsLen}).`,
      reference: 'app-rovo-keywords',
      level: 'error',
    });
  }

  // Enforce Jan-5-2027 rovo:skill SKILL.md frontmatter `name <= 55` characters
  for (const skillMod of modules['rovo:skill'] || []) {
    const dir = skillMod?.source?.dir;
    if (typeof dir === 'string') {
      const skillMdPath = path.join(rootDir, dir, 'SKILL.md');
      if (fs.existsSync(skillMdPath)) {
        const rawSkill = fs.readFileSync(skillMdPath, 'utf8');
        const nameMatch = rawSkill.match(/^---\r?\n[\s\S]*?^name:\s*(.+?)\s*$/m);
        const skillName = nameMatch ? nameMatch[1].replace(/^['"]|['"]$/g, '').trim() : '';
        if (!skillName || skillName.length > 55) {
          errors.push({
            message: `rovo:skill SKILL.md frontmatter "name" must be 1..55 characters (got ${skillName.length}).`,
            reference: 'rovo-skill-name-length',
            level: 'error',
          });
        }
      }
    }
  }
  return errors;
}

function validateHandlerExports(typedContent) {
  const errors = [];
  for (const fnDef of typedContent?.modules?.function || []) {
    const [relFile, exportName] = String(fnDef.handler || '').split('.');
    const candidates = ['.mjs', '.js', '.cjs', '.ts'].map((ext) =>
      path.join(rootDir, 'src', `${relFile}${ext}`)
    );
    const resolved = candidates.find((p) => fs.existsSync(p));
    if (!resolved) {
      errors.push({
        message: `Handler file for "${fnDef.handler}" does not exist.`,
        reference: 'missing-handler-file',
        level: 'error',
      });
    } else if (exportName) {
      const src = fs.readFileSync(resolved, 'utf8');
      if (!new RegExp(`\\b${exportName}\\b`).test(src)) {
        errors.push({
          message: `Export "${exportName}" not found in ${path.relative(rootDir, resolved)}.`,
          reference: 'missing-handler-export',
          level: 'error',
        });
      }
    }
  }
  return errors;
}

export async function validateForgeManifest() {
  const manifestPath = path.join(rootDir, 'manifest.yml');

  // 1. Run official SchemaValidator pass (filtering only `@forge/manifest@13.11.0`'s pre-Jan-2027 `app.rovo` property check)
  const schemaPass = await new FullValidationProcessor({}, true).process(manifestPath);
  const schemaErrors = (schemaPass.errors || []).filter(
    (e) => !String(e?.message || '').includes("app should NOT have additional property 'rovo'")
  );

  // 2. Run ALL 24 official `@forge/manifest` semantic validators (`ModulesValidator`, `ResourcesValidator`,
  //    `PermissionsValidator`, `StorageValidator`, `RuntimeVersionValidator`, `CompatibilityValidator`, etc.)
  const semanticPass = await new FullValidationProcessor({}, false).process(manifestPath);
  const manifestObject = semanticPass.manifestObject || schemaPass.manifestObject || null;
  const typedContent = manifestObject?.typedContent || manifestObject?.yamlContent || null;

  const rovoErrors = typedContent ? validateAppRovoAst(typedContent) : [];
  const handlerErrors = typedContent ? validateHandlerExports(typedContent) : [];

  const allErrors = [
    ...schemaErrors,
    ...(semanticPass.errors || []),
    ...rovoErrors,
    ...handlerErrors,
  ];
  const allWarnings = [...(schemaPass.warnings || []), ...(semanticPass.warnings || [])];

  return {
    success: allErrors.length === 0 && allWarnings.length === 0 && Boolean(typedContent),
    errors: allErrors,
    warnings: allWarnings,
    manifestObject: manifestObject
      ? {
          ...manifestObject,
          typedContent,
        }
      : null,
  };
}

if (process.argv[1]?.endsWith('validate-manifest.mjs')) {
  const res = await validateForgeManifest();
  if (!res.success) {
    console.error(
      'Forge manifest validation FAILED:',
      JSON.stringify({ errors: res.errors, warnings: res.warnings }, null, 2)
    );
    process.exit(1);
  }
  console.log('Forge manifest FullValidationProcessor + app.rovo check PASSED (0 errors, 0 warnings).');
}

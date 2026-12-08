import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'manifest.yml');
const manifestText = fs.readFileSync(manifestPath, 'utf8');
const indexText = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');

const errors = [];

const mcpNameMatch = manifestText.match(/rovo:mcp:[\s\S]*?^\s*name:\s*([^\n]+)/m);
if (!mcpNameMatch) {
  errors.push('Missing rovo:mcp module name');
} else {
  const name = mcpNameMatch[1].trim().replace(/^["']|["']$/g, '');
  if (name.length > 30) errors.push(`rovo:mcp name "${name}" exceeds 30 characters (${name.length}).`);
}

const handlerMatches = [...manifestText.matchAll(/handler:\s*index\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
for (const h of handlerMatches) {
  const exportRx = new RegExp(`export\\s+(?:async\\s+function|const)\\s+${h}\\b`);
  if (!exportRx.test(indexText)) {
    errors.push(`Manifest handler "index.${h}" is not exported from src/index.js`);
  }
}

for (const requiredModule of ['jira:issuePanel:', 'rovo:mcp:', 'rovo:agent:', 'action:', 'storage:app']) {
  if (!manifestText.includes(requiredModule)) {
    errors.push(`Missing required manifest declaration: ${requiredModule}`);
  }
}

// Run official @forge/manifest schema validation when installed
let officialChecked = false;
try {
  const require = createRequire(import.meta.url);
  const { validate } = require('@forge/manifest');
  const res = await validate(manifestPath);
  officialChecked = true;
  if (!res.success) {
    for (const err of (res.errors || [])) {
      errors.push(`@forge/manifest [${err.level}] line ${err.line}: ${err.message}`);
    }
  }
} catch {
  // Fallback cleanly in zero-install CI environments
}

if (errors.length > 0) {
  console.error('Manifest validation FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(
  `Manifest validation PASSED (${handlerMatches.length} handlers verified` +
  (officialChecked ? ', official @forge/manifest schema 0 errors).' : ').')
);

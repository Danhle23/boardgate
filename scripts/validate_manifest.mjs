import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestText = fs.readFileSync(path.join(root, 'manifest.yml'), 'utf8');
const indexText = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');

const errors = [];

const tagMatch = manifestText.match(/^\s*tag:\s*([^\n#]+)/m);
if (!tagMatch) {
  errors.push('Missing app.rovo.tag in manifest.yml');
} else {
  const tag = tagMatch[1].trim().replace(/^["']|["']$/g, '');
  if (tag.length > 8) errors.push(`app.rovo.tag "${tag}" exceeds 8-character Forge limit (${tag.length}).`);
}

const rovoDescMatch = manifestText.match(/rovo:\s*\n[\s\S]*?^\s*description:\s*([^\n]+)/m);
if (!rovoDescMatch) {
  errors.push('Missing app.rovo.description in manifest.yml');
} else {
  const desc = rovoDescMatch[1].trim().replace(/^["']|["']$/g, '');
  if (desc.length > 100) errors.push(`app.rovo.description exceeds 100 characters (${desc.length}).`);
}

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

if (errors.length > 0) {
  console.error('Manifest validation FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`Manifest validation PASSED (${handlerMatches.length} handlers verified against src/index.js).`);

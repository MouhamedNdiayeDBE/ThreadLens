import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lockPath = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockPath)) {
  console.error('package-lock.json absent. Exécute npm install --package-lock-only depuis un poste connecté.');
  process.exit(2);
}
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const rootLock = lock.packages?.[''];
if (!rootLock) {
  console.error('La racine packages[""] manque dans package-lock.json. Régénère le lockfile.');
  process.exit(2);
}
const mismatches = [];
for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  const expected = pkg[group] || {};
  const actual = rootLock[group] || {};
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const name of keys) {
    if (expected[name] !== actual[name]) {
      mismatches.push(`${group}.${name}: package.json=${expected[name] ?? '<absent>'}, lock=${actual[name] ?? '<absent>'}`);
    }
  }
}
if (mismatches.length) {
  console.error('Lockfile incomplet ou obsolète :');
  for (const item of mismatches) console.error(` - ${item}`);
  console.error('Sur un poste connecté, exécute npm install --package-lock-only, vérifie le diff, puis npm ci.');
  process.exit(2);
}
console.log(`Lockfile cohérent avec package.json (${lock.lockfileVersion ?? 'version inconnue'}).`);

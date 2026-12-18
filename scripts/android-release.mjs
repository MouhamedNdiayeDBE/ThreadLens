import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = ['THREADLENS_KEYSTORE_PATH', 'THREADLENS_KEYSTORE_PASSWORD', 'THREADLENS_KEY_ALIAS', 'THREADLENS_KEY_PASSWORD'];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Variables de signature manquantes : ${missing.join(', ')}`);
  process.exit(2);
}
if (!fs.existsSync(process.env.THREADLENS_KEYSTORE_PATH)) {
  console.error('Le fichier keystore indiqué par THREADLENS_KEYSTORE_PATH est introuvable.');
  process.exit(2);
}

const isWindows = process.platform === 'win32';
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: process.env, shell: isWindows });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(isWindows ? 'node.exe' : 'node', ['scripts/verify-lockfile.mjs']);
process.env.VITE_METADATA_API_BASE_URL ||= 'https://threadlens.scholasync.com';
run(isWindows ? 'npm.cmd' : 'npm', ['run', 'build']);
run(isWindows ? 'npm.cmd' : 'npm', ['run', 'android:setup']);
run(isWindows ? 'npx.cmd' : 'npx', ['cap', 'sync', 'android']);

const wrapper = path.join(root, 'android', isWindows ? 'gradlew.bat' : 'gradlew');
if (!fs.existsSync(wrapper)) {
  console.error('Gradle Wrapper absent : Android Gradle n’a pas été généré correctement.');
  process.exit(2);
}
if (isWindows) {
  run('cmd.exe', ['/d', '/s', '/c', 'gradlew.bat assembleRelease bundleRelease'], path.join(root, 'android'));
} else {
  fs.chmodSync(wrapper, 0o755);
  run(wrapper, ['assembleRelease', 'bundleRelease'], path.join(root, 'android'));
}

console.log('Build Android Release terminé. Les sorties sont dans android/app/build/outputs/.');

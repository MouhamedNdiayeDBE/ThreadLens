import { spawnSync } from 'node:child_process';
import process from 'node:process';

process.env.VITE_METADATA_API_BASE_URL ||= 'https://threadlens.scholasync.com';
const isWindows = process.platform === 'win32';
const command = isWindows ? 'npm.cmd' : 'npm';
const result = spawnSync(command, ['run', 'build'], { stdio: 'inherit', env: process.env, shell: isWindows });
if (result.status !== 0) process.exit(result.status ?? 1);

// Copies the Noto emoji pictures (the same set Hearth uses) from the emoji-datasource-google package into public/emoji/google/64.
// Runs before dev and build, so the pictures never sit in the repository.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'emoji-datasource-google', 'img', 'google', '64');
const to = join(root, 'public', 'emoji', 'google', '64');
if (!existsSync(from)) throw new Error('emoji-datasource-google is not installed: run npm install');
mkdirSync(to, { recursive: true });
if (readdirSync(to).length < readdirSync(from).length) cpSync(from, to, { recursive: true });
console.log(`emoji: ${readdirSync(to).length} pictures in public/emoji/google/64`);

#!/usr/bin/env node
/**
 * The AI kit inside the plugin. The skill is a copy of `packages/ai-kit/kit` of the Migratiq repo and
 * lives here in kit/, as files a person can read and compare. The plugin is one script with no build
 * step, so the same text is also written into plugins/index.js, between the two `kit:` lines.
 *
 *   node scripts/kit.mjs                    writes kit/ into plugins/index.js
 *   node scripts/kit.mjs <path to the kit>  first copies the skill from Migratiq into kit/
 *
 * A test fails when kit/ and the script differ, so a change in kit/ without this command is caught.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const KIT = join(ROOT, 'kit');
const SCRIPT = join(ROOT, 'plugins', 'index.js');

/** The files of the skill, as `KIT_FILES` in packages/ai-kit/src/kit.ts of Migratiq lists them. */
export const KIT_FILES = ['SKILL.md', 'references/mapping.md', 'references/contentful.md', 'references/payload.md', 'references/mobile.md'];

const START = '// kit:start';
const END = '// kit:end';

/** Line ends as in the archive the user gets, whatever the checkout on this machine made of them. */
const lf = (text) => text.replace(/\r\n/g, '\n');

/** The lines between the two markers, for the files now in kit/. */
export async function kitBlock() {
  const lines = ['  const KIT_FILES = {'];
  for (const file of KIT_FILES) {
    const text = lf(await readFile(join(KIT, file), 'utf8'));
    lines.push(`    ${JSON.stringify(file)}: ${JSON.stringify(text)},`);
  }
  lines.push('  };');
  return lines.join('\n');
}

/** What the script holds between the markers now, with `\n` line ends. Null when a marker is missing. */
export async function scriptBlock() {
  const text = lf(await readFile(SCRIPT, 'utf8'));
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (from < 0 || to < from) return null;
  return text.slice(text.indexOf('\n', from) + 1, text.lastIndexOf('\n', to));
}

async function copyFrom(source) {
  for (const file of KIT_FILES) {
    const target = join(KIT, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, lf(await readFile(join(source, file), 'utf8')));
  }
}

async function write() {
  const text = await readFile(SCRIPT, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (from < 0 || to < from) throw new Error(`plugins/index.js has no "${START}" and "${END}" lines`);
  const head = text.slice(0, text.indexOf('\n', from) + 1);
  const tail = text.slice(text.lastIndexOf('\n', to) - (eol.length - 1));
  await writeFile(SCRIPT, `${head}${(await kitBlock()).split('\n').join(eol)}${tail}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = process.argv[2];
  if (source) await copyFrom(resolve(source));
  await write();
  console.log(`${source ? 'Copied the skill into kit/ and wrote' : 'Wrote'} ${KIT_FILES.length} files into plugins/index.js`);
}

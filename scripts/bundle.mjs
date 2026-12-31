/**
 * Puts the modules of the plugin into the one script the panel loads. Used by the build, by the local
 * server and by a test, so all three get the same script.
 */
import { build } from 'esbuild';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/** The text of the script, made from plugins/index.js and everything it imports. Writes nothing. */
export async function bundle() {
  const result = await build({
    entryPoints: [join(ROOT, 'plugins', 'index.js')],
    bundle: true,
    // One script that runs when the panel loads it and leaves no names behind
    format: 'iife',
    // Modules are always strict, a plain script is not, so the script says it
    banner: { js: '"use strict";' },
    // The style sheet goes in as text; plugins/index.js adds it to the page
    loader: { '.css': 'text' },
    // Not minified: a release stays a script a person can read
    minify: false,
    logLevel: 'warning',
    write: false,
  });
  return result.outputFiles[0].text;
}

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
    // One function that runs when the panel loads the script and leaves no names behind. The panel runs
    // the script inside `with (window) { … }`, where "use strict" at the top of a script does nothing,
    // so the function that says it is written here, as the one-file plugin had it.
    format: 'esm',
    banner: { js: "(function () {\n'use strict';" },
    footer: { js: '})();' },
    // The style sheet goes in as text; plugins/index.js adds it to the page
    loader: { '.css': 'text' },
    // Not minified: a release stays a script a person can read
    minify: false,
    logLevel: 'warning',
    write: false,
  });
  return result.outputFiles[0].text;
}

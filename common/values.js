/**
 * Values read from the plugin settings. Anyone who can edit the Space can change the settings, so nothing
 * from them is trusted: a text is cut to a length, a number must be a count, a link must be https.
 */

export const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
export const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
export const list = (value) => (Array.isArray(value) ? value : []);

/** Settings can be changed by anyone who can edit the Space, so a link must be plain https. */
export function safeUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

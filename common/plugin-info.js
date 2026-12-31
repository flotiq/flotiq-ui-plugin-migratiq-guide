import manifest from '../plugin-manifest.json' with { type: 'json' };

const { id, name, description, version, permissions } = manifest;

/**
 * What the panel gets about the plugin when it registers. It comes from plugin-manifest.json,
 * so the ID, the version and the permissions are written in one place.
 */
export const PLUGIN = { id, name, description, version, permissions };

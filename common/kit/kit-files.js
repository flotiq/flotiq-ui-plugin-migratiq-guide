/**
 * The files of the AI kit: the skill kept in this plugin and the mapping.json of the migration.
 */
import { KIT_FILES } from './skill.js';

/** Folder the user unpacks the kit to; the prompt in step 2 names it. */
export const KIT_FOLDER = 'migratiq-kit';
export const MAPPING_FILE = 'mapping.json';
/** The version of mapping.json the skill describes. Another one is not packed. */
export const MAPPING_VERSION = 1;

/** mapping.json as Migratiq gives it for download. */
export const mappingText = (mapping) => `${JSON.stringify(mapping, null, 2)}\n`;

/** The files of the archive: unpacked at the root of a project they give migratiq-kit/SKILL.md and the rest. */
export const kitFiles = (mapping) => [
  ...Object.entries(KIT_FILES).map(([name, data]) => ({ name: `${KIT_FOLDER}/${name}`, data })),
  { name: `${KIT_FOLDER}/${MAPPING_FILE}`, data: mappingText(mapping) },
];

/**
 * How one migrated item is named in the progress and where it is edited in the panel.
 */

/** A part of an address or of a tick. IDs come from the settings, so one that cannot be encoded gives nothing. */
function part(text) {
  try {
    return encodeURIComponent(text);
  } catch {
    return '';
  }
}

/** An entry goes with its type, and the group of a type is named after it. */
export const typeOf = (groupId) => (groupId.startsWith('type:') ? groupId.slice('type:'.length) : '');

/**
 * The tick of one item, the same text as in the guide in Migratiq (`guideItemOf` there). Two types can
 * have an entry with the same ID, as in Payload, so the type of an entry is a part of it.
 */
export const tickOf = (kind, typeId, sourceId) => `item:${kind}:${part(kind === 'entry' ? typeId : '')}:${part(sourceId)}`;

/**
 * The page of the panel where an object is edited. The plugin runs inside the panel, whose address has
 * the short name of the Space (/s/<name>/…), so the link stays in the Space the user is looking at.
 * Without that name `__default` opens the Space used last. Empty when the settings don't say where it is.
 */
export function editLink(type, id) {
  const [typeName, objectId] = [part(type), part(id)];
  if (!typeName || !objectId) return '';
  const found = typeof location === 'object' && location ? /^\/s\/([^/]+)\//.exec(`${location.pathname}/`) : null;
  return `/s/${found ? found[1] : '__default'}/content-type-objects/edit/${typeName}/${objectId}`;
}

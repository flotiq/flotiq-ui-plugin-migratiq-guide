/**
 * Numbers in the texts of the guide.
 */

export const number = (value) => Number(value).toLocaleString('en-US');
export const plural = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;

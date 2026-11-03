/** Fills {placeholders} in an English template. */
export type Params = Record<string, string | number>;
export const fill = (tpl: string, p: Params = {}) => tpl.replace(/\{(\w+)\}/g, (_, k) => (Object.prototype.hasOwnProperty.call(p, k) ? String(p[k]) : `{${k}}`));

/** Cuts a long label to `max` characters with an ellipsis; the full text belongs in a title attribute. */
export const truncate = (s: string, max = 32): string => (s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`);

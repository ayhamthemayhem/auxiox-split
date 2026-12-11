import en from './en.json';

type Dict = typeof en;
type Leaf<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaf<T[K], `${P}${K}.`>;
}[keyof T & string];
export type MessageKey = Leaf<Dict>;

const lookup = (key: string): string | undefined =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en) as
    | string
    | undefined;

/**
 * All UI strings live in en.json (i18n-ready). `{name}` placeholders are
 * interpolated; `{count|one|other}` picks a plural form.
 */
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const template = lookup(key);
  if (template === undefined) {
    if (import.meta.env.DEV) console.warn(`[i18n] missing key ${key}`);
    return key;
  }
  return template.replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, name: string, one?: string, other?: string) => {
    const value = vars[name];
    if (one !== undefined) return Number(value) === 1 ? one : (other ?? one);
    return value === undefined ? `{${name}}` : String(value);
  });
}

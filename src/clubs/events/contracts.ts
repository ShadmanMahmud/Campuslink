// Small response validators: unknown server fields are not copied into UI state.
export type Parser<T> = (value: unknown) => T
export type Parsed<P> = P extends Parser<infer T> ? T : never
export function invalid(): never { throw Object.assign(new Error('Unexpected Event API response.'), { code: 'EVENT_CONTRACT' }) }
export const text: Parser<string> = value => typeof value === 'string' ? value : invalid()
export const boolean: Parser<boolean> = value => typeof value === 'boolean' ? value : invalid()
export const number: Parser<number> = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return invalid()
  const result = Number(value)
  return Number.isFinite(result) && result >= 0 ? result : invalid()
}
export const integer: Parser<number> = value => { const n = number(value); return Number.isSafeInteger(n) ? n : invalid() }
export const version: Parser<number> = value => { const n = integer(value); return n > 0 ? n : invalid() }
export const timestamp: Parser<string> = value => {
  const s = text(value)
  return /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)) ? s : invalid()
}
export function oneOf<const T extends readonly string[]>(...values: T): Parser<T[number]> {
  return value => typeof value === 'string' && values.includes(value) ? value as T[number] : invalid()
}
export function nullable<T>(parse: Parser<T>): Parser<T | null> { return value => value === null ? null : parse(value) }
export function optional<T>(parse: Parser<T>): Parser<T | undefined> { return value => value === undefined ? undefined : parse(value) }
export function array<T>(parse: Parser<T>): Parser<T[]> {
  return value => Array.isArray(value) ? value.map(parse) : invalid()
}
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : invalid()
}
export function object<S extends Record<string, Parser<unknown>>>(shape: S): Parser<{ [K in keyof S]: Parsed<S[K]> }> {
  return value => {
    const source = record(value)
    return Object.fromEntries(Object.entries(shape).map(([key, parse]) => [key, parse(source[key])])) as { [K in keyof S]: Parsed<S[K]> }
  }
}
export type EntityId<K extends string> = string & { readonly entity: K }
export function id<K extends string>(_kind: K): Parser<EntityId<K>> {
  return value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() as EntityId<K> : invalid()
}

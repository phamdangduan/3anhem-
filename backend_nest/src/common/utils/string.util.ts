/**
 * Escape special regular expression characters before constructing a MongoDB `$regex` filter.
 * Prevents ReDoS and unintended regex metacharacter behavior on user search terms.
 */
export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Convert Vietnamese and Unicode text to URL-friendly lowercase kebab-case slug,
 * matching Laravel `Str::slug` conventions cleanly.
 */
export function slugify(input: string): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || 'item';
}

/**
 * Parse boolean-like query parameters consistently with Laravel `FILTER_VALIDATE_BOOLEAN`.
 */
export function parseQueryBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const str = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(str)) return true;
  if (['0', 'false', 'no', 'off'].includes(str)) return false;
  return undefined;
}

/**
 * Resolve stored `/images/...` media paths safely against optional `APP_URL`,
 * leaving absolute `http(s)://` URLs and empty values untouched.
 */
export function resolveMediaUrl(value: string | null | undefined, appUrl = ''): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  const cleanBase = appUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) {
    return value;
  }
  return value.startsWith('/') ? `${cleanBase}${value}` : `${cleanBase}/${value}`;
}

export function toIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}


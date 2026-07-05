const LONG_DASH_PATTERN = /[\u2013\u2014\u2015]/g;

/** Replace em/en dashes with ASCII hyphen to reduce obvious AI formatting. */
export function normalizeAiDashes(text: string): string {
  return text.replace(LONG_DASH_PATTERN, '-');
}

export function normalizeAiDashesDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return normalizeAiDashes(value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeAiDashesDeep(item)) as T;
  }

  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = normalizeAiDashesDeep(val);
    }
    return result as T;
  }

  return value;
}

export const DEFAULT_JOB_SITES = ['HiringCafe', 'Indeed'] as const;
export const OTHER_JOB_SITE = 'Other';

export function normalizeJobSiteKey(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function buildJobSiteOptions(customJobSites: string[] = []): string[] {
  const options: string[] = [...DEFAULT_JOB_SITES];

  for (const site of customJobSites) {
    const trimmed = String(site || '').trim();
    if (!trimmed || trimmed === OTHER_JOB_SITE) continue;
    const exists = options.some((option) => normalizeJobSiteKey(option) === normalizeJobSiteKey(trimmed));
    if (!exists) {
      options.push(trimmed);
    }
  }

  options.push(OTHER_JOB_SITE);
  return options;
}

export function findJobSiteInOptions(name: string, options: string[]): string | null {
  const key = normalizeJobSiteKey(name);
  if (!key) return null;

  for (const option of options) {
    if (option === OTHER_JOB_SITE) continue;
    if (normalizeJobSiteKey(option) === key) {
      return option;
    }
  }

  return null;
}

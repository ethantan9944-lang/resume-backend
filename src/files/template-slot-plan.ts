/** Max indexed slots per section (experience, skill categories). */
export const MAX_TEMPLATE_SLOTS = 10;

export type RoleMode = 'placeholder' | 'static';

export interface ExperienceSlot {
  index: number;
  experienceKey: string;
  roleMode: RoleMode;
  roleKey?: string;
  staticRoleTitle?: string;
  staticRoleContext?: string;
}

export interface SkillSlot {
  index: number;
  categoryKey: string;
  skillsKey: string;
}

export interface TemplateSlotPlan {
  placeholders: string[];
  placeholderKeys: Set<string>;
  hasHeadline: boolean;
  hasSummary: boolean;
  experienceSlots: ExperienceSlot[];
  skillSlots: SkillSlot[];
  warnings: string[];
}

const PLACEHOLDER_REGEX = /\[\[\w+\]\]/g;
const INDEXED_KEY_REGEX =
  /^(role|experience|skill_category|skills)_(\d+)$/;

export function stripPlaceholderBrackets(placeholder: string): string {
  return placeholder.replace(/^\[\[/, '').replace(/\]\]$/, '');
}

export function extractPlaceholders(templateText: string): string[] {
  const placeholders: string[] = [];
  const regex = new RegExp(PLACEHOLDER_REGEX.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(templateText)) !== null) {
    if (!placeholders.includes(match[0])) {
      placeholders.push(match[0]);
    }
  }
  return placeholders;
}

function parseIndexedKey(key: string): { kind: string; index: number } | null {
  const m = key.match(INDEXED_KEY_REGEX);
  if (!m) return null;
  return { kind: m[1], index: parseInt(m[2], 10) };
}

function extractStaticRoleContext(
  templateText: string,
  experienceIndex: number,
): { title?: string; context?: string } {
  const marker = `[[experience_${experienceIndex}]]`;
  const pos = templateText.indexOf(marker);
  if (pos === -1) return {};

  const before = templateText.slice(0, pos);
  const lines = before.split(/\r?\n/);

  const contentLines: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^\[\[experience_\d+\]\]$/.test(line)) break;
    if (/^\[\[\w+\]\]$/.test(line)) continue;
    contentLines.unshift(line);
    if (contentLines.length >= 2) break;
  }

  if (contentLines.length === 0) return {};
  if (contentLines.length === 1) return { title: contentLines[0] };
  return { title: contentLines[0], context: contentLines[1] };
}

export function buildTemplateSlotPlan(templateText: string): TemplateSlotPlan {
  const placeholders = extractPlaceholders(templateText);
  const placeholderKeys = new Set(
    placeholders.map(stripPlaceholderBrackets),
  );
  const warnings: string[] = [];

  const hasHeadline = placeholderKeys.has('headline');
  const hasSummary = placeholderKeys.has('summary');

  const experienceIndices = new Set<number>();
  const rolePlaceholderIndices = new Set<number>();
  const skillCategoryIndices = new Set<number>();
  const skillsIndices = new Set<number>();

  for (const key of placeholderKeys) {
    const parsed = parseIndexedKey(key);
    if (!parsed) continue;
    if (parsed.index < 1 || parsed.index > MAX_TEMPLATE_SLOTS) {
      warnings.push(
        `Placeholder [[${key}]] index ${parsed.index} exceeds max ${MAX_TEMPLATE_SLOTS}`,
      );
      continue;
    }
    switch (parsed.kind) {
      case 'experience':
        experienceIndices.add(parsed.index);
        break;
      case 'role':
        rolePlaceholderIndices.add(parsed.index);
        break;
      case 'skill_category':
        skillCategoryIndices.add(parsed.index);
        break;
      case 'skills':
        skillsIndices.add(parsed.index);
        break;
    }
  }

  for (const i of skillCategoryIndices) {
    if (!skillsIndices.has(i)) {
      warnings.push(
        `[[skill_category_${i}]] requires matching [[skills_${i}]] in the template`,
      );
    }
  }
  for (const i of skillsIndices) {
    if (!skillCategoryIndices.has(i)) {
      warnings.push(
        `[[skills_${i}]] requires matching [[skill_category_${i}]] in the template`,
      );
    }
  }

  const experienceSlots: ExperienceSlot[] = [...experienceIndices]
    .sort((a, b) => a - b)
    .map((index) => {
      const experienceKey = `experience_${index}`;
      const roleKey = `role_${index}`;
      if (rolePlaceholderIndices.has(index)) {
        return {
          index,
          experienceKey,
          roleMode: 'placeholder' as RoleMode,
          roleKey,
        };
      }
      const staticCtx = extractStaticRoleContext(templateText, index);
      return {
        index,
        experienceKey,
        roleMode: 'static' as RoleMode,
        staticRoleTitle: staticCtx.title,
        staticRoleContext: staticCtx.context,
      };
    });

  const skillIndices = [...skillCategoryIndices]
    .filter((i) => skillsIndices.has(i))
    .sort((a, b) => a - b);

  const skillSlots: SkillSlot[] = skillIndices.map((index) => ({
    index,
    categoryKey: `skill_category_${index}`,
    skillsKey: `skills_${index}`,
  }));

  return {
    placeholders,
    placeholderKeys,
    hasHeadline,
    hasSummary,
    experienceSlots,
    skillSlots,
    warnings,
  };
}

export function assertValidTemplateSlotPlan(plan: TemplateSlotPlan): void {
  const errors: string[] = [];

  for (const warning of plan.warnings) {
    if (warning.includes('requires matching')) {
      errors.push(warning);
    }
  }

  if (plan.experienceSlots.length === 0) {
    errors.push(
      'Template must include at least one [[experience_N]] placeholder (e.g. [[experience_1]])',
    );
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
}

function hasType1ExperienceContent(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.some((s) => typeof s === 'string' && s.trim().length > 0)
  );
}

function hasType2ExperienceContent(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const block = value as Record<string, unknown>;
  const tech =
    typeof block.technologiesUsed === 'string' ? block.technologiesUsed.trim() : '';
  const achievements = Array.isArray(block.keyAchievements)
    ? block.keyAchievements.filter(
        (s) => typeof s === 'string' && s.trim().length > 0,
      )
    : [];
  const roleLines = Array.isArray(block.role)
    ? block.role.filter((s) => typeof s === 'string' && s.trim().length > 0)
    : [];
  return tech.length > 0 || achievements.length > 0 || roleLines.length > 0;
}

export function validateTailoredResumeData(
  data: Record<string, any>,
  plan: TemplateSlotPlan,
  resumeExperienceType: 1 | 2,
): string[] {
  const errors: string[] = [];

  if (plan.hasHeadline && !String(data.headline ?? '').trim()) {
    errors.push('headline is empty or missing');
  }
  if (plan.hasSummary && !String(data.summary ?? '').trim()) {
    errors.push('summary is empty or missing');
  }

  for (const slot of plan.experienceSlots) {
    const exp = data.experiences?.[slot.experienceKey];
    const hasContent =
      resumeExperienceType === 1
        ? hasType1ExperienceContent(exp)
        : hasType2ExperienceContent(exp);

    if (!hasContent) {
      errors.push(`${slot.experienceKey} is empty or missing`);
    }

    if (slot.roleMode === 'placeholder' && slot.roleKey) {
      const roleVal = data.roles?.[slot.roleKey];
      if (!String(roleVal ?? '').trim()) {
        errors.push(`${slot.roleKey} is empty or missing`);
      }
    }
  }

  for (const slot of plan.skillSlots) {
    const cat = data.skill_categories?.[slot.categoryKey];
    const skills = data.skills?.[slot.skillsKey];
    if (!String(cat ?? '').trim()) {
      errors.push(`${slot.categoryKey} is empty or missing`);
    }
    if (!String(skills ?? '').trim()) {
      errors.push(`${slot.skillsKey} is empty or missing`);
    }
  }

  return errors;
}

export interface TemplateDataFormatters {
  formatExperience: (value: unknown) => string;
}

/** Build docxtemplater data — only keys present in the template. */
export function buildTemplateDataFromTailored(
  tailoredData: Record<string, any>,
  plan: TemplateSlotPlan,
  formatters: TemplateDataFormatters,
): Record<string, string> {
  const templateData: Record<string, string> = {};
  const setIfInTemplate = (key: string, value: string) => {
    if (plan.placeholderKeys.has(key) && value) {
      templateData[key] = value;
    }
  };

  if (plan.hasHeadline && tailoredData.headline) {
    setIfInTemplate('headline', String(tailoredData.headline));
  }
  if (plan.hasSummary && tailoredData.summary) {
    setIfInTemplate('summary', String(tailoredData.summary));
  }

  for (const slot of plan.experienceSlots) {
    if (slot.roleMode === 'placeholder' && slot.roleKey) {
      const roleVal = tailoredData.roles?.[slot.roleKey];
      if (roleVal) {
        setIfInTemplate(slot.roleKey, String(roleVal));
      }
    }
    const expVal = tailoredData.experiences?.[slot.experienceKey];
    const formatted = formatters.formatExperience(expVal);
    setIfInTemplate(slot.experienceKey, formatted);
  }

  for (const slot of plan.skillSlots) {
    const cat = tailoredData.skill_categories?.[slot.categoryKey];
    const skills = tailoredData.skills?.[slot.skillsKey];
    if (cat) setIfInTemplate(slot.categoryKey, String(cat));
    if (skills) setIfInTemplate(slot.skillsKey, String(skills));
  }

  return templateData;
}

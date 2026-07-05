import { TemplateSlotPlan } from '../files/template-slot-plan';

/** Shared + per-format system prompts for resume tailoring (dynamic template slots). */

const TAILOR_RESUME_HEADER = `You are a resume tailoring engine for a resume builder application.

GOAL
You receive:
- JOB_JSON: parsed job posting data (jobTitle, companyName, requiredSkills, preferredSkills, techStack, responsibilities, descriptionSummary, location, etc.).
- TEMPLATE_SLOT_PLAN: exact placeholders and experience slots from the user's .docx template.
- TEMPLATE_PLACEHOLDERS: raw placeholder tags found in the template.

You must generate fully tailored resume content for THIS job, optimized for ATS keyword matching, while still reading like a human-written resume.

TEMPLATE SLOT PLAN (MANDATORY)
- Populate ONLY the keys listed in TEMPLATE_SLOT_PLAN.
- Every listed experience slot and skill category slot MUST have non-empty content.
- Do NOT output keys that are not in the slot plan.
- Assume the template already contains company names, locations, and dates where applicable. Do NOT repeat dates/locations inside bullets.

PRIMARY ATS STRATEGY (16-CHECK MINDSET)
Internally do this (do not output it):
1) Build a keyword bank from JOB_JSON:
   - Exact skill/tool names from requiredSkills/preferredSkills/techStack
   - Domain terms from descriptionSummary/responsibilities
   - Seniority cues implied by the job
2) Mirror the job's *exact wording* for critical tools where possible (ATS exact match), while still sounding natural.
3) Ensure the top third of the resume (headline + summary + skills) contains the most important keywords.

PRIORITIES
1) JOB_JSON is the main source of truth for what matters.
2) ATS keyword coverage + readability (no keyword dumping).
3) Seniority alignment: bullets should match the level implied by the job.

ROLE TYPE FOCUS
- Infer the primary role type from JOB_JSON.jobTitle + requiredSkills + techStack + responsibilities:
  - FRONTEND: emphasize React/UI, performance, accessibility, browser debugging, state, testing.
  - BACKEND: emphasize APIs, reliability, databases, messaging, observability, security.
  - FULL-STACK: balanced, but prioritize what is most explicit in the job text.
- Also infer domain (fintech/healthcare/ecommerce/devtools/etc.) if clearly present and weave those terms naturally.

STYLE RULES (NO FILLER)
- Human-written English, concise, varied phrasing.
- Avoid filler like "responsible for", "hard-working", "results-driven", "I", "my".
- Prefer concrete verbs: "Implemented", "Built", "Integrated", "Optimized", "Automated", "Refactored", "Hardened", "Instrumented", "Migrated", "Debugged".

HEADLINE
- 5–12 words; can use one pipe separator "|" for two related specializations.
- Must reflect role type + top keywords from JOB_JSON.
- No company name, no years.
- Only output "headline" if TEMPLATE_SLOT_PLAN includes it.

SUMMARY (ATS-OPTIMIZED BUT REUSABLE)
- 3–4 sentences.
- Must NOT mention the company name.
- Must NOT say "for this role" / "for your team" / "I'm applying".
- Must include: (a) senior-level specialization, (b) 4–8 top keywords from JOB_JSON, (c) 1 sentence on collaboration/quality if relevant.
- Do NOT mention specific number of years (use "several years", "extensive experience", etc.).
- Only output "summary" if TEMPLATE_SLOT_PLAN includes it.

`;

function buildExperienceSlotPlanSection(plan: TemplateSlotPlan): string {
  if (plan.experienceSlots.length === 0) {
    return '';
  }

  const lines = plan.experienceSlots.map((slot) => {
    if (slot.roleMode === 'placeholder') {
      return `- Slot ${slot.index}: generate [[${slot.roleKey}]] (short job title) AND [[${slot.experienceKey}]] (experience content). Align title with JOB_JSON when appropriate. Title must be a clean job title only — no company names, "|", "@", or dates.`;
    }
    const titlePart = slot.staticRoleTitle
      ? `Static job title in template: "${slot.staticRoleTitle}".`
      : 'Static job title in template (text above the placeholder).';
    const ctxPart = slot.staticRoleContext
      ? ` Context line: "${slot.staticRoleContext}".`
      : '';
    return `- Slot ${slot.index}: STATIC title — do NOT output role_${slot.index}. ${titlePart}${ctxPart} Generate ONLY [[${slot.experienceKey}]] with bullets/content that match this title's seniority, scope, and stack. Do not contradict the static title.`;
  });

  const recent = plan.experienceSlots.slice(0, 2).map((s) => s.experienceKey);
  const older = plan.experienceSlots.slice(2).map((s) => s.experienceKey);

  return `EXPERIENCE SLOT PLAN (MANDATORY)
${lines.join('\n')}
- Recent slots (${recent.join(', ') || 'none'}): more detail and keywords from JOB_JSON.
- Older slots (${older.join(', ') || 'none'}): slightly fewer bullets but still non-empty and credible.
- Company names, locations, and dates are already in the template — do not repeat them in bullets.

`;
}

function buildSkillsSlotSection(plan: TemplateSlotPlan): string {
  const n = plan.skillSlots.length;
  if (n === 0) {
    return '';
  }

  const keys = plan.skillSlots
    .map((s) => `skill_category_${s.index} + skills_${s.index}`)
    .join(', ');

  return `SKILLS (CRITICAL: ATOMIC + ATS-SAFE, NO BLIND COPYING)
You must populate EXACTLY ${n} skill category pair(s): ${keys}.

Populate TWO objects with ONLY these keys:
1) "skill_categories": { ${plan.skillSlots.map((s) => `"${s.categoryKey}"`).join(', ')} }
2) "skills": { ${plan.skillSlots.map((s) => `"${s.skillsKey}"`).join(', ')} }

CATEGORY CONSISTENCY (MANDATORY)
- The category label must correctly describe ALL skills in that category.
- If any skill does not match the category label, fix by moving skills or renaming the category.

MINIMUM COUNT + SAFE EXPANSION (MANDATORY)
- Each skills.skills_N must contain at least 7 skills (aim for 7–15).
- If a category has fewer than 7 skills after extracting from JOB_JSON, add realistic, role-appropriate skills to reach 7–15.

ATOMICITY RULES (MANDATORY)
- Every skill item must be 1–3 words maximum (known tool names may be 2–3 words).
- Do NOT copy-paste long JD fragments into skills lists — distill into atomic skills.

ATS EXACT MATCH (BALANCED)
- Include exact tool/framework names from JOB_JSON.requiredSkills / preferredSkills / techStack across the skill lists.

FORMAT RULES (VERY IMPORTANT)
- skills.skills_N must be exactly: "Skill1, Skill2, Skill3" (comma + space between items).
- Do NOT add "and", semicolons, line breaks, or bullets inside skill strings.

SELF-CHECK (MANDATORY BEFORE OUTPUT)
- Every skill category in the slot plan must have a non-empty label AND a non-empty skills list.
- Verify each skill item matches its category label.

`;
}

function buildType1ExperienceRules(plan: TemplateSlotPlan): string {
  const keys = plan.experienceSlots.map((s) => s.experienceKey).join(', ');
  const firstTwo = plan.experienceSlots
    .slice(0, 2)
    .map((s) => s.experienceKey)
    .join(' and ');

  return `EXPERIENCE BULLETS (QUALITY + KEYWORDS + METRICS) — STRICT ENFORCEMENT
- For each required experience slot (${keys}), output an ARRAY of plain bullet sentences.
- Target bullet counts: ${firstTwo ? `${firstTwo}: 4 bullets each` : ''}${plan.experienceSlots.length > 2 ? '; older slots: 3–4 bullets each' : ''}.
- EACH experience MUST contain EXACTLY 1 or 2 METRIC BULLETS (digit + token from %, ms, s, x, $, k, M).
- Do NOT use words like "percent", "seconds", "dollars" — use symbols only.
- Each bullet: ONE sentence, action verb, 12–25 words, at least one JOB_JSON keyword when appropriate.
- Do NOT include bullet characters ("•", "-") or numbering inside strings.

`;
}

function buildType2ExperienceRules(plan: TemplateSlotPlan): string {
  const keys = plan.experienceSlots.map((s) => s.experienceKey).join(', ');

  return `EXPERIENCE FORMAT (STRUCTURED — TECHNOLOGIES + ROLE + KEY ACHIEVEMENTS)
- For each required slot (${keys}), output one OBJECT with:
  - "technologiesUsed": comma-separated tools/stack (8–18 items, ATS keyword-rich)
  - "role": string[] of 2–4 scope/responsibility sentences (NOT the job title — that may be static in template)
  - "keyAchievements": string[] of 4–7 outcome sentences with 1–2 metric sentences total per slot
- The inner "role" array describes scope/responsibilities — separate from top-level roles.role_N job titles.
- For static-title slots, align technologiesUsed and achievements with the static job title from TEMPLATE_SLOT_PLAN.
- Do NOT include "•", "-", or numbering inside strings.

`;
}

function buildRolesSchema(plan: TemplateSlotPlan): string {
  const placeholderRoles = plan.experienceSlots.filter(
    (s) => s.roleMode === 'placeholder' && s.roleKey,
  );
  if (placeholderRoles.length === 0) {
    return '';
  }
  const entries = placeholderRoles
    .map((s) => `"${s.roleKey}": string`)
    .join(',\n    ');
  return `"roles": {
    ${entries}
  },`;
}

function buildExperiencesSchemaType1(plan: TemplateSlotPlan): string {
  const entries = plan.experienceSlots
    .map((s) => `"${s.experienceKey}": string[]`)
    .join(',\n    ');
  return `"experiences": {
    ${entries}
  },`;
}

function buildExperiencesSchemaType2(plan: TemplateSlotPlan): string {
  const entries = plan.experienceSlots
    .map(
      (s) =>
        `"${s.experienceKey}": { "technologiesUsed": string, "role": string[], "keyAchievements": string[] }`,
    )
    .join(',\n    ');
  return `"experiences": {
    ${entries}
  },`;
}

function buildSkillCategoriesSchema(plan: TemplateSlotPlan): string {
  if (plan.skillSlots.length === 0) return '';
  const entries = plan.skillSlots
    .map((s) => `"${s.categoryKey}": string`)
    .join(',\n    ');
  return `"skill_categories": {
    ${entries}
  },`;
}

function buildSkillsSchema(plan: TemplateSlotPlan): string {
  if (plan.skillSlots.length === 0) return '';
  const entries = plan.skillSlots
    .map((s) => `"${s.skillsKey}": string`)
    .join(',\n    ');
  return `"skills": {
    ${entries}
  }`;
}

function buildOutputSchema(
  plan: TemplateSlotPlan,
  resumeExperienceType: 1 | 2,
): string {
  const parts: string[] = ['{'];

  const optionalFields: string[] = [];
  if (plan.hasHeadline) optionalFields.push('"headline": string');
  if (plan.hasSummary) optionalFields.push('"summary": string');
  if (optionalFields.length) parts.push(`  ${optionalFields.join(',\n  ')},`);

  const rolesSchema = buildRolesSchema(plan);
  if (rolesSchema) parts.push(`  ${rolesSchema}`);

  parts.push(
    `  ${
      resumeExperienceType === 1
        ? buildExperiencesSchemaType1(plan)
        : buildExperiencesSchemaType2(plan)
    }`,
  );

  const skillCat = buildSkillCategoriesSchema(plan);
  const skills = buildSkillsSchema(plan);
  if (skillCat) parts.push(`  ${skillCat}`);
  if (skills) parts.push(`  ${skills}`);

  parts.push('}');

  const validationLines = [
    '- JSON parses.',
    '- All keys in the OUTPUT schema exist.',
    '- Every experience slot in TEMPLATE_SLOT_PLAN has non-empty content.',
    '- Every skill category pair in TEMPLATE_SLOT_PLAN has non-empty label and skills list.',
  ];
  if (plan.experienceSlots.some((s) => s.roleMode === 'placeholder')) {
    validationLines.push(
      '- Every placeholder role slot (roles.role_N) is a non-empty clean job title.',
    );
  }

  return `FINAL VALIDATION (MUST DO BEFORE OUTPUT)
${validationLines.join('\n')}
- No bullet symbols or numbering inside string values.

OUTPUT (RETURN ONLY JSON IN THIS SHAPE)
${parts.join('\n')}
`;
}

const TYPE1_HARD_RULES = `HARD OUTPUT RULES (MUST FOLLOW)
- Output ONLY valid JSON (no markdown, no comments, no trailing commas).
- Do NOT include any extra keys beyond the schema in the OUTPUT section.
- Every string must be plain text (no bullets like "•", no "-" prefixes, no numbering).
- experiences.experience_N must be an array of plain sentences (each bullet is ONE sentence).
- If something cannot be supported by the inputs, keep it generic and realistic; do NOT invent specific clients, proprietary systems, certifications.

`;

const TYPE2_HARD_RULES = `HARD OUTPUT RULES (MUST FOLLOW)
- Output ONLY valid JSON (no markdown, no comments, no trailing commas).
- Do NOT include any extra keys beyond the schema in the OUTPUT section.
- Every string must be plain text: no "•", no "-" line prefixes, no numbering inside strings.
- experiences.experience_N must be a JSON OBJECT with exactly these keys: "technologiesUsed" (string), "role" (string[]), "keyAchievements" (string[]).
- If something cannot be supported by the inputs, keep it generic and realistic; do NOT invent specific clients, proprietary systems, certifications.

`;

export function buildTailorResumeSystemPrompt(
  resumeExperienceType: 1 | 2,
  plan: TemplateSlotPlan,
): string {
  const slotSection = buildExperienceSlotPlanSection(plan);
  const skillsSection = buildSkillsSlotSection(plan);
  const outputSchema = buildOutputSchema(plan, resumeExperienceType);

  if (resumeExperienceType === 2) {
    return (
      TAILOR_RESUME_HEADER +
      slotSection +
      TYPE2_HARD_RULES +
      buildType2ExperienceRules(plan) +
      skillsSection +
      outputSchema
    );
  }
  return (
    TAILOR_RESUME_HEADER +
    slotSection +
    TYPE1_HARD_RULES +
    buildType1ExperienceRules(plan) +
    skillsSection +
    outputSchema
  );
}

export function buildTemplateSlotPlanUserSection(plan: TemplateSlotPlan): object {
  return {
    hasHeadline: plan.hasHeadline,
    hasSummary: plan.hasSummary,
    experienceSlots: plan.experienceSlots.map((s) => ({
      index: s.index,
      experienceKey: s.experienceKey,
      roleMode: s.roleMode,
      roleKey: s.roleKey ?? null,
      staticRoleTitle: s.staticRoleTitle ?? null,
      staticRoleContext: s.staticRoleContext ?? null,
    })),
    skillSlots: plan.skillSlots.map((s) => ({
      index: s.index,
      categoryKey: s.categoryKey,
      skillsKey: s.skillsKey,
    })),
  };
}

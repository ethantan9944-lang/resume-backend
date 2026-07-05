/** Cover letter prompt + validation (2026 recruiter-focused best practices). */

export interface CoverLetterContact {
  name?: string;
  email?: string;
  phone?: string;
}

export interface CoverLetterInput {
  jobInfo: Record<string, any>;
  candidateSummary: string;
  skillsString: string;
  experienceHighlights: string[];
  companyInfo?: Record<string, any>;
  candidateContact?: CoverLetterContact;
}

const BANNED_PHRASES = [
  'i am writing to express',
  'i am writing to apply',
  'i write to express',
  'strong interest in',
  'perfect fit for this role',
  'perfect fit for the role',
  'i am a perfect fit',
  'results-driven',
  'passionate about',
  'hard worker',
  'great fit for',
  'look forward to hearing from you',
  'do not hesitate to contact',
  'i sincerely thank you',
  'valuable time and consideration',
  'democratize',
  'excited to apply',
  'thrilled to apply',
  'with my extensive experience',
  'as a professional with',
];

export function buildCoverLetterSystemPrompt(contact?: CoverLetterContact): string {
  const name = contact?.name?.trim();
  return `You write concise, human cover letters that pass the recruiter's first-8-second scan (2026 standards).

You receive:
- JOB_JSON: parsed job posting.
- CANDIDATE_SUMMARY: resume summary aligned to this role.
- CANDIDATE_KEY_SKILLS: comma-separated skills.
- EXPERIENCE_HIGHLIGHTS: 1–2 proof points from the candidate (use as story seeds — rewrite conversationally, do NOT copy verbatim as CV bullets).
- COMPANY_INFO_JSON: company name, website, summary, industry (may be partial).
- CANDIDATE_CONTACT: candidate name and contact details (for reference only).

OUTPUT
- Plain text only (no markdown, no placeholders).
- Start with a salutation on its own line: "Dear {CompanyName} Hiring Team," using JOB_JSON.companyName when available; otherwise "Dear Hiring Team,".
- 3–4 short paragraphs after the salutation.
- Total length: 200–280 words (hard max 300). Shorter is better.
- Tone: professional, direct, conversational — contractions are fine ("I've", "that's").
- Do NOT include a sign-off block (no "Warm regards", no candidate name, no email, no phone). The sign-off is appended automatically after generation.
${name ? `- Do not write the candidate name "${name}" anywhere in the letter body.` : ''}

OPENING (CRITICAL — FIRST 2 SENTENCES DECIDE EVERYTHING)
- Sentence 1: A specific fact — either (a) a concrete result/action from EXPERIENCE_HIGHLIGHTS, OR (b) something specific about the company/product/problem from COMPANY_INFO_JSON or JOB_JSON (NOT the mission statement quoted back).
- Sentence 2: Bridge that fact to what this role needs (from JOB_JSON responsibilities or requiredSkills).
- NEVER open with "I am writing to express…", "As a [title] with X years…", or generic excitement.

BODY (1–2 PARAGRAPHS)
- Tell 1–2 brief stories using EXPERIENCE_HIGHLIGHTS — conversational voice, explain context/thinking, not CV bullet format.
- Weave 4–6 important tools/skills from JOB_JSON naturally across the whole letter (not a keyword dump per sentence).
- Focus on what the employer needs solved, not what the candidate wants from their career.
- Do NOT repeat the summary paragraph or list skills as a block.
- Do NOT quote the company mission statement back to them.

CLOSING (1 SHORT PARAGRAPH)
- Reiterate fit in one sentence tied to their needs.
- End with a confident, casual next step — e.g. "Happy to walk through the work I mentioned" or "Thanks for reading — I'd welcome a conversation."
- NEVER use "I look forward to hearing from you" or "Please do not hesitate to contact me."

HARD RULES
- Mention JOB_JSON.companyName and JOB_JSON.jobTitle explicitly somewhere in the letter.
- Spell company name exactly as in JOB_JSON.companyName.
- Do NOT invent employers, projects, certifications, or metrics not supported by inputs.
- Do NOT rehash the CV line-by-line (title, dates, company names from work history).
- Avoid buzzwords: leveraged, spearheaded, synergy, results-driven, passionate, excited, thrilled.
- Never output "[Your Name]", "[Candidate's Name]", or similar placeholders.`;
}

export const COVER_LETTER_NAME_PLACEHOLDERS =
  /\[(?:candidate'?s\s+name|your\s+name|name)\]/i;

export function applyCoverLetterCandidateName(
  text: string,
  candidateName: string,
): string {
  const name = candidateName.trim();
  if (!name) return text;

  return text.replace(
    /\[(?:candidate'?s\s+name|your\s+name|name)\]/gi,
    name,
  );
}

export function buildCoverLetterSignOffBlock(contact: CoverLetterContact): string {
  const lines: string[] = ['Warm regards,', ''];

  if (contact.name?.trim()) {
    lines.push(contact.name.trim());
  }
  if (contact.email?.trim()) {
    lines.push(contact.email.trim());
  }
  if (contact.phone?.trim()) {
    lines.push(contact.phone.trim());
  }

  return lines.join('\n');
}

function stripTrailingSignOff(text: string, contact: CoverLetterContact): string {
  const lines = text.trimEnd().split(/\r?\n/);
  const name = contact.name?.trim();
  const email = contact.email?.trim()?.toLowerCase();
  const phoneDigits = contact.phone?.trim()?.replace(/\D/g, '');

  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (!last) {
      lines.pop();
      continue;
    }

    if (/^(warm regards|best regards|kind regards|sincerely|regards),?\s*$/i.test(last)) {
      lines.pop();
      continue;
    }
    if (name && last === name) {
      lines.pop();
      continue;
    }
    if (email && last.toLowerCase() === email) {
      lines.pop();
      continue;
    }
    if (phoneDigits && last.replace(/\D/g, '') === phoneDigits) {
      lines.pop();
      continue;
    }
    if (COVER_LETTER_NAME_PLACEHOLDERS.test(last)) {
      lines.pop();
      continue;
    }

    break;
  }

  return lines.join('\n').trimEnd();
}

export function ensureCoverLetterSignOff(
  text: string,
  contact: CoverLetterContact,
): string {
  const body = stripTrailingSignOff(text, contact);
  const signOff = buildCoverLetterSignOffBlock(contact);

  if (!signOff.trim() || signOff === 'Warm regards,') {
    return body;
  }

  return `${body}\n\n${signOff}`;
}

export function buildCoverLetterUserPrompt(input: CoverLetterInput): string {
  const contactSection = input.candidateContact
    ? `\nCANDIDATE_CONTACT:\n${JSON.stringify(input.candidateContact, null, 2)}\n`
    : '';

  return `JOB_JSON:
${JSON.stringify(input.jobInfo, null, 2)}
${contactSection}
CANDIDATE_SUMMARY:
${input.candidateSummary || '(none provided)'}

CANDIDATE_KEY_SKILLS:
${input.skillsString || '(none provided)'}

EXPERIENCE_HIGHLIGHTS (story seeds — rewrite conversationally):
${JSON.stringify(input.experienceHighlights, null, 2)}

COMPANY_INFO_JSON:
${JSON.stringify(input.companyInfo ?? {}, null, 2)}`;
}

export function validateCoverLetter(
  text: string,
  companyName?: string,
): string[] {
  const errors: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) {
    errors.push('Cover letter is empty');
    return errors;
  }

  const lower = trimmed.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase)) {
      errors.push(`Contains banned phrase: "${phrase}"`);
    }
  }

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 150) {
    errors.push(`Too short (${words.length} words; target 200–280)`);
  }
  if (words.length > 320) {
    errors.push(`Too long (${words.length} words; max 300)`);
  }

  if (companyName && !trimmed.includes(companyName)) {
    errors.push(`Company name "${companyName}" not found in letter`);
  }

  if (!/^dear\s+/im.test(trimmed)) {
    errors.push('Must start with a "Dear …" salutation');
  }

  if (COVER_LETTER_NAME_PLACEHOLDERS.test(trimmed)) {
    errors.push('Contains name placeholder');
  }

  return errors;
}

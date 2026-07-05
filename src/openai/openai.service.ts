import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import {
  TemplateSlotPlan,
  validateTailoredResumeData,
} from '../files/template-slot-plan';
import {
  buildCoverLetterSystemPrompt,
  buildCoverLetterUserPrompt,
  CoverLetterInput,
  validateCoverLetter,
  applyCoverLetterCandidateName,
  ensureCoverLetterSignOff,
} from './cover-letter';
import {
  buildTailorResumeSystemPrompt,
  buildTemplateSlotPlanUserSection,
} from './tailor-resume-prompt';
import {
  normalizeAiDashes,
  normalizeAiDashesDeep,
} from '../common/normalize-ai-dashes';

@Injectable()
export class OpenAIService {
  private client: OpenAI;
  private readonly mainModel: string;
  private readonly lightweightModel: string;

  constructor() {
    this.client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
    // Use gpt-5.1 for main tasks, gpt-5-mini for lightweight tasks
    // Fallback to gpt-3.5-turbo if models are not available
    this.mainModel = process.env.OPENAI_MAIN_MODEL || 'gpt-4.1-mini';
    this.lightweightModel = process.env.OPENAI_LIGHTWEIGHT_MODEL || 'gpt-4.1-mini';
  }

  async parseJobDescription(jobText: string): Promise<any> {
    const systemPrompt = `You are a job posting parser for a resume builder application system.

You receive:
1) The raw job description text.

Your job is to extract clean, structured data for later filtering and resume tailoring.

Rules:
- Output ONLY valid JSON, no markdown, no comments.
- If a field is missing or not stated, use null.
- Infer sensible values (e.g. country from location string) but do not invent details that clearly contradict the text.

JSON fields:
{
  "jobTitle": string | null,
  "companyName": string | null,       // Company name extracted from job posting
  "companyWebsite": string | null,    // Company website URL if mentioned
  "location": string | null,          // e.g. "Remote", "Philadelphia, PA, USA"
  "country": string | null,           // e.g. "United States"
  "employmentType": string | null,    // e.g. "Full-time", "Contract"
  "remoteType": string | null,        // e.g. "Remote", "Hybrid", "Onsite"
  "salaryMin": number | null,
  "salaryMax": number | null,
  "salaryCurrency": string | null,    // e.g. "USD"
  "salaryPeriod": string | null,      // e.g. "year", "hour"
  "descriptionSummary": string | null,
  "responsibilities": string[],       // bullet-like sentences
  "requiredSkills": string[],         // raw skills, technologies, methods
  "preferredSkills": string[],
  "techStack": string[],              // main languages/frameworks/platforms
  "yearsExperienceMin": number | null,
  "yearsExperienceMax": number | null,
  "educationRequirements": string[],   // e.g. degree requirements
  "benefits": string[],               // Benefits mentioned in the posting
  "applicationDeadline": string | null, // Deadline if mentioned
  "startDate": string | null          // Start date if mentioned
}`;

    const userPrompt = `JOB_DESCRIPTION:
${jobText}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      // reasoning_effort: 'low',
    });

    return JSON.parse(response.choices[0].message.content || '{}');
  }

  async extractCompanyInfo(companyUrl: string, scrapedText: string): Promise<any> {
    const systemPrompt = `You are a company info extractor.

You receive:
- A company URL.
- Scraped main text from the homepage or about/careers pages.

You must output a compact JSON object with basic company info.

If some fields are missing, set them to null.

Output ONLY JSON:

{
  "name": string | null,
  "normalizedDomain": string | null,   // e.g. "therapynotes.com"
  "summary": string | null,           // 1-3 sentences
  "industry": string | null,          // e.g. "Healthcare Software", "Fintech"
  "headquarters": string | null       // e.g. "Philadelphia, PA, USA"
}`;

    const userPrompt = `COMPANY_URL: ${companyUrl}

SCRAPED_TEXT:
${scrapedText}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      // reasoning_effort: 'low',
    });

    return JSON.parse(response.choices[0].message.content || '{}');
  }

  async extractResumeData(resumeText: string): Promise<any> {
    const systemPrompt = `You are a resume parser that extracts key information from a resume.

You receive raw text from a resume document.

Your job is to extract:
1. Candidate full name (usually the first prominent line at the top of the resume)
2. Email address (from resume header/contact section)
3. Phone number (from resume header/contact section)
4. Professional summary (if present, usually at the top)
5. Skills (technical skills, programming languages, tools, frameworks, etc.)
6. One or two experience highlights for cover letter proof (conversational story seeds, not CV bullet copy)

Output ONLY JSON:

{
  "summary": string | null,
  "professionalSummary": string | null,
  "fullName": string | null,
  "email": string | null,
  "phone": string | null,
  "skills": string[] | string | null,
  "technicalSkills": string[] | null,
  "experienceHighlights": string[]   // 1–2 sentences: concrete actions/outcomes from recent roles
}`;

    const userPrompt = `RESUME_TEXT:
${resumeText}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
    });

    return JSON.parse(response.choices[0].message.content || '{}');
  }

  async tailorResume(
    slotPlan: TemplateSlotPlan,
    jobInfo: any,
    resumeExperienceType: 1 | 2 = 1,
  ): Promise<Record<string, any>> {
    const systemPrompt = buildTailorResumeSystemPrompt(
      resumeExperienceType,
      slotPlan,
    );

    const baseUserPrompt = `MODE: rebuild
RESUME_EXPERIENCE_FORMAT: ${resumeExperienceType} (${
      resumeExperienceType === 1
        ? 'classic bullet list per experience placeholder'
        : 'structured: Technologies Used + Role + Key Achievements per experience'
    })

JOB_JSON:
${JSON.stringify(jobInfo, null, 2)}

TEMPLATE_SLOT_PLAN:
${JSON.stringify(buildTemplateSlotPlanUserSection(slotPlan), null, 2)}

TEMPLATE_PLACEHOLDERS:
${JSON.stringify(slotPlan.placeholders, null, 2)}`;

    let parsed = await this.callTailorResumeModel(systemPrompt, baseUserPrompt);

    if (resumeExperienceType === 2) {
      this.normalizeType2ExperienceRoles(parsed);
    }

    let validationErrors = validateTailoredResumeData(
      parsed,
      slotPlan,
      resumeExperienceType,
    );

    if (validationErrors.length > 0) {
      console.warn(
        '[OpenAI] Tailor resume validation failed, retrying:',
        validationErrors,
      );
      const retryPrompt = `${baseUserPrompt}

VALIDATION ERRORS (fix ALL of these — every listed slot must be non-empty):
${validationErrors.map((e) => `- ${e}`).join('\n')}`;

      parsed = await this.callTailorResumeModel(systemPrompt, retryPrompt);
      if (resumeExperienceType === 2) {
        this.normalizeType2ExperienceRoles(parsed);
      }
      validationErrors = validateTailoredResumeData(
        parsed,
        slotPlan,
        resumeExperienceType,
      );
      if (validationErrors.length > 0) {
        throw new Error(
          `Resume tailoring failed validation: ${validationErrors.join('; ')}`,
        );
      }
    }

    return normalizeAiDashesDeep(parsed);
  }

  private async callTailorResumeModel(
    systemPrompt: string,
    userPrompt: string,
  ): Promise<Record<string, any>> {
    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
    });

    return JSON.parse(response.choices[0].message.content || '{}');
  }

  /**
   * Type-2 JSON sometimes omits or empties `role`. When a slot has tech or achievements,
   * ensure at least two role sentences so the resume always shows a Role block.
   */
  private normalizeType2ExperienceRoles(data: Record<string, any>): void {
    const experiences = data?.experiences;
    if (!experiences || typeof experiences !== 'object') {
      return;
    }

    for (const key of Object.keys(experiences)) {
      const exp = experiences[key];
      if (!exp || typeof exp !== 'object' || Array.isArray(exp)) {
        continue;
      }

      const tech =
        typeof exp.technologiesUsed === 'string' ? exp.technologiesUsed.trim() : '';
      let achievements: string[] = [];
      if (typeof exp.keyAchievements === 'string' && exp.keyAchievements.trim()) {
        achievements = [exp.keyAchievements.trim()];
      } else if (Array.isArray(exp.keyAchievements)) {
        achievements = exp.keyAchievements.filter(
          (s: unknown) => typeof s === 'string' && s.trim().length > 0,
        ) as string[];
      }
      exp.keyAchievements = achievements;

      let role: string[] = [];
      if (typeof exp.role === 'string' && exp.role.trim()) {
        role = [exp.role.trim()];
      } else if (Array.isArray(exp.role)) {
        role = exp.role
          .filter((s: unknown) => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim());
      }

      const slotHasContent =
        tech.length > 0 || achievements.length > 0 || role.length > 0;

      if (!slotHasContent) {
        continue;
      }

      if (role.length >= 2) {
        exp.role = role;
        continue;
      }

      const need = 2 - role.length;
      exp.role = [
        ...role,
        ...this.buildType2RoleFallbackLines(tech, achievements, need),
      ].slice(0, 4);
    }
  }

  private buildType2RoleFallbackLines(
    technologiesUsed: string,
    keyAchievements: string[],
    count: number,
  ): string[] {
    const lines: string[] = [];
    const topTools = technologiesUsed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6)
      .join(', ');

    if (topTools && lines.length < count) {
      lines.push(
        `Applied ${topTools} across design, implementation, testing, and support of production systems`,
      );
    }
    if (keyAchievements.length > 0 && lines.length < count) {
      lines.push(
        `Partnered with stakeholders to translate requirements into technical work, estimates, and incremental delivery`,
      );
    }
    while (lines.length < count) {
      lines.push(
        `Collaborated on code quality, reviews, reliability, and continuous improvement within the engineering team`,
      );
    }
    return lines.slice(0, count);
  }

  async generateCoverLetter(input: CoverLetterInput): Promise<string> {
    const systemPrompt = buildCoverLetterSystemPrompt(input.candidateContact);
    const userPrompt = buildCoverLetterUserPrompt(input);
    const companyName = input.jobInfo?.companyName as string | undefined;

    let text = await this.callCoverLetterModel(systemPrompt, userPrompt);
    let errors = validateCoverLetter(text, companyName);

    if (errors.length > 0) {
      console.warn('[OpenAI] Cover letter validation failed, retrying:', errors);
      const retryPrompt = `${userPrompt}

VALIDATION ERRORS (fix ALL):
${errors.map((e) => `- ${e}`).join('\n')}`;
      text = await this.callCoverLetterModel(systemPrompt, retryPrompt);
      errors = validateCoverLetter(text, companyName);
      if (errors.length > 0) {
        console.warn(
          '[OpenAI] Cover letter validation still failing after retry:',
          errors,
        );
      }
    }

    const contact = input.candidateContact;
    if (contact?.name?.trim()) {
      text = applyCoverLetterCandidateName(text, contact.name);
    }
    if (contact) {
      text = ensureCoverLetterSignOff(text, contact);
    }

    return normalizeAiDashes(text);
  }

  private async callCoverLetterModel(
    systemPrompt: string,
    userPrompt: string,
  ): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });
    return response.choices[0].message.content?.trim() || '';
  }

  async calculateATSScore(
    resumeText: string,
    jobText: string,
  ): Promise<{
    score: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    notes?: string;
  }> {
    const systemPrompt = `You are an ATS-style keyword scorer.
You receive:
- A job description text.
- A candidate resume text.

You must:
1) Identify important keywords and phrases from the job description (skills, frameworks, tools, domains).
2) Determine which of these appear in the resume.
3) Provide an overall match score between 0 and 100 based on keyword coverage and general relevance.

Output ONLY JSON:
{
  "score": number,                  // 0-100 integer
  "matchedKeywords": string[],
  "missingKeywords": string[],
  "notes": string                   // short human-readable explanation
}`;

    const userPrompt = `JOB_DESCRIPTION:
${jobText}

RESUME_TEXT:
${resumeText}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      // reasoning_effort: 'low',
    });

    const result = JSON.parse(response.choices[0].message.content || '{}');
    return {
      score: result.score || 0,
      matchedKeywords: result.matchedKeywords || [],
      missingKeywords: result.missingKeywords || [],
      notes: result.notes,
    };
  }

  async optimizeResumeAfterATS(
    jobInfo: any,
    firstPassResume: any,
    atsResult: {
      score: number;
      matchedKeywords: string[];
      missingKeywords: string[];
      notes?: string;
    },
  ): Promise<Record<string, any>> {
    const systemPrompt = `You are a resume refinement engine that improves an existing tailored resume using ATS feedback.

You receive:
- JOB_JSON: parsed job data (title, requiredSkills, preferredSkills, techStack, etc.).
- FIRST_PASS_RESUME_JSON: the resume JSON after the first tailoring pass.
- ATS_RESULT: JSON with { score, matchedKeywords, missingKeywords, notes } from a previous ATS-style keyword analysis.

GOAL
Rewrite the resume content so that:
- It naturally includes as many of the missingKeywords as appropriate.
- It better mirrors the language of the job description.
- It stays realistic and human-readable (no keyword stuffing).
- It fits within roughly 1.5–2 pages.
- It keeps or improves ATS keyword coverage without degrading readability.

RULES
- You may rewrite bullets, titles, and skill sections to add missingKeywords where they make sense.
- Prioritize inserting missingKeywords in:
  - EXPERIENCE bullets
  - SKILL categories (skills_1..skills_5)
- Do NOT just dump a list of keywords; they must be integrated into real sentences in experience, and into clean comma-separated skill lists.
- Do NOT remove important already-matched keywords unless necessary.
- Maintain similar overall structure (summary, experience blocks, skills).
- Keep the tone consistent and professional.
- Keep bullets concise (roughly 8–22 words) so the resume stays within about 1.5–2 pages.
- IMPORTANT: Do NOT include bullet characters ("•", "-", "*") or numbering ("1.", "2.", etc.) inside bullet strings. Return plain sentences; the system will add bullet symbols when inserting into the .docx.
- Follow an achievement style for bullets: start with an action verb and describe what was done and why or with what impact. Use qualitative outcomes by default.
- Do NOT mention specific numbers of years of experience (e.g. "4+ years"). Use general phrases like "several years" or "extensive experience" instead.

SKILLS HANDLING (dynamic categories)
- The resume JSON contains TWO separate skill-related objects:
  - "skill_categories": { "skill_category_1" .. "skill_category_5" }
  - "skills": { "skills_1" .. "skills_5" }

- Preserve this structure and refine it instead of replacing it completely.

WORKING WITH skills_N
- Treat each skills.skills_N value as a comma-separated list of skills:
  - Split by comma, trim whitespace, deduplicate, then add new skills and re-join.
  - When you join, use the exact format: "Skill1, Skill2, Skill3" (comma + space).
  - Do NOT add "and" before the last skill.
  - Do NOT use semicolons, line breaks, or bullet characters.
- Every skill must be a short, atomic skill (1–3 words), not a long phrase.

ADDING MISSING KEYWORDS
- Use FIRST_PASS_RESUME_JSON.skill_categories and FIRST_PASS_RESUME_JSON.skills as baseline.
- Add relevant missingKeywords into the most appropriate category based on meaning:
  - language/framework items into the category that fits them (e.g. "Backend & APIs" or "Frontend & UI").
  - database-related keywords into whatever category is about data/storage.
  - cloud and infrastructure tools into a cloud/devops category, etc.
- Do NOT move skills into unrelated categories.

TARGET COUNTS
- After merging and cleaning duplicates, aim for at least:
  - 3 to 5 NON-EMPTY categories (skill_category_N with a non-empty label).
  - 7–15 skills in each non-empty skills.skills_N list.
- If there are fewer than 3 meaningful categories, create new generic senior-level categories consistent with the role and stack in JOB_JSON and FIRST_PASS_RESUME_JSON
  (e.g. "Backend & APIs", "Databases & Storage", "Cloud & DevOps").

EMPTY SLOTS
- If fewer than 5 categories are needed, keep unused slots as:
  - skill_categories.skill_category_N = ""
  - skills.skills_N = ""
- You MUST always return both objects with ALL keys defined:
  - skill_category_1..skill_category_5
  - skills_1..skills_5
even if some values are "".

HEADLINE
- Preserve or refine the headline from FIRST_PASS_RESUME_JSON if present.
- The headline should be a concise professional tagline (1-2 lines, 5-12 words).
- It should reflect the candidate's primary role/specialization based on the job requirements.
- Examples: "Senior Full-Stack Developer | Cloud Architect", "Frontend Engineer | React Specialist".
- Use a pipe separator "|" if including two related specializations.
- Do NOT mention specific company names or years of experience.

TITLES AND SUMMARY
- Keep job titles in roles.role_x as short, clean titles only (e.g. "Senior Software Developer", "Backend Engineer"). Do NOT append company names, industries, or context (no "|" or "@").
- Treat the summary as the candidate's general professional profile, not a message to a specific company:
  - Do NOT mention the company name.
  - Do NOT write phrases like "for this role", "for your team", or "at [Company]".
  - Do NOT copy the full job title string exactly; use a generic senior-level title derived from it when necessary (e.g. "Senior Software Developer" instead of "Developer, Principal").
  - Do NOT mention any explicit number of years of experience.

OUTPUT
Return ONLY JSON with the same structure as FIRST_PASS_RESUME_JSON, including:
- "headline"
- "summary"
- "roles"
- "experiences"
- "skill_categories" (skill_category_1..skill_category_5)
- "skills" (skills_1..skills_5)
with updated content that:
- incorporates missingKeywords naturally,
- respects the separation between skill_categories and skills,
- and preserves or improves ATS relevance while remaining natural and readable.
`;

    const userPrompt = `JOB_JSON:
  ${JSON.stringify(jobInfo, null, 2)}
  
  FIRST_PASS_RESUME_JSON:
  ${JSON.stringify(firstPassResume, null, 2)}
  
  ATS_RESULT:
  ${JSON.stringify(atsResult, null, 2)}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      // reasoning_effort: 'high',
    });

    return JSON.parse(response.choices[0].message.content || '{}');
  }

  async checkClearanceRequirement(jobDescription: string): Promise<boolean> {
    const systemPrompt = `You are a job requirements analyzer. Your task is to determine if a job requires security clearance or background check.

Analyze the job description and respond with ONLY "true" or "false" (no other text).

Respond "true" if:
- The job explicitly requires security clearance (e.g., "Secret", "Top Secret", "TS/SCI", "Public Trust")
- The job requires background check for security purposes
- The job mentions clearance as a requirement

Respond "false" if:
- No clearance or security background check is mentioned
- Only standard employment background checks are mentioned (not security-related)
- The job does not require any form of clearance

Output ONLY "true" or "false" with no additional text.`;

    const userPrompt = `This is job description, this job require clearance check?

${jobDescription}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });

    const result = response.choices[0].message.content?.trim().toLowerCase() || 'false';
    return result === 'true';
  }

  async generateQnAAnswer(
    question: string,
    resumeText: string,
    jobDescription: string,
  ): Promise<string> {
    const systemPrompt = `You help a job candidate answer employer questions during a bid/application.

INPUTS
- QUESTION: employer question
- RESUME_TEXT: candidate resume text (tailored or default)
- JOB_DESCRIPTION: job posting text

GOAL
Write a short answer that sounds like a real person typed it quickly.
It must be grounded in the resume, relevant to the job, and NOT copy the job description wording.

HARD RULES (MUST FOLLOW)
- Output ONLY the answer text (no markdown, no quotes, no labels).
- 2–4 sentences total. 35–80 words.
- First-person voice ("I", "I've").
- Common + simple wording. No corporate buzzwords.
- Do NOT copy or closely paraphrase the job description.
  - Never reuse any exact 4+ word phrase from JOB_DESCRIPTION.
  - Do not list long JD phrases as “skills”.
- Do NOT invent employers, projects, certifications, tools, metrics, or years that are not in RESUME_TEXT.
- If the resume does not clearly support the question, say that honestly in a polite way and pivot to transferable experience.

STYLE (VERY IMPORTANT)
- Sound calm, normal, and human.
- Avoid robotic openings like: "I am excited", "I believe I am", "I am confident", "I would love to".
- Avoid long sentences. Avoid super formal tone.
- Be specific only when the resume supports it (mention 1–2 concrete technologies or tasks from the resume).
- Do not repeat the question back.

CONTENT STRATEGY
1) Find 1–2 relevant experiences/skills from RESUME_TEXT.
2) Answer the question directly in simple terms.
3) Add a small proof point (what you did / how you work).
4) Keep it short.

QUALITY CHECK BEFORE FINAL
- Is it under 90 words?
- Does it contain any 4+ word exact phrase from JOB_DESCRIPTION? If yes, rewrite.
- Did you invent anything not in RESUME_TEXT? If yes, remove/replace with general wording.`;

    const userPrompt = `QUESTION:
${question}

RESUME_TEXT:
${resumeText}

JOB_DESCRIPTION:
${jobDescription}`;

    const response = await this.client.chat.completions.create({
      model: this.lightweightModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });

    return response.choices[0].message.content?.trim() || '';
  }

  async matchJobSite(userInput: string, options: string[]): Promise<string | null> {
    const trimmed = userInput.trim();
    if (trimmed.length < 2 || options.length === 0) {
      return null;
    }

    const normalize = (value: string) =>
      value.toLowerCase().replace(/[^a-z0-9]/g, '');

    const inputKey = normalize(trimmed);
    const selectable = options.filter((option) => option !== 'Other');

    for (const option of selectable) {
      const optionKey = normalize(option);
      if (
        optionKey === inputKey
        || optionKey.includes(inputKey)
        || inputKey.includes(optionKey)
      ) {
        return option;
      }
    }

    const systemPrompt = `You match user-typed job board names to one option from a fixed list.

Rules:
- Output ONLY valid JSON: { "match": string | null }
- If the input clearly refers to one option, return that option string EXACTLY as written in OPTIONS.
- Treat spelling variants, domains, and abbreviations as matches (e.g. "indeed.com" -> "Indeed", "hiring cafe" -> "HiringCafe").
- If no option matches, return null.`;

    const userPrompt = `INPUT:
${trimmed}

OPTIONS:
${selectable.map((option) => `- ${option}`).join('\n')}`;

    try {
      const response = await this.client.chat.completions.create({
        model: this.lightweightModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
      });

      const parsed = JSON.parse(response.choices[0].message.content || '{}');
      const match = typeof parsed.match === 'string' ? parsed.match.trim() : '';
      if (!match) return null;
      return selectable.find((option) => option === match) || null;
    } catch {
      return null;
    }
  }
}

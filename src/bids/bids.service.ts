import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Bid, BidDocument } from './schemas/bid.schema';
import { QnA, QnADocument } from './schemas/qna.schema';
import { UsersService } from '../users/users.service';
import { CompaniesService } from '../companies/companies.service';
import { FilesService } from '../files/files.service';
import { OpenAIService } from '../openai/openai.service';
import { CreateBidDto } from './dto/create-bid.dto';
import * as stringSimilarity from 'string-similarity';
import {
  assertValidTemplateSlotPlan,
  buildTemplateDataFromTailored,
  buildTemplateSlotPlan,
  TemplateSlotPlan,
} from '../files/template-slot-plan';
import { CoverLetterContact, CoverLetterInput } from '../openai/cover-letter';

@Injectable()
export class BidsService {
  constructor(
    @InjectModel(Bid.name) private bidModel: Model<BidDocument>,
    @InjectModel(QnA.name) private qnaModel: Model<QnADocument>,
    private usersService: UsersService,
    private companiesService: CompaniesService,
    private filesService: FilesService,
    private openAIService: OpenAIService,
  ) {}

  private formatBullets(items: any): string {
    if (!Array.isArray(items)) {
      return '';
    }

    const lines = items
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (!lines.length) {
      return '';
    }

    // Use \n so Word shows each bullet on its own line
    return lines.map((line) => `• ${line}`).join('\n');
  }

  /** Type-2 experience: Technologies Used / Role / Key Achievements (newline-separated for Word). */
  private formatStructuredExperience(block: any): string {
    if (!block || typeof block !== 'object') {
      return '';
    }
    const tech =
      typeof block.technologiesUsed === 'string' ? block.technologiesUsed.trim() : '';
    const roleItems = Array.isArray(block.role)
      ? block.role
      : typeof block.role === 'string' && block.role.trim()
        ? [block.role]
        : [];
    const achievements = Array.isArray(block.keyAchievements)
      ? block.keyAchievements
      : typeof block.keyAchievements === 'string' && block.keyAchievements.trim()
        ? [block.keyAchievements]
        : [];

    const segments: string[] = [];
    if (tech) {
      segments.push('Technologies Used:', tech, '');
    }
    const roleLines = roleItems
      .filter((s) => typeof s === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (roleLines.length) {
      segments.push('Role:', ...roleLines.map((line) => `• ${line}`), '');
    }
    const achLines = achievements
      .filter((s) => typeof s === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (achLines.length) {
      segments.push('Key Achievements:', ...achLines.map((line) => `• ${line}`));
    }
    return segments.join('\n').trim();
  }

  private formatExperiencePlaceholder(value: any, resumeExperienceType: 1 | 2): string {
    const isStructured =
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      ('technologiesUsed' in value || 'role' in value || 'keyAchievements' in value);
    if (resumeExperienceType === 2 && isStructured) {
      return this.formatStructuredExperience(value);
    }
    if (Array.isArray(value)) {
      return this.formatBullets(value);
    }
    return '';
  }

  private extractCoverLetterData(resumeData: any): { summary: string; skillsString: string } {
    const summary = resumeData.summary || '';
    const skillsArray: string[] = [];
    if (resumeData.skills) {
      Object.values(resumeData.skills).forEach((skillStr) => {
        if (skillStr && typeof skillStr === 'string') {
          skillsArray.push(...skillStr.split(',').map((s) => s.trim()));
        }
      });
    }
    const skillsString = skillsArray.join(', ');
    return { summary, skillsString };
  }

  private extractCoverLetterDataFromResume(resumeData: any): {
    summary: string;
    skillsString: string;
  } {
    const summary = resumeData.summary || resumeData.professionalSummary || '';
    const skillsArray: string[] = [];

    // Extract skills from various possible fields
    if (resumeData.skills && Array.isArray(resumeData.skills)) {
      skillsArray.push(...resumeData.skills);
    } else if (resumeData.skills && typeof resumeData.skills === 'string') {
      skillsArray.push(...resumeData.skills.split(',').map((s: string) => s.trim()));
    } else if (resumeData.skills) {
      // Handle object with skill categories
      Object.values(resumeData.skills).forEach((skillStr) => {
        if (skillStr && typeof skillStr === 'string') {
          skillsArray.push(...skillStr.split(',').map((s: string) => s.trim()));
        }
      });
    }

    // Also extract from technicalSkills if present
    if (resumeData.technicalSkills && Array.isArray(resumeData.technicalSkills)) {
      skillsArray.push(...resumeData.technicalSkills);
    }

    const skillsString = [...new Set(skillsArray)].join(', '); // Remove duplicates
    return { summary, skillsString };
  }

  private getCandidateName(user: {
    firstName?: string;
    lastName?: string;
  }): string | undefined {
    if (user.firstName && user.lastName) {
      return `${user.firstName} ${user.lastName}`;
    }
    return user.firstName || user.lastName || undefined;
  }

  private extractNameFromResumeText(text: string): string | undefined {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    for (const line of lines.slice(0, 8)) {
      if (line.length < 3 || line.length > 60) continue;
      if (
        /[@#]|https?:|linkedin|github|\.com|phone|email|\(\d{3}\)|\d{3}[-.\s]\d{3}/i.test(
          line,
        )
      ) {
        continue;
      }
      if (
        /^(professional summary|summary|experience|education|skills|work history|technical skills)/i.test(
          line,
        )
      ) {
        continue;
      }

      const cleaned = line.replace(/\s{2,}/g, ' ');
      if (/^[A-Za-z][A-Za-z'.-]*(?:\s+[A-Za-z][A-Za-z'.-]*){1,4}$/.test(cleaned)) {
        return cleaned
          .split(/\s+/)
          .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
          .join(' ');
      }
    }

    return undefined;
  }

  private resolveCandidateName(
    user: { firstName?: string; lastName?: string },
    options?: { resumeData?: Record<string, any>; resumeText?: string },
  ): string | undefined {
    const fromResumeData = options?.resumeData?.fullName?.trim();
    if (typeof fromResumeData === 'string' && fromResumeData) {
      return fromResumeData;
    }

    if (options?.resumeText) {
      const fromResumeText = this.extractNameFromResumeText(options.resumeText);
      if (fromResumeText) {
        return fromResumeText;
      }
    }

    return this.getCandidateName(user);
  }

  private extractEmailFromResumeText(text: string): string | undefined {
    const match = text.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/);
    return match?.[0];
  }

  private extractPhoneFromResumeText(text: string): string | undefined {
    const headerLines = text.split(/\r?\n/).slice(0, 15);
    const patterns = [
      /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/,
      /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/,
    ];

    for (const line of headerLines) {
      for (const pattern of patterns) {
        const match = line.match(pattern);
        if (match) {
          return match[0].trim();
        }
      }
    }

    return undefined;
  }

  private resolveCandidateContact(
    user: { email?: string; firstName?: string; lastName?: string },
    options?: { resumeData?: Record<string, any>; resumeText?: string },
  ): CoverLetterContact {
    const name = this.resolveCandidateName(user, options);
    let email =
      typeof options?.resumeData?.email === 'string'
        ? options.resumeData.email.trim()
        : undefined;
    let phone =
      typeof options?.resumeData?.phone === 'string'
        ? options.resumeData.phone.trim()
        : undefined;

    if (options?.resumeText) {
      if (!email) {
        email = this.extractEmailFromResumeText(options.resumeText);
      }
      if (!phone) {
        phone = this.extractPhoneFromResumeText(options.resumeText);
      }
    }

    if (!email && user.email) {
      email = user.email.trim();
    }

    return { name, email, phone };
  }

  private extractExperienceHighlightsFromTailored(
    resumeData: Record<string, any>,
    slotPlan: TemplateSlotPlan | undefined,
    resumeExperienceType: 1 | 2,
  ): string[] {
    const highlights: string[] = [];
    const slots =
      slotPlan?.experienceSlots?.length > 0
        ? slotPlan.experienceSlots.slice(0, 2)
        : [
            { index: 1, experienceKey: 'experience_1', roleMode: 'placeholder' as const },
            { index: 2, experienceKey: 'experience_2', roleMode: 'placeholder' as const },
          ];

    for (const slot of slots) {
      const key = slot.experienceKey || `experience_${slot.index}`;
      const title =
        slot.roleMode === 'static' && slot.staticRoleTitle
          ? slot.staticRoleTitle
          : resumeData.roles?.[`role_${slot.index}`];
      const prefix = title ? `${title}: ` : '';

      const exp = resumeData.experiences?.[key];
      if (resumeExperienceType === 2 && exp && typeof exp === 'object' && !Array.isArray(exp)) {
        const ach = Array.isArray(exp.keyAchievements) ? exp.keyAchievements : [];
        const role = Array.isArray(exp.role) ? exp.role : [];
        const line = ach[0] || role[0];
        if (typeof line === 'string' && line.trim()) {
          highlights.push(`${prefix}${line.trim()}`);
        }
      } else if (Array.isArray(exp)) {
        const line = exp.find((s) => typeof s === 'string' && s.trim());
        if (line) highlights.push(`${prefix}${line.trim()}`);
      }
      if (highlights.length >= 2) break;
    }

    return highlights.slice(0, 2);
  }

  private extractExperienceHighlightsFromResumeData(resumeData: Record<string, any>): string[] {
    if (Array.isArray(resumeData.experienceHighlights)) {
      return resumeData.experienceHighlights
        .filter((s: unknown) => typeof s === 'string' && s.trim())
        .map((s: string) => s.trim())
        .slice(0, 2);
    }
    return [];
  }

  private async buildCompanyInfoForCoverLetter(
    jobParsed: Record<string, any>,
  ): Promise<Record<string, any>> {
    const base: Record<string, any> = {
      name: jobParsed.companyName,
      website: jobParsed.companyWebsite,
    };

    let url = jobParsed.companyWebsite as string | undefined;
    if (url && !/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }

    if (url) {
      try {
        const scraped = await this.companiesService.scrapeCompanyInfo(url);
        if (scraped) {
          const parsed = await this.openAIService.extractCompanyInfo(
            url,
            scraped.slice(0, 8000),
          );
          return { ...base, ...parsed };
        }
      } catch (err) {
        console.warn('[Bids] Company scrape for cover letter failed:', err);
      }
    }

    if (jobParsed.descriptionSummary) {
      base.recentContext = String(jobParsed.descriptionSummary).slice(0, 400);
    }
    if (jobParsed.responsibilities?.length) {
      base.roleContext = jobParsed.responsibilities.slice(0, 3);
    }

    return base;
  }

  private async generateCoverLetterForBid(
    jobParsed: Record<string, any>,
    summary: string,
    skillsString: string,
    experienceHighlights: string[],
    candidateContact: CoverLetterContact,
  ): Promise<string> {
    const companyInfo = await this.buildCompanyInfoForCoverLetter(jobParsed);
    const input: CoverLetterInput = {
      jobInfo: jobParsed,
      candidateSummary: summary,
      skillsString,
      experienceHighlights,
      companyInfo,
      candidateContact,
    };
    return this.openAIService.generateCoverLetter(input);
  }

  private async performTailoredResumeGeneration(
    user: { templateResumeDocxUrl?: string; resumeExperienceType?: number },
    jobParsed: Record<string, any>,
    jobRawText: string,
  ): Promise<{
    resumeUrl: string;
    tailoredData: Record<string, any>;
    slotPlan: TemplateSlotPlan;
    resumeExperienceType: 1 | 2;
    tailoredResumeText: string;
    atsResult: {
      score: number;
      matchedKeywords: string[];
      missingKeywords: string[];
    };
  }> {
    if (!user.templateResumeDocxUrl) {
      throw new BadRequestException('Please upload template resume in settings');
    }

    const templateText = await this.filesService.parseDocxToText(
      user.templateResumeDocxUrl,
    );
    const slotPlan = buildTemplateSlotPlan(templateText);
    try {
      assertValidTemplateSlotPlan(slotPlan);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid resume template',
      );
    }
    if (slotPlan.warnings.length > 0) {
      console.warn('[Bids] Template slot plan warnings:', slotPlan.warnings);
    }

    const resumeExperienceType = (user.resumeExperienceType ?? 1) as 1 | 2;
    let tailoredData: Record<string, any>;
    try {
      tailoredData = await this.openAIService.tailorResume(
        slotPlan,
        jobParsed,
        resumeExperienceType,
      );
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Failed to tailor resume',
      );
    }

    const templateData = buildTemplateDataFromTailored(tailoredData, slotPlan, {
      formatExperience: (value) =>
        this.formatExperiencePlaceholder(value, resumeExperienceType),
    });

    const resumeUrl = await this.filesService.generateDocxFromTemplate(
      user.templateResumeDocxUrl,
      templateData,
    );

    const tailoredResumeText = await this.filesService.parseDocxToText(resumeUrl);
    const atsResult = await this.openAIService.calculateATSScore(
      tailoredResumeText,
      jobRawText,
    );

    return {
      resumeUrl,
      tailoredData,
      slotPlan,
      resumeExperienceType,
      tailoredResumeText,
      atsResult,
    };
  }

  async regenerateResume(bidId: string, userId: string): Promise<BidDocument> {
    const bid = await this.findOne(bidId, userId);
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const jobParsed = { ...(bid.jobParsedJson || {}) };
    if (bid.jobTitle && !jobParsed.jobTitle) {
      jobParsed.jobTitle = bid.jobTitle;
    }
    if (bid.companyName && !jobParsed.companyName) {
      jobParsed.companyName = bid.companyName;
    }
    if (!bid.jobRawText) {
      throw new BadRequestException('Job description is missing for this bid');
    }

    console.log('[Bids] Regenerating tailored resume for bid:', bidId);
    const result = await this.performTailoredResumeGeneration(
      user,
      jobParsed,
      bid.jobRawText,
    );

    bid.tailoredResumeDocxUrl = result.resumeUrl;
    bid.atsScore = result.atsResult.score;
    bid.matchedKeywords = result.atsResult.matchedKeywords;
    bid.missingKeywords = result.atsResult.missingKeywords;

    return bid.save();
  }

  async regenerateCoverLetter(bidId: string, userId: string): Promise<BidDocument> {
    const bid = await this.findOne(bidId, userId);
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const jobParsed = { ...(bid.jobParsedJson || {}) };
    if (bid.jobTitle && !jobParsed.jobTitle) {
      jobParsed.jobTitle = bid.jobTitle;
    }
    if (bid.companyName && !jobParsed.companyName) {
      jobParsed.companyName = bid.companyName;
    }

    let summary: string;
    let skillsString: string;
    let experienceHighlights: string[];
    let candidateContact: CoverLetterContact;

    if (bid.atsScore !== undefined && bid.tailoredResumeDocxUrl) {
      const resumeText = await this.filesService.parseDocxToText(
        bid.tailoredResumeDocxUrl,
      );
      const resumeData = await this.openAIService.extractResumeData(resumeText);
      ({ summary, skillsString } = this.extractCoverLetterDataFromResume(resumeData));
      experienceHighlights =
        this.extractExperienceHighlightsFromResumeData(resumeData);
      candidateContact = this.resolveCandidateContact(user, { resumeData, resumeText });
    } else if (user.defaultResumeDocxUrl) {
      const defaultResumeText = await this.filesService.parseDocxToText(
        user.defaultResumeDocxUrl,
      );
      const resumeData = await this.openAIService.extractResumeData(defaultResumeText);
      ({ summary, skillsString } = this.extractCoverLetterDataFromResume(resumeData));
      experienceHighlights =
        this.extractExperienceHighlightsFromResumeData(resumeData);
      candidateContact = this.resolveCandidateContact(user, {
        resumeData,
        resumeText: defaultResumeText,
      });
    } else {
      throw new BadRequestException(
        'Upload a default resume in settings, or regenerate the tailored resume first',
      );
    }

    console.log('[Bids] Regenerating cover letter for bid:', bidId);
    bid.coverLetterText = await this.generateCoverLetterForBid(
      jobParsed,
      summary,
      skillsString,
      experienceHighlights,
      candidateContact,
    );

    return bid.save();
  }

  async parseJobPreview(jobRawText: string) {
    const jobParsed = await this.openAIService.parseJobDescription(jobRawText);
    return {
      jobTitle: jobParsed.jobTitle || null,
      companyName: jobParsed.companyName || null,
      jobParsed,
    };
  }

  async create(userId: string, createBidDto: CreateBidDto): Promise<BidDocument> {
    console.log('[Bids] Creating bid for user:', userId);

    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Only require template resume if generating tailored resume
    const shouldGenerateResume = createBidDto.generateResume !== false; // Default to true if not specified
    if (shouldGenerateResume && !user.templateResumeDocxUrl) {
      throw new BadRequestException('Please upload template resume in settings');
    }

    // Parse job description (always done)
    console.log('[Bids] Parsing job description with OpenAI');
    const jobParsed = await this.openAIService.parseJobDescription(
      createBidDto.jobRawText,
    );
    console.log('[Bids] Job parsed. Title:', jobParsed.jobTitle);

    // Use company name from form input (required)
    const companyNameFromInput = createBidDto.companyName.trim();

    // Merge company name from form input (takes precedence) with parsed data
    // Form input is more reliable as user can verify it
    if (companyNameFromInput) {
      jobParsed.companyName = companyNameFromInput;
    }

    // Use job title from form input if provided, otherwise fall back to AI-extracted title
    const finalJobTitle = createBidDto.jobTitle?.trim() || jobParsed.jobTitle || '';
    jobParsed.jobTitle = finalJobTitle;

    // Final company name to use (from form input or parsed from job description)
    const companyName = jobParsed.companyName;

    // Check for duplicate bid (company name + job title)
    // This catches duplicates accurately, allowing same company but different positions
    console.log('[Bids] Checking for duplicate bid (company + job title)...');

    const duplicateQueries: any[] = [];
    const baseQuery: any = { userId };

    // Check by company name + job title (more accurate)
    if (companyName && finalJobTitle) {
      duplicateQueries.push({
        ...baseQuery,
        companyName: { $regex: new RegExp(`^${companyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        jobTitle: finalJobTitle,
      });

      duplicateQueries.push({
        ...baseQuery,
        'jobParsedJson.companyName': { $regex: new RegExp(`^${companyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        'jobParsedJson.jobTitle': finalJobTitle,
      });
    }

    // If no company info, still check by job title
    if (duplicateQueries.length === 0 && finalJobTitle) {
      duplicateQueries.push({
        ...baseQuery,
        jobTitle: finalJobTitle,
      });
      duplicateQueries.push({
        ...baseQuery,
        'jobParsedJson.jobTitle': finalJobTitle,
      });
    }

    // Check all possible duplicate scenarios (skip if user confirmed they want to proceed)
    if (duplicateQueries.length > 0 && !createBidDto.allowDuplicate) {
      const existingBid = await this.bidModel.findOne({ $or: duplicateQueries }).exec();
      if (existingBid) {
        const existingCompanyName =
          existingBid.companyName ||
          existingBid.jobParsedJson?.companyName ||
          (existingBid.companyId as any)?.name ||
          'this company';
        const createdAt = (existingBid as any).createdAt
          ? new Date((existingBid as any).createdAt).toLocaleDateString()
          : 'previously';
        throw new BadRequestException({
          message: 'DUPLICATE_BID',
          companyName: existingCompanyName,
          jobTitle: existingBid.jobTitle || 'Unknown',
          createdAt,
        });
      }
    }
    console.log('[Bids] No duplicate found, proceeding with resume/cover letter generation');

    // Check clearance requirement before generating resume
    if (shouldGenerateResume && !createBidDto.forceClearanceCheck) {
      console.log('[Bids] Checking clearance requirement...');
      try {
        const requiresClearance = await this.openAIService.checkClearanceRequirement(
          createBidDto.jobRawText,
        );
        console.log('[Bids] Clearance check result:', requiresClearance);
        
        if (requiresClearance) {
          throw new BadRequestException('CLEARANCE_REQUIRED');
        }
      } catch (error) {
        if (error instanceof BadRequestException && error.message === 'CLEARANCE_REQUIRED') {
          throw error;
        }
        console.error('[Bids] Error checking clearance requirement:', error);
        // Continue even if clearance check fails (non-clearance errors)
      }
    }

    // Conditionally generate tailored resume
    let finalResumeUrl: string | undefined;
    let finalAtsResult:
      | { score: number; matchedKeywords: string[]; missingKeywords: string[] }
      | undefined;
    let coverLetter: string | undefined;

    if (shouldGenerateResume) {
      console.log('[Bids] Generating tailored resume...');
      const result = await this.performTailoredResumeGeneration(
        user,
        jobParsed,
        createBidDto.jobRawText,
      );
      finalResumeUrl = result.resumeUrl;
      finalAtsResult = result.atsResult;
      const currentResumeData = result.tailoredData;

      const shouldGenerateCoverLetter = createBidDto.generateCoverLetter === true;
      console.log(
        '[Bids] generateResume=true, generateCoverLetter flag:',
        createBidDto.generateCoverLetter,
        'shouldGenerate:',
        shouldGenerateCoverLetter,
      );

      if (shouldGenerateCoverLetter) {
        console.log('[Bids] Generating cover letter using NEW tailored resume data');
        const { summary: finalSummary, skillsString } =
          this.extractCoverLetterData(currentResumeData);
        const experienceHighlights = this.extractExperienceHighlightsFromTailored(
          currentResumeData,
          result.slotPlan,
          result.resumeExperienceType,
        );
        const candidateContact = this.resolveCandidateContact(user, {
          resumeText: result.tailoredResumeText,
        });

        coverLetter = await this.generateCoverLetterForBid(
          jobParsed,
          finalSummary,
          skillsString,
          experienceHighlights,
          candidateContact,
        );
        console.log(
          '[Bids] Cover letter generated from tailored resume. Length:',
          coverLetter.length,
        );
      } else {
        console.log('[Bids] Skipping cover letter generation (not requested)');
      }
    } else {
      console.log('[Bids] Skipping resume generation - using default resume');
      // Use default resume when not generating tailored resume
      finalResumeUrl = user.defaultResumeDocxUrl || user.templateResumeDocxUrl || undefined;

      // Generate cover letter if explicitly requested - MUST use DEFAULT resume (not template resume)
      const shouldGenerateCoverLetter = createBidDto.generateCoverLetter === true;
      console.log(
        '[Bids] generateResume=false, generateCoverLetter flag:',
        createBidDto.generateCoverLetter,
        'shouldGenerate:',
        shouldGenerateCoverLetter,
        'hasDefaultResume:',
        !!user.defaultResumeDocxUrl,
      );

      if (shouldGenerateCoverLetter) {
        if (!user.defaultResumeDocxUrl) {
          console.log(
            '[Bids] Cannot generate cover letter: default resume not uploaded in settings',
          );
          throw new BadRequestException(
            'Cannot generate cover letter: Please upload a default resume in settings first',
          );
        }

        console.log('[Bids] Generating cover letter using DEFAULT resume (not template resume)');

        try {
          // Parse DEFAULT resume to extract summary and skills (NOT template resume)
          const defaultResumeText = await this.filesService.parseDocxToText(
            user.defaultResumeDocxUrl,
          );

          // Extract summary and skills from DEFAULT resume using OpenAI
          const resumeData = await this.openAIService.extractResumeData(defaultResumeText);
          console.log('[Bids] Extracted resume data from default resume:', {
            hasSummary: !!resumeData.summary,
            hasSkills: !!resumeData.skills,
          });

          const { summary: defaultSummary, skillsString: defaultSkillsString } =
            this.extractCoverLetterDataFromResume(resumeData);
          const experienceHighlights =
            this.extractExperienceHighlightsFromResumeData(resumeData);
          const candidateContact = this.resolveCandidateContact(user, {
            resumeData,
            resumeText: defaultResumeText,
          });
          console.log('[Bids] Extracted cover letter data:', {
            summaryLength: defaultSummary.length,
            skillsLength: defaultSkillsString.length,
            highlightCount: experienceHighlights.length,
            candidateContact,
          });

          coverLetter = await this.generateCoverLetterForBid(
            jobParsed,
            defaultSummary,
            defaultSkillsString,
            experienceHighlights,
            candidateContact,
          );
          console.log(
            '[Bids] Cover letter generated from DEFAULT resume. Length:',
            coverLetter.length,
          );
        } catch (error) {
          console.error('[Bids] Error generating cover letter from default resume:', error);
          throw new BadRequestException(`Failed to generate cover letter: ${error.message}`);
        }
      } else {
        console.log('[Bids] Skipping cover letter generation (not requested)');
      }
    }

    // Create bid
    // Company info is stored in jobParsedJson and also in companyName field for easier querying
    const bid = new this.bidModel({
      userId,
      jobTitle: finalJobTitle,
      companyName: companyName, // Store separately for easier filtering/querying
      companyId: undefined, // Company info comes from jobParsedJson and companyName field
      jobRawText: createBidDto.jobRawText,
      jobParsedJson: jobParsed, // Contains all parsed fields: companyName, companyWebsite, location, skills, etc.
      tailoredResumeDocxUrl: finalResumeUrl, // Will be template resume URL if not generating tailored resume
      coverLetterText: coverLetter,
      atsScore: finalAtsResult?.score,
      matchedKeywords: finalAtsResult?.matchedKeywords,
      missingKeywords: finalAtsResult?.missingKeywords,
      responded: false,
      status: 'pending',
      note: createBidDto.note?.trim() || undefined,
    });

    const savedBid = await bid.save();
    console.log('[Bids] Bid created with id:', savedBid._id.toString());

    return savedBid;
  }

  async findAll(
    userId: string,
    filters?: {
      role?: string;
      company?: string;
      country?: string;
      jobTitle?: string;
      jobDescription?: string;
      user?: string;
      dateFrom?: string;
      dateTo?: string;
      status?: string;
      inProgress?: string | boolean;
      page?: number;
      limit?: number;
    },
  ): Promise<{
    bids: BidDocument[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    inProgressTotal?: number;
  }> {
    // Get current user's firstName and lastName
    const currentUser = await this.usersService.findById(userId);
    if (!currentUser) {
      throw new NotFoundException('User not found');
    }

    // Find all users with the same firstName + lastName
    // Filter bids to only show bids from users with matching name
    const userModel = this.bidModel.db.model('User');
    const nameFilter: any = {};
    
    // Only filter by name if both firstName and lastName are set
    if (currentUser.firstName && currentUser.lastName) {
      nameFilter.firstName = currentUser.firstName.trim();
      nameFilter.lastName = currentUser.lastName.trim();
    } else if (currentUser.firstName) {
      // If only firstName is set, filter by firstName only
      nameFilter.firstName = currentUser.firstName.trim();
    } else if (currentUser.lastName) {
      // If only lastName is set, filter by lastName only
      nameFilter.lastName = currentUser.lastName.trim();
    } else {
      // If neither is set, only show current user's bids
      nameFilter._id = currentUser._id;
    }

    const matchingUsers = await userModel
      .find(nameFilter)
      .select('_id')
      .exec();

    const matchingUserIds = matchingUsers.map((u: any) => u._id.toString());

    const query: any = {
      userId: { $in: matchingUserIds }, // Filter by users with matching firstName + lastName
    };
    const page = filters?.page || 1;
    const limit = filters?.limit || 20;
    const skip = (page - 1) * limit;

    // Build $and conditions for filters that need to match multiple fields
    const andConditions: any[] = [];

    // Filter by user (email) — scoped to this account's linked users only
    if (filters?.user) {
      const emailMatchingUsers = await userModel
        .find({
          _id: { $in: matchingUsers.map((u: any) => u._id) },
          email: { $regex: filters.user, $options: 'i' },
        })
        .select('_id')
        .exec();

      if (emailMatchingUsers.length > 0) {
        query.userId = { $in: emailMatchingUsers.map((u: any) => u._id.toString()) };
      } else {
        query.userId = { $in: [] };
      }
    }

    // Filter by role (jobTitle from jobParsedJson)
    // Use $or to handle cases where jobParsedJson might be null/undefined
    if (filters?.role) {
      andConditions.push({
        $or: [
          { 'jobParsedJson.jobTitle': { $regex: filters.role, $options: 'i' } },
          { jobTitle: { $regex: filters.role, $options: 'i' } },
        ],
      });
    }

    // Filter by country (from jobParsedJson)
    // Use $or to handle cases where jobParsedJson might be null/undefined
    if (filters?.country) {
      andConditions.push({
        'jobParsedJson.country': { $regex: filters.country, $options: 'i' },
      });
    }

    // Filter by company name (from companyName field or jobParsedJson)
    if (filters?.company) {
      andConditions.push({
        $or: [
          { companyName: { $regex: filters.company, $options: 'i' } },
          { 'jobParsedJson.companyName': { $regex: filters.company, $options: 'i' } },
        ],
      });
    }

    // Filter by job title - combine with $or for multiple fields
    if (filters?.jobTitle) {
      andConditions.push({
        $or: [
          { jobTitle: { $regex: filters.jobTitle, $options: 'i' } },
          { 'jobParsedJson.jobTitle': { $regex: filters.jobTitle, $options: 'i' } },
        ],
      });
    }

    // Ensure ATS score is never used as a filter - include all bids regardless of ATS score
    // This ensures bids with atsScore < 90 or atsScore === null/undefined are included
    // No explicit filter needed since we're not filtering by ATS score

    // If we have $and conditions, add them to query
    if (andConditions.length > 0) {
      if (andConditions.length === 1) {
        // Single condition, merge directly
        Object.assign(query, andConditions[0]);
      } else {
        // Multiple conditions, use $and
        query.$and = andConditions;
      }
    }

    // Filter by job description (search in jobRawText)
    if (filters?.jobDescription) {
      query.jobRawText = { $regex: filters.jobDescription, $options: 'i' };
    }

    // Filter by date range
    // Frontend sends exact ISO timestamps for start/end of the selected day(s) in
    // the user's local timezone. Parse directly — no UTC-midnight assumption needed.
    if (filters?.dateFrom || filters?.dateTo) {
      query.createdAt = {};
      if (filters.dateFrom) {
        query.createdAt.$gte = new Date(filters.dateFrom);
      }
      if (filters.dateTo) {
        query.createdAt.$lte = new Date(filters.dateTo);
      }
    }

    // Status filter: exact status or "in progress" (got_response | interviewing | completed)
    const inProgressVal = filters?.inProgress === true || filters?.inProgress === 'true';
    if (filters?.status) {
      query.status = filters.status;
    } else if (inProgressVal) {
      query.status = { $in: ['got_response', 'interviewing', 'completed'] };
    }

    const inProgressQuery: any = { ...query };
    delete inProgressQuery.status;
    inProgressQuery.status = { $in: ['got_response', 'interviewing', 'completed'] };

    const pipeline: any[] = [
      { $match: query },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $lookup: {
          from: 'users',
          let: { bidUserId: '$userId' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: [{ $toString: '$_id' }, { $toString: '$$bidUserId' }] },
              },
            },
            { $project: { email: 1 } },
          ],
          as: '_userId',
        },
      },
      { $unwind: { path: '$_userId', preserveNullAndEmptyArrays: true } },
      { $set: { userId: '$_userId' } },
      { $unset: ['_userId', '_statusSort'] },
      {
        $lookup: {
          from: 'companies',
          localField: 'companyId',
          foreignField: '_id',
          as: 'companyId',
        },
      },
      { $unwind: { path: '$companyId', preserveNullAndEmptyArrays: true } },
    ];
    const [bidsResult, total, inProgressTotal] = await Promise.all([
      this.bidModel.aggregate(pipeline).exec(),
      this.bidModel.countDocuments(query).exec(),
      this.bidModel.countDocuments(inProgressQuery).exec(),
    ]);
    const bids = bidsResult as unknown as BidDocument[];

    return {
      bids,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      inProgressTotal,
    };
  }

  async findAllForAdmin(filters: {
    userId?: string;
    dateFrom?: string;
    dateTo?: string;
    company?: string;
    country?: string;
    jobTitle?: string;
    jobDescription?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    bids: BidDocument[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const query: any = {};
    if (filters.userId) {
      query.userId = filters.userId;
    }
    if (filters.dateFrom || filters.dateTo) {
      query.createdAt = {};
      if (filters.dateFrom) {
        query.createdAt.$gte = new Date(filters.dateFrom);
      }
      if (filters.dateTo) {
        query.createdAt.$lte = new Date(filters.dateTo);
      }
    }
    if (filters.company?.trim()) {
      const re = new RegExp(filters.company.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { companyName: { $regex: re } },
          { 'jobParsedJson.companyName': { $regex: re } },
        ],
      });
    }
    if (filters.country?.trim()) {
      const re = new RegExp(filters.country.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const countryCond = { 'jobParsedJson.country': { $regex: re } };
      if (query.$and) {
        query.$and.push(countryCond);
      } else {
        query.$and = [countryCond];
      }
    }
    if (filters.jobTitle?.trim()) {
      const re = new RegExp(filters.jobTitle.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const titleCond = {
        $or: [
          { jobTitle: { $regex: re } },
          { 'jobParsedJson.jobTitle': { $regex: re } },
        ],
      };
      if (query.$and) {
        query.$and.push(titleCond);
      } else {
        query.$and = [titleCond];
      }
    }
    if (filters.jobDescription?.trim()) {
      const re = new RegExp(filters.jobDescription.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const descCond = { jobRawText: { $regex: re } };
      if (query.$and) {
        query.$and.push(descCond);
      } else {
        query.$and = [descCond];
      }
    }
    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const skip = (page - 1) * limit;

    const [bids, total] = await Promise.all([
      this.bidModel
        .find(query)
        .populate('userId', 'email firstName lastName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      this.bidModel.countDocuments(query).exec(),
    ]);

    return {
      bids: bids as unknown as BidDocument[],
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string, userId: string): Promise<BidDocument> {
    // Get current user's firstName and lastName
    const currentUser = await this.usersService.findById(userId);
    if (!currentUser) {
      throw new NotFoundException('User not found');
    }

    // Find all users with the same firstName + lastName
    const userModel = this.bidModel.db.model('User');
    const nameFilter: any = {};

    if (currentUser.firstName && currentUser.lastName) {
      nameFilter.firstName = currentUser.firstName.trim();
      nameFilter.lastName = currentUser.lastName.trim();
    } else if (currentUser.firstName) {
      nameFilter.firstName = currentUser.firstName.trim();
    } else if (currentUser.lastName) {
      nameFilter.lastName = currentUser.lastName.trim();
    } else {
      nameFilter._id = currentUser._id;
    }

    const matchingUsers = await userModel
      .find(nameFilter)
      .select('_id')
      .exec();

    const matchingUserIds = matchingUsers.map((u: any) => u._id.toString());

    // Only allow viewing bids from users with matching firstName + lastName
    const bid = await this.bidModel
      .findOne({ _id: id, userId: { $in: matchingUserIds } })
      .populate('companyId')
      .populate('userId', 'email')
      .exec();
    if (!bid) {
      throw new NotFoundException('Bid not found');
    }
    return bid;
  }

  private stripCompanySuffixes(name: string): string {
    // Remove punctuation then strip common business suffixes that inflate similarity
    const SUFFIXES = [
      'technologies', 'technology',
      'incorporated', 'corporation',
      'solutions', 'consulting', 'partners', 'services', 'systems', 'global',
      'international', 'group', 'company', 'holdings',
      'corp', 'inc', 'llc', 'ltd', 'limited', 'co',
    ];

    let result = name.toLowerCase().replace(/[.,]/g, '').trim();

    // Remove suffixes that appear as separate words at the end (repeat until stable)
    let changed = true;
    while (changed) {
      changed = false;
      for (const suffix of SUFFIXES) {
        if (result.endsWith(' ' + suffix)) {
          result = result.slice(0, -(suffix.length + 1)).trim();
          changed = true;
        }
      }
    }

    return result || name.toLowerCase().trim(); // fallback to original if stripping removes everything
  }

  async findBidsByCompany(userId: string, companyName: string): Promise<any[]> {
    if (!companyName || !companyName.trim()) {
      return [];
    }

    const SIMILARITY_THRESHOLD = 0.7;

    const normalizedInput = companyName.trim().toLowerCase();
    const strippedInput = this.stripCompanySuffixes(companyName);

    // Fetch all bids for this user and extract company name from both top-level field and jobParsedJson
    // (older bids may only have it stored in jobParsedJson)
    const allBids = await this.bidModel
      .find({ userId })
      .select('_id jobTitle companyName jobParsedJson createdAt')
      .lean()
      .exec();

    if (!allBids || allBids.length === 0) {
      return [];
    }

    const matchedBids: any[] = [];

    for (const bid of allBids) {
      const effectiveName: string =
        (bid.companyName && bid.companyName.trim()) ||
        (bid.jobParsedJson?.companyName && bid.jobParsedJson.companyName.trim()) ||
        '';

      if (!effectiveName) continue;

      const normalizedStored = effectiveName.toLowerCase();
      const strippedStored = this.stripCompanySuffixes(effectiveName);

      // Compare stripped names (without common suffixes like "Technologies", "Inc", etc.)
      const similarity = stringSimilarity.compareTwoStrings(strippedInput, strippedStored);

      // Also check if one stripped name starts with the other (e.g. "Amazon" matches "Amazon Web Services")
      const startsWithMatch =
        strippedInput.length >= 4 &&
        (strippedStored.startsWith(strippedInput) ||
          strippedInput.startsWith(strippedStored));

      // Exact match on the full original name always wins
      const exactMatch = normalizedInput === normalizedStored;

      if (exactMatch || similarity >= SIMILARITY_THRESHOLD || startsWithMatch) {
        matchedBids.push({
          _id: bid._id,
          jobTitle: bid.jobTitle || bid.jobParsedJson?.jobTitle || 'Unknown Position',
          companyName: effectiveName,
          createdAt: bid.createdAt,
        });
      }
    }

    // Sort by date descending and return up to 10
    return matchedBids
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 10);
  }

  async toggleResponded(id: string, userId: string): Promise<BidDocument> {
    const bid = await this.findOne(id, userId);
    bid.responded = !bid.responded;
    return bid.save();
  }

  async updateStatus(id: string, userId: string, status: string): Promise<BidDocument> {
    const bid = await this.findOne(id, userId);
    bid.status = status;
    if (status === 'got_response' || status === 'interviewing' || status === 'completed') {
      bid.responded = true;
    } else if (status === 'pending' || status === 'rejected') {
      bid.responded = false;
    }
    return bid.save();
  }

  async updateNote(id: string, userId: string, note: string): Promise<BidDocument> {
    const bid = await this.findOne(id, userId);
    bid.note = note;
    return bid.save();
  }

  async remove(id: string, userId: string): Promise<void> {
    // findOne already filters by firstName + lastName, so this is secure
    const bid = await this.findOne(id, userId);
    await this.bidModel.findByIdAndDelete(id).exec();
  }

  async getDashboardStats(
    dateFrom?: string,
    dateTo?: string,
    userId?: string,
    currentUserId?: string,
  ): Promise<any> {
    // Build date filter
    // Frontend sends exact ISO timestamps representing start/end of the selected
    // day range in the user's local timezone (e.g. "2024-12-05T16:00:00.000Z" for
    // midnight Dec 6 in GMT+8). Parse directly — no UTC-midnight assumption needed.
    const dateFilter: any = {};
    if (dateFrom || dateTo) {
      dateFilter.createdAt = {};
      if (dateFrom) {
        dateFilter.createdAt.$gte = new Date(dateFrom);
      }
      if (dateTo) {
        dateFilter.createdAt.$lte = new Date(dateTo);
      }
    }

    // User filter: stats are for "Tyler Damron" (name group), not just one email.
    // Explicit userId (e.g. admin override) wins; else use all users with same name from settings.
    const effectiveUserId = userId && String(userId).trim() ? userId.trim() : undefined;
    if (effectiveUserId) {
      dateFilter.userId = effectiveUserId;
    } else if (currentUserId) {
      const currentUser = await this.usersService.findById(currentUserId);
      if (currentUser) {
        const userModel = this.bidModel.db.model('User');
        const nameFilter: any = {};
        if (currentUser.firstName && currentUser.lastName) {
          nameFilter.firstName = currentUser.firstName.trim();
          nameFilter.lastName = currentUser.lastName.trim();
        } else if (currentUser.firstName) {
          nameFilter.firstName = currentUser.firstName.trim();
        } else if (currentUser.lastName) {
          nameFilter.lastName = currentUser.lastName.trim();
        } else {
          nameFilter._id = currentUser._id;
        }
        const matchingUsers = await userModel.find(nameFilter).select('_id').exec();
        const matchingUserIds = matchingUsers.map((u: any) => u._id.toString());
        dateFilter.userId = { $in: matchingUserIds };
      }
    }

    const totalBids = await this.bidModel.countDocuments(dateFilter).exec();
    const respondedBids = await this.bidModel
      .countDocuments({ ...dateFilter, responded: true })
      .exec();

    // For unique companies, use companyName field instead of companyId
    const bidsWithCompanies = await this.bidModel.find(dateFilter).select('companyName').exec();
    const uniqueCompanies = new Set(
      bidsWithCompanies.map((bid) => bid.companyName).filter((name) => name && name.trim() !== ''),
    ).size;

    const [avgResult, statusResult, userIds] = await Promise.all([
      this.bidModel
        .aggregate([{ $match: dateFilter }, { $group: { _id: null, avgScore: { $avg: '$atsScore' } } }])
        .exec(),
      this.bidModel
        .aggregate<{ _id: string; count: number }>([
          { $match: dateFilter },
          { $group: { _id: { $ifNull: ['$status', 'pending'] }, count: { $sum: 1 } } },
        ])
        .exec(),
      this.bidModel.distinct('userId', dateFilter).exec(),
    ]);

    const statusCounts = {
      pending: 0,
      got_response: 0,
      interviewing: 0,
      completed: 0,
      rejected: 0,
    };
    const allowed = Object.keys(statusCounts);
    for (const row of statusResult) {
      const s = allowed.includes(row._id) ? row._id : 'pending';
      statusCounts[s] = row.count;
    }

    const distinctUsers = Array.isArray(userIds) ? userIds.length : 0;

    return {
      totalBids,
      respondedBids,
      uniqueCompanies,
      avgAtsScore: avgResult[0]?.avgScore ?? 0,
      statusCounts,
      distinctUsers,
    };
  }

  async generateQnAAnswer(
    bidId: string,
    userId: string,
    question: string,
  ): Promise<{ answer: string }> {
    if (!question || question.trim().length === 0) {
      throw new BadRequestException('Question is required');
    }

    // Get the bid (findOne already filters by firstName + lastName)
    const bid = await this.findOne(bidId, userId);

    // Get resume text - use tailored resume if available, otherwise get default resume from user
    let resumeText: string;
    
    if (bid.tailoredResumeDocxUrl) {
      // Use the tailored resume from the bid
      resumeText = await this.filesService.parseDocxToText(bid.tailoredResumeDocxUrl);
    } else {
      // Fall back to user's default resume
      const user = await this.usersService.findById(userId);
      if (!user) {
        throw new NotFoundException('User not found');
      }
      
      const resumeUrl = user.defaultResumeDocxUrl || user.templateResumeDocxUrl;
      if (!resumeUrl) {
        throw new BadRequestException('No resume available. Please upload a resume in settings.');
      }
      
      resumeText = await this.filesService.parseDocxToText(resumeUrl);
    }

    // Get job description
    const jobDescription = bid.jobRawText || '';

    // Generate answer using OpenAI
    const answer = await this.openAIService.generateQnAAnswer(
      question,
      resumeText,
      jobDescription,
    );

    // Save Q&A interaction to database
    const qna = new this.qnaModel({
      bidId: new Types.ObjectId(bidId),
      userId: new Types.ObjectId(userId),
      question: question.trim(),
      answer: answer,
    });
    await qna.save();

    return { answer };
  }

  async getQnAHistory(bidId: string, userId: string): Promise<QnADocument[]> {
    // Verify the bid exists and belongs to the user (findOne already filters by firstName + lastName)
    await this.findOne(bidId, userId);

    // Get all Q&A interactions for this bid
    const qnas = await this.qnaModel
      .find({
        bidId: new Types.ObjectId(bidId),
        userId: new Types.ObjectId(userId),
      })
      .sort({ createdAt: -1 })
      .exec();

    return qnas;
  }

  async getWeeklyReport(dateFrom: string, dateTo: string, status?: string): Promise<any> {
    const allUsers = await this.usersService.findAll();
    const adminEmail = this.usersService.getAdminEmail();
    const users = allUsers.filter((user) => user.email !== adminEmail);

    const start = new Date(dateFrom);
    const end = new Date(dateTo);

    // Build dates array for the range (inclusive), capped at 62 days
    const dates: string[] = [];
    const cap = 62;
    const current = new Date(start);
    while (current <= end && dates.length < cap) {
      dates.push(current.toISOString().split('T')[0]);
      current.setDate(current.getDate() + 1);
    }

    const validStatuses = ['pending', 'got_response', 'interviewing', 'completed', 'rejected'];

    // One aggregation: group by userId and status for bids in range (always all statuses)
    const match: any = { createdAt: { $gte: start, $lte: end } };
    const agg = await this.bidModel
      .aggregate<{ _id: { userId: string; status: string }; count: number }>([
        { $match: match },
        { $group: { _id: { userId: { $toString: '$userId' }, status: { $ifNull: ['$status', 'pending'] } }, count: { $sum: 1 } } },
      ])
      .exec();

    const byUser = new Map<string, { total: number; statusCounts: Record<string, number> }>();
    for (const row of agg) {
      const uid = row._id.userId;
      if (!byUser.has(uid)) {
        byUser.set(uid, { total: 0, statusCounts: { pending: 0, got_response: 0, interviewing: 0, completed: 0, rejected: 0 } });
      }
      const rec = byUser.get(uid)!;
      const s = validStatuses.includes(row._id.status) ? row._id.status : 'pending';
      rec.statusCounts[s] = row.count;
      rec.total += row.count;
    }

    const userData: any[] = [];
    for (const user of users) {
      const uid = (user._id as any).toString();
      const counts = byUser.get(uid) ?? { total: 0, statusCounts: { pending: 0, got_response: 0, interviewing: 0, completed: 0, rejected: 0 } };
      if (status && validStatuses.includes(status) && (counts.statusCounts[status] ?? 0) === 0) continue;
      userData.push({
        userId: uid,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        total: counts.total,
        statusCounts: counts.statusCounts,
      });
    }

    return { dates, userData };
  }

  async createBulk(bids: any[]): Promise<{ message: string, statusCode: number }> {
    console.log('[Bids] Creating bulk bids');
    // Find user by email
    const user = await this.usersService.findByEmail('rim@gmail.com');
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const userId = (user._id as any).toString();

    if (!Array.isArray(bids) || bids.length === 0) {
      throw new BadRequestException('Bids array is required and cannot be empty');
    }

    let createdCount = 0;

    // Save bids one by one - data structure matches Bid schema exactly
    for (const bidData of bids) {
      try {
        // Ensure userId is set correctly, use incoming data as-is
        const bidToSave = {
          ...bidData,
          userId: userId,
        };

        // Create and save bid directly
        const bid = new this.bidModel(bidToSave);
        await bid.save();
        createdCount++;
      } catch (error) {
        console.error('[Bids] Error creating bulk bid:', error);
        // Continue with next bid even if one fails
      }
    }

    return {
      message: `${createdCount} new bids created.`,
      statusCode: 200
    };
  }
}

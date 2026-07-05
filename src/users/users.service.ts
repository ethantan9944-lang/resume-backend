import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { OpenAIService } from '../openai/openai.service';
import {
  DEFAULT_JOB_SITES,
  OTHER_JOB_SITE,
  buildJobSiteOptions,
  findJobSiteInOptions,
} from './job-sites.constants';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private config: ConfigService,
    private openaiService: OpenAIService,
  ) {}

  getAdminEmail(): string {
    return this.config.get<string>('ADMIN_EMAIL') ?? 'admin@gmail.com';
  }

  async create(email: string, password: string): Promise<UserDocument> {
    const passwordHash = await bcrypt.hash(password, 10);
    const user = new this.userModel({
      email,
      passwordHash,
    });
    return user.save();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase() }).exec();
  }

  async findById(id: string): Promise<UserDocument | null> {
    return this.userModel.findById(id).exec();
  }

  async updateResumeUrls(
    userId: string,
    originalResumeUrl?: string,
    templateResumeUrl?: string,
    defaultResumeUrl?: string,
  ): Promise<UserDocument> {
    const update: any = {};
    if (originalResumeUrl) {
      update.originalResumeDocxUrl = originalResumeUrl;
    }
    if (templateResumeUrl) {
      update.templateResumeDocxUrl = templateResumeUrl;
    }
    if (defaultResumeUrl) {
      update.defaultResumeDocxUrl = defaultResumeUrl;
    }
    return this.userModel
      .findByIdAndUpdate(userId, update, { new: true })
      .exec();
  }

  async verifyPassword(
    password: string,
    passwordHash: string,
  ): Promise<boolean> {
    return bcrypt.compare(password, passwordHash);
  }

  async updateProfile(
    userId: string,
    firstName?: string,
    lastName?: string,
    resumeExperienceType?: number,
  ): Promise<UserDocument> {
    const update: any = {};
    if (firstName !== undefined) {
      update.firstName = firstName?.trim() || null;
    }
    if (lastName !== undefined) {
      update.lastName = lastName?.trim() || null;
    }
    if (resumeExperienceType !== undefined) {
      if (resumeExperienceType !== 1 && resumeExperienceType !== 2) {
        throw new BadRequestException('resumeExperienceType must be 1 or 2');
      }
      update.resumeExperienceType = resumeExperienceType;
    }
    return this.userModel
      .findByIdAndUpdate(userId, update, { new: true })
      .exec();
  }

  async findAll(): Promise<UserDocument[]> {
    // _id is always included in Mongoose documents, even when using select
    return this.userModel.find().select('email firstName lastName').exec();
  }

  getJobSiteSettingsForUser(user: UserDocument | null) {
    const customJobSites = user?.customJobSites || [];
    const options = buildJobSiteOptions(customJobSites);
    const lastJobSite = user?.lastJobSite && options.includes(user.lastJobSite)
      ? user.lastJobSite
      : DEFAULT_JOB_SITES[0];

    return { options, lastJobSite };
  }

  async getJobSiteSettings(userId: string) {
    const user = await this.findById(userId);
    return this.getJobSiteSettingsForUser(user);
  }

  async updateJobSiteSettings(
    userId: string,
    params: { lastJobSite?: string; addCustomSite?: string },
  ) {
    const user = await this.findById(userId);
    if (!user) {
      throw new BadRequestException('User not found');
    }

    const customJobSites = [...(user.customJobSites || [])];
    let options = buildJobSiteOptions(customJobSites);

    if (params.addCustomSite?.trim()) {
      const candidate = params.addCustomSite.trim();
      const existing = findJobSiteInOptions(candidate, options);
      if (
        !existing
        && candidate !== OTHER_JOB_SITE
        && !(DEFAULT_JOB_SITES as readonly string[]).includes(candidate)
        && !customJobSites.some((site) => findJobSiteInOptions(site, [candidate]))
      ) {
        customJobSites.push(candidate);
        options = buildJobSiteOptions(customJobSites);
      }
    }

    let lastJobSite = user.lastJobSite || DEFAULT_JOB_SITES[0];
    if (params.lastJobSite?.trim()) {
      const requested = params.lastJobSite.trim();
      const existing = findJobSiteInOptions(requested, options);
      if (existing) {
        lastJobSite = existing;
      } else if (requested !== OTHER_JOB_SITE) {
        if (
          !(DEFAULT_JOB_SITES as readonly string[]).includes(requested)
          && !customJobSites.some((site) => findJobSiteInOptions(site, [requested]))
        ) {
          customJobSites.push(requested);
          options = buildJobSiteOptions(customJobSites);
        }
        lastJobSite = findJobSiteInOptions(requested, options) || requested;
      }
    }

    const updated = await this.userModel
      .findByIdAndUpdate(
        userId,
        { customJobSites, lastJobSite },
        { new: true },
      )
      .exec();

    return this.getJobSiteSettingsForUser(updated);
  }

  async matchJobSiteInput(userId: string, input: string) {
    const user = await this.findById(userId);
    const { options } = this.getJobSiteSettingsForUser(user);
    const selectable = options.filter((option) => option !== OTHER_JOB_SITE);

    const direct = findJobSiteInOptions(input, options);
    if (direct) {
      return { match: direct };
    }

    const aiMatch = await this.openaiService.matchJobSite(input, options);
    if (!aiMatch) {
      return { match: null };
    }

    const canonical = findJobSiteInOptions(aiMatch, options) || aiMatch;
    return { match: selectable.includes(canonical) ? canonical : null };
  }

  async deleteById(id: string): Promise<void> {
    const user = await this.userModel.findById(id).exec();
    if (!user) {
      return;
    }
    if (user.email === this.getAdminEmail()) {
      throw new BadRequestException('Cannot delete admin user');
    }
    await this.userModel.findByIdAndDelete(id).exec();
  }

  async ensureAdminUser(): Promise<void> {
    const adminEmail = this.getAdminEmail();
    const adminPassword = this.config.get<string>('ADMIN_PASSWORD') ?? 'pni123$';

    const existingAdmin = await this.findByEmail(adminEmail);
    if (!existingAdmin) {
      await this.create(adminEmail, adminPassword);
      console.log(`Admin user created: ${adminEmail}`);
    } else {
      if (this.config.get<string>('ADMIN_PASSWORD')) {
        const hash = await bcrypt.hash(adminPassword, 10);
        await this.userModel.findByIdAndUpdate(existingAdmin._id, { passwordHash: hash }).exec();
        console.log(`Admin password updated for: ${adminEmail}`);
      } else {
        console.log(`Admin user already exists: ${adminEmail}`);
      }
    }
  }
}


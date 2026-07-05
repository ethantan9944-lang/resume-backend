import { Controller, Post, Get, UseGuards, UseInterceptors, UploadedFile, Body } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService } from './users.service';
import { FilesService } from '../files/files.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateJobSitesDto } from './dto/update-job-sites.dto';
import { MatchJobSiteDto } from './dto/match-job-site.dto';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private usersService: UsersService,
    private filesService: FilesService,
  ) {}

  @Post('settings/resume')
  @UseInterceptors(FileInterceptor('file'))
  async uploadResume(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: any,
    @Body('type') type: 'template' | 'default',
  ) {
    if (!file) {
      throw new Error('No file uploaded');
    }

    if (type !== 'template' && type !== 'default') {
      throw new Error('Type must be either "template" or "default"');
    }

    const fileUrl = await this.filesService.saveFile(file, user.userId);
    
    if (type === 'template') {
      await this.usersService.updateResumeUrls(user.userId, undefined, fileUrl, undefined);
    } else {
      await this.usersService.updateResumeUrls(user.userId, undefined, undefined, fileUrl);
    }

    return { url: fileUrl, type };
  }

  @Get('settings')
  async getSettings(@CurrentUser() user: any) {
    const userDoc = await this.usersService.findById(user.userId);
    return {
      email: userDoc?.email,
      firstName: userDoc?.firstName,
      lastName: userDoc?.lastName,
      templateResumeDocxUrl: userDoc?.templateResumeDocxUrl,
      defaultResumeDocxUrl: userDoc?.defaultResumeDocxUrl,
      resumeExperienceType: userDoc?.resumeExperienceType ?? 1,
    };
  }

  @Post('settings/profile')
  async updateProfile(
    @CurrentUser() user: any,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(
      user.userId,
      updateProfileDto.firstName,
      updateProfileDto.lastName,
      updateProfileDto.resumeExperienceType,
    );
  }

  @Get('settings/job-sites')
  async getJobSiteSettings(@CurrentUser() user: any) {
    return this.usersService.getJobSiteSettings(user.userId);
  }

  @Post('settings/job-sites')
  async updateJobSiteSettings(
    @CurrentUser() user: any,
    @Body() dto: UpdateJobSitesDto,
  ) {
    return this.usersService.updateJobSiteSettings(user.userId, dto);
  }

  @Post('settings/job-sites/match')
  async matchJobSite(
    @CurrentUser() user: any,
    @Body() dto: MatchJobSiteDto,
  ) {
    return this.usersService.matchJobSiteInput(user.userId, dto.input);
  }

  @Get()
  async findAll() {
    const users = await this.usersService.findAll();
    return users.map((user) => ({
      id: (user._id as any).toString(),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      displayName: user.firstName && user.lastName 
        ? `${user.firstName} ${user.lastName} (${user.email})`
        : user.email,
    }));
  }
}


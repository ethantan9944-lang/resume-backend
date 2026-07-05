import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  UseGuards,
  Query,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { BidsService } from './bids.service';
import { CreateBidDto } from './dto/create-bid.dto';
import { FilterBidsDto } from './dto/filter-bids.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { UpdateNoteDto } from './dto/update-note.dto';
import { ParseJobDto } from './dto/parse-job.dto';

@Controller('bids')
export class BidsController {
  constructor(private bidsService: BidsService) {}

  @Post('parse-job')
  @UseGuards(JwtAuthGuard)
  async parseJob(@Body() dto: ParseJobDto) {
    return this.bidsService.parseJobPreview(dto.jobRawText);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  async create(@CurrentUser() user: any, @Body() createBidDto: CreateBidDto) {
    return this.bidsService.create(user.userId, createBidDto);
  }

  @Post('bulk')
  async createBulk(@Body() bids: any[]) {
    return this.bidsService.createBulk(bids);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  async findAll(
    @CurrentUser() user: any,
    @Query() filterDto: FilterBidsDto,
  ) {
    return this.bidsService.findAll(user.userId, filterDto);
  }

  @Get('dashboard')
  @UseGuards(JwtAuthGuard)
  async getDashboard(
    @CurrentUser() user: any,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('userId') userId?: string,
  ) {
    return this.bidsService.getDashboardStats(dateFrom, dateTo, userId, user.userId);
  }

  @Get('report/weekly')
  @UseGuards(JwtAuthGuard)
  async getWeeklyReport(
    @CurrentUser() user: any,
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('status') status?: string,
  ) {
    return this.bidsService.getWeeklyReport(dateFrom, dateTo, status || undefined);
  }

  @Get('check-company/:companyName')
  @UseGuards(JwtAuthGuard)
  async checkCompanyBids(
    @CurrentUser() user: any,
    @Param('companyName') companyName: string,
  ) {
    return this.bidsService.findBidsByCompany(user.userId, companyName);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.bidsService.findOne(id, user.userId);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard)
  async updateStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return this.bidsService.updateStatus(id, user.userId, dto.status);
  }

  @Patch(':id/note')
  @UseGuards(JwtAuthGuard)
  async updateNote(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateNoteDto,
  ) {
    return this.bidsService.updateNote(id, user.userId, dto.note);
  }

  @Patch(':id/toggle-responded')
  @UseGuards(JwtAuthGuard)
  async toggleResponded(@CurrentUser() user: any, @Param('id') id: string) {
    return this.bidsService.toggleResponded(id, user.userId);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  async remove(@CurrentUser() user: any, @Param('id') id: string) {
    await this.bidsService.remove(id, user.userId);
    return { message: 'Bid deleted successfully' };
  }

  @Post(':id/regenerate-resume')
  @UseGuards(JwtAuthGuard)
  async regenerateResume(@CurrentUser() user: any, @Param('id') id: string) {
    return this.bidsService.regenerateResume(id, user.userId);
  }

  @Post(':id/regenerate-cover-letter')
  @UseGuards(JwtAuthGuard)
  async regenerateCoverLetter(@CurrentUser() user: any, @Param('id') id: string) {
    return this.bidsService.regenerateCoverLetter(id, user.userId);
  }

  @Get(':id/qna')
  @UseGuards(JwtAuthGuard)
  async getQnAHistory(@CurrentUser() user: any, @Param('id') id: string) {
    return this.bidsService.getQnAHistory(id, user.userId);
  }

  @Post(':id/qna')
  @UseGuards(JwtAuthGuard)
  async generateQnAAnswer(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { question: string },
  ) {
    return this.bidsService.generateQnAAnswer(id, user.userId, body.question);
  }
}


import { Controller, Post, Get, Body, UseGuards, Query } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { QuestionsService } from './questions.service';

@Controller('questions')
@UseGuards(JwtAuthGuard)
export class QuestionsController {
  constructor(private questionsService: QuestionsService) {}

  @Post()
  async create(
    @CurrentUser() user: any,
    @Body('company') company: string,
    @Body('question') question: string,
  ) {
    return this.questionsService.create(user.userId, company, question);
  }

  @Get()
  async findByCompany(@Query('company') company: string) {
    return this.questionsService.findByCompany(company);
  }
}

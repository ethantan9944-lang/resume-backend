import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ConflictException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AdminGuard } from '../common/guards/admin.guard';
import { UsersService } from '../users/users.service';
import { BidsService } from '../bids/bids.service';
import { AdminCreateUserDto } from './dto/create-user.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private usersService: UsersService,
    private bidsService: BidsService,
  ) {}

  @Get('users')
  async listUsers() {
    const users = await this.usersService.findAll();
    return users.map((u) => ({
      id: (u._id as any).toString(),
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
    }));
  }

  @Post('users')
  async createUser(@Body() dto: AdminCreateUserDto) {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('User with this email already exists');
    }
    const user = await this.usersService.create(dto.email, dto.password);
    return {
      id: (user._id as any).toString(),
      email: user.email,
    };
  }

  @Delete('users/:id')
  async deleteUser(@Param('id') id: string) {
    await this.usersService.deleteById(id);
    return { message: 'User deleted' };
  }

  @Get('bids')
  async listBids(
    @Query('userId') userId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('company') company?: string,
    @Query('country') country?: string,
    @Query('jobTitle') jobTitle?: string,
    @Query('jobDescription') jobDescription?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.bidsService.findAllForAdmin({
      userId: userId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      company: company || undefined,
      country: country || undefined,
      jobTitle: jobTitle || undefined,
      jobDescription: jobDescription || undefined,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('stats')
  async getStats(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('userId') userId?: string,
  ) {
    return this.bidsService.getDashboardStats(
      dateFrom || undefined,
      dateTo || undefined,
      userId || undefined,
    );
  }
}

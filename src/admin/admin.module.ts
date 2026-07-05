import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { UsersModule } from '../users/users.module';
import { BidsModule } from '../bids/bids.module';

@Module({
  imports: [UsersModule, BidsModule],
  controllers: [AdminController],
})
export class AdminModule {}

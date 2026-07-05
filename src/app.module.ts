import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { FilesModule } from './files/files.module';
import { OpenAIModule } from './openai/openai.module';
import { BidsModule } from './bids/bids.module';
import { CompaniesModule } from './companies/companies.module';
import { QuestionsModule } from './questions/questions.module';
import { DocxModule } from './docx/docx.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    MongooseModule.forRoot(process.env.MONGODB_URI || 'mongodb://localhost:27017/job-bidding'),
    AuthModule,
    UsersModule,
    FilesModule,
    OpenAIModule,
    BidsModule,
    CompaniesModule,
    QuestionsModule,
    DocxModule,
    AdminModule,
  ],
})
export class AppModule {}


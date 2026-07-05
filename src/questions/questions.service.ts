import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Question, QuestionDocument } from './schemas/question.schema';
import { UsersService } from '../users/users.service';

@Injectable()
export class QuestionsService {
  constructor(
    @InjectModel(Question.name) private questionModel: Model<QuestionDocument>,
    private usersService: UsersService,
  ) {}

  async create(userId: string, company: string, question: string): Promise<QuestionDocument> {
    const questionDoc = new this.questionModel({
      userId: new Types.ObjectId(userId),
      company,
      question,
    });
    return questionDoc.save();
  }

  async findByCompany(company: string): Promise<Array<{
    _id: any;
    userId: any;
    company: string;
    question: string;
    createdAt?: Date;
    updatedAt?: Date;
    userEmail: string;
    userName: string;
  }>> {
    const questions = await this.questionModel
      .find({ company })
      .sort({ createdAt: -1 })
      .exec();

    // Populate user information
    const questionsWithUser = await Promise.all(
      questions.map(async (q) => {
        const user = await this.usersService.findById((q.userId as any).toString());
        const questionObj = q.toObject() as any;
        return {
          _id: questionObj._id,
          userId: questionObj.userId,
          company: questionObj.company,
          question: questionObj.question,
          createdAt: questionObj.createdAt,
          updatedAt: questionObj.updatedAt,
          userEmail: user?.email || '',
          userName: user?.firstName && user?.lastName
            ? `${user.firstName} ${user.lastName}`
            : user?.email || 'Unknown',
        };
      }),
    );

    return questionsWithUser;
  }
}

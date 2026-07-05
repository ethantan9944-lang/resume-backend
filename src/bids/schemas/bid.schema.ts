import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type BidDocument = Bid & Document;

@Schema({ timestamps: true })
export class Bid {
  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  userId: Types.ObjectId;

  @Prop()
  jobTitle?: string;

  @Prop()
  companyName?: string;

  @Prop({ type: Types.ObjectId, ref: 'Company' })
  companyId?: Types.ObjectId;

  @Prop({ required: true })
  jobRawText: string;

  @Prop({ type: Object })
  jobParsedJson?: any;

  @Prop()
  tailoredResumeDocxUrl?: string;

  @Prop()
  coverLetterText?: string;

  @Prop()
  atsScore?: number;

  @Prop({ type: [String] })
  matchedKeywords?: string[];

  @Prop({ type: [String] })
  missingKeywords?: string[];

  @Prop({ default: false })
  responded: boolean;

  /** Application status: pending | got_response | interviewing | completed | rejected */
  @Prop({ type: String, enum: ['pending', 'got_response', 'interviewing', 'completed', 'rejected'], default: 'pending' })
  status: string;

  @Prop({ default: '' })
  note?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const BidSchema = SchemaFactory.createForClass(Bid);


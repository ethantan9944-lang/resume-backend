import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type UserDocument = User & Document;

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, unique: true, lowercase: true })
  email: string;

  @Prop({ required: true })
  passwordHash: string;

  @Prop()
  firstName?: string;

  @Prop()
  lastName?: string;

  @Prop()
  originalResumeDocxUrl?: string;

  @Prop()
  templateResumeDocxUrl?: string;

  @Prop()
  defaultResumeDocxUrl?: string;

  /** 1 = classic experience bullets; 2 = Technologies Used + Role + Key Achievements blocks */
  @Prop({ type: Number, default: 1, enum: [1, 2] })
  resumeExperienceType?: number;

  @Prop({ type: [String], default: [] })
  customJobSites?: string[];

  @Prop()
  lastJobSite?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);


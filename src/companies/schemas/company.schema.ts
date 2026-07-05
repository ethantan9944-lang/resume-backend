import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CompanyDocument = Company & Document;

@Schema({ timestamps: true })
export class Company {
  @Prop({ required: true, unique: true, index: true })
  normalizedDomain: string;

  @Prop()
  originalUrl?: string;

  @Prop()
  name?: string;

  @Prop()
  summary?: string;

  @Prop()
  industry?: string;

  @Prop()
  location?: string;

  @Prop()
  rawScrapedText?: string;
}

export const CompanySchema = SchemaFactory.createForClass(Company);


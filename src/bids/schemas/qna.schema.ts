import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type QnADocument = QnA & Document;

@Schema({ timestamps: true })
export class QnA {
  @Prop({ required: true, type: Types.ObjectId, ref: 'Bid' })
  bidId: Types.ObjectId;

  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  userId: Types.ObjectId;

  @Prop({ required: true })
  question: string;

  @Prop({ required: true })
  answer: string;
}

export const QnASchema = SchemaFactory.createForClass(QnA);

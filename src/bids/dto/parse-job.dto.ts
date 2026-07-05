import { IsNotEmpty, IsString } from 'class-validator';

export class ParseJobDto {
  @IsNotEmpty()
  @IsString()
  jobRawText: string;
}

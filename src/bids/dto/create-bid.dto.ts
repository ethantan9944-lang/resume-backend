import { IsString, IsOptional, IsNotEmpty, IsBoolean } from 'class-validator';

export class CreateBidDto {
  @IsOptional()
  @IsString()
  jobUrl?: string;

  @IsNotEmpty()
  @IsString()
  companyName: string;

  @IsNotEmpty()
  @IsString()
  jobRawText: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsBoolean()
  generateResume?: boolean;

  @IsOptional()
  @IsBoolean()
  generateCoverLetter?: boolean;

  @IsOptional()
  @IsBoolean()
  forceClearanceCheck?: boolean;

  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;

  @IsOptional()
  @IsString()
  note?: string;
}


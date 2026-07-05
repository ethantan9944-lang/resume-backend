import { IsNotEmpty, IsString } from 'class-validator';

export class MatchJobSiteDto {
  @IsNotEmpty()
  @IsString()
  input: string;
}

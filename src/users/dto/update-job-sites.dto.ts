import { IsOptional, IsString } from 'class-validator';

export class UpdateJobSitesDto {
  @IsOptional()
  @IsString()
  lastJobSite?: string;

  @IsOptional()
  @IsString()
  addCustomSite?: string;
}

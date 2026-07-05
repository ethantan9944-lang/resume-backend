import { IsIn } from 'class-validator';

export class UpdateStatusDto {
  @IsIn(['pending', 'got_response', 'interviewing', 'completed', 'rejected'])
  status: string;
}

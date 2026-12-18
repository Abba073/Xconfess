import { AppealStatus } from '../entities/appeal.entity';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateAppealDto {
  @IsIn(['confession', 'comment', 'report', 'account'])
  targetType: 'confession' | 'comment' | 'report' | 'account';

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  targetId: string;

  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsOptional()
  evidenceUrls?: string[];
}

export class ResolveAppealDto {
  decision: 'APPROVED' | 'REJECTED';
  statusExplanation: string;
  internalNotes?: string;
}

export interface UserAppealView {
  id: string;
  targetType: string;
  targetId: string;
  status: AppealStatus;
  statusExplanation: string;
  slaDeadline: Date;
  isEscalated: boolean;
  createdAt: Date;
  resolvedAt?: Date;
}

import { ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { AppealService } from './appeal.service';
import { Appeal } from './entities/appeal.entity';
import { CreateAppealDto } from './dto/appeal.dto';

describe('AppealService account support appeals', () => {
  const appealRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };
  const service = new AppealService(
    appealRepository as unknown as Repository<Appeal>,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('only allows a user to appeal restrictions on their own account', async () => {
    const request: CreateAppealDto = {
      targetType: 'account',
      targetId: 'other-user',
      reason: 'Please review this account restriction.',
    };

    await expect(service.submitAppeal('current-user', request)).rejects.toThrow(
      ForbiddenException,
    );
    expect(appealRepository.findOne).not.toHaveBeenCalled();
  });
});

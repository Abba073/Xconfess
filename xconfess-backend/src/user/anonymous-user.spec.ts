import { AnonymousUser } from './entities/anonymous-user.entity';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHmac } from 'crypto';
import { InternalServerErrorException } from '@nestjs/common';
import { AnonymousUserService } from './anonymous-user.service';
import { UserAnonymousUser } from './entities/user-anonymous-link.entity';

describe('AnonymousUser privacy', () => {
  it('should not have any userId or PII fields', () => {
    const anon = new AnonymousUser();
    expect(anon).not.toHaveProperty('userId');
    expect(anon).not.toHaveProperty('user');
    expect(Object.keys(anon)).toEqual(
      expect.arrayContaining(['id', 'createdAt']),
    );
  });
});

describe('AnonymousUserService wallet fingerprints', () => {
  const walletAddress = `G${'A'.repeat(55)}`;

  async function createService(appSecret?: string) {
    const anonymousRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 'anonymous-id', ...value })),
    };
    const linkRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnonymousUserService,
        {
          provide: getRepositoryToken(AnonymousUser),
          useValue: anonymousRepository,
        },
        {
          provide: getRepositoryToken(UserAnonymousUser),
          useValue: linkRepository,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === 'app.appSecret' ? appSecret : undefined,
            ),
          },
        },
      ],
    }).compile();
    return { service: module.get(AnonymousUserService), anonymousRepository };
  }

  it('uses a keyed fingerprint for wallet identity lookups', async () => {
    const appSecret = 'test-secret-with-sufficient-entropy';
    const { service, anonymousRepository } = await createService(appSecret);

    await service.create(walletAddress);

    expect(anonymousRepository.create).toHaveBeenCalledWith({
      walletFingerprint: createHmac('sha256', appSecret)
        .update(walletAddress)
        .digest('hex'),
    });
  });

  it('fails closed instead of storing a correlatable unkeyed wallet hash', async () => {
    const { service, anonymousRepository } = await createService();

    await expect(service.create(walletAddress)).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(anonymousRepository.create).not.toHaveBeenCalled();
  });
});

import { ConflictException } from '@nestjs/common';
import {
  DuplicateStudentNicknameError,
  GamificationRepository,
  type StudentProfileRecord,
  type UpsertStudentProfileData,
} from '../db';
import { GamificationService } from './gamification.service';

const USER_ID = '44444444-4444-4444-8444-444444444444';

class FakeGamificationRepository extends GamificationRepository {
  profile: StudentProfileRecord | null = null;
  duplicate = false;

  async findStudentProfileByUserId(): Promise<StudentProfileRecord | null> {
    return this.profile;
  }

  async upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    if (this.duplicate) {
      throw new DuplicateStudentNicknameError();
    }
    this.profile = {
      userId,
      nickname: data.nickname !== undefined ? data.nickname : (this.profile?.nickname ?? null),
      avatarId: data.avatarId !== undefined ? data.avatarId : (this.profile?.avatarId ?? null),
      updatedAt: new Date(),
    };
    return this.profile;
  }
}

describe('GamificationService', () => {
  let repository: FakeGamificationRepository;
  let service: GamificationService;

  beforeEach(() => {
    repository = new FakeGamificationRepository();
    service = new GamificationService(repository);
  });

  it('returns null nickname and avatar until the student sets a profile', async () => {
    await expect(service.getStudentProfile(USER_ID)).resolves.toEqual({
      nickname: null,
      avatarId: null,
    });
  });

  it('creates a profile and keeps omitted fields on a later patch', async () => {
    await expect(service.updateStudentProfile(USER_ID, { nickname: 'AlaKot' })).resolves.toEqual({
      nickname: 'AlaKot',
      avatarId: null,
    });
    await expect(service.updateStudentProfile(USER_ID, { avatarId: 'fox' })).resolves.toEqual({
      nickname: 'AlaKot',
      avatarId: 'fox',
    });
  });

  it('maps a duplicate nickname to 409 Conflict with the Polish message', async () => {
    repository.duplicate = true;

    await expect(service.updateStudentProfile(USER_ID, { nickname: 'AlaKot' })).rejects.toEqual(
      new ConflictException('Ten pseudonim jest już zajęty.'),
    );
  });
});

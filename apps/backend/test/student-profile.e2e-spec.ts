import type { INestApplication } from '@nestjs/common';
import type { Role } from '@gamification/shared';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_COOKIE_NAME } from '../src/auth/auth.constants';
import { RevokedTokensRepository } from '../src/auth/revoked-tokens.repository';
import { TokenService } from '../src/auth/token.service';
import {
  DuplicateStudentNicknameError,
  GamificationRepository,
  type CreateGroupRankData,
  type GroupProgressMemberRecord,
  type GroupRankRecord,
  type StudentProfileRecord,
  type UpdateGroupRankData,
  type UpsertStudentProfileData,
} from '../src/db';
import { setupApp } from '../src/setup-app';

const STUDENT = {
  id: '44444444-4444-4444-8444-444444444444',
  login: 'student1',
  role: 'student' as const,
};
const OTHER_STUDENT = {
  id: '55555555-5555-4555-8555-555555555555',
  login: 'student2',
  role: 'student' as const,
};
const LECTURER = {
  id: '11111111-1111-4111-8111-111111111111',
  login: 'lecturer1',
  role: 'lecturer' as const,
};
const ADMIN = {
  id: '33333333-3333-4333-8333-333333333333',
  login: 'admin1',
  role: 'admin' as const,
};

class InMemoryRevokedTokensRepository extends RevokedTokensRepository {
  async revoke(): Promise<void> {}
  async isRevoked(): Promise<boolean> {
    return false;
  }
}

class InMemoryGamificationRepository extends GamificationRepository {
  private profiles = new Map<string, StudentProfileRecord>();

  reset(): void {
    this.profiles = new Map();
  }

  async findStudentProfileByUserId(userId: string): Promise<StudentProfileRecord | null> {
    return this.profiles.get(userId) ?? null;
  }

  async upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    const current = this.profiles.get(userId);
    const nickname = data.nickname !== undefined ? data.nickname : (current?.nickname ?? null);
    const avatarId = data.avatarId !== undefined ? data.avatarId : (current?.avatarId ?? null);

    if (nickname) {
      const taken = [...this.profiles.values()].some(
        (profile) =>
          profile.userId !== userId &&
          profile.nickname !== null &&
          profile.nickname.toLowerCase() === nickname.toLowerCase(),
      );
      if (taken) {
        throw new DuplicateStudentNicknameError();
      }
    }

    const saved: StudentProfileRecord = {
      userId,
      nickname,
      avatarId,
      updatedAt: new Date(),
    };
    this.profiles.set(userId, saved);
    return saved;
  }

  async listGroupRanks(): Promise<GroupRankRecord[]> {
    return [];
  }

  async createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord> {
    void data;
    throw new Error('createGroupRank is not used in student profile tests');
  }

  async updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null> {
    void groupId;
    void rankId;
    void data;
    return null;
  }

  async deleteGroupRank(): Promise<boolean> {
    return false;
  }

  async listGroupProgressMembers(): Promise<GroupProgressMemberRecord[]> {
    return [];
  }
}

describe('Student profile (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let profiles: InMemoryGamificationRepository;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RevokedTokensRepository)
      .useClass(InMemoryRevokedTokensRepository)
      .overrideProvider(GamificationRepository)
      .useClass(InMemoryGamificationRepository)
      .compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();

    tokenService = moduleRef.get(TokenService);
    profiles = moduleRef.get(GamificationRepository) as InMemoryGamificationRepository;
  });

  beforeEach(() => {
    profiles.reset();
  });

  afterAll(async () => {
    await app?.close();
  });

  function cookieFor(user: { id: string; login: string; role: Role }): string {
    const token = tokenService.signAccessToken({
      userId: user.id,
      login: user.login,
      role: user.role,
    });
    return `${AUTH_COOKIE_NAME}=${token}`;
  }

  it('returns nickname: null until the student sets a profile', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .expect(200);

    expect(res.body).toEqual({ nickname: null, avatarId: null });
  });

  it('lets a student set and edit nickname and avatarId', async () => {
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'AlaKot', avatarId: 'fox' })
      .expect(200)
      .expect({ nickname: 'AlaKot', avatarId: 'fox' });

    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'OlaKot' })
      .expect(200)
      .expect({ nickname: 'OlaKot', avatarId: 'fox' });

    const res = await request(app.getHttpServer())
      .get('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .expect(200);
    expect(res.body).toEqual({ nickname: 'OlaKot', avatarId: 'fox' });
  });

  it('rejects a nickname already used by another student, ignoring case', async () => {
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(OTHER_STUDENT))
      .send({ nickname: 'AlaKot' })
      .expect(200);

    const res = await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'alakot' })
      .expect(409);

    expect(res.body.message).toBe('Ten pseudonim jest już zajęty.');
  });

  it('lets a student keep their own nickname with different casing', async () => {
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'AlaKot' })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'alakot' })
      .expect(200)
      .expect({ nickname: 'alakot', avatarId: null });
  });

  it('preserves both fields after a conflicting or invalid edit', async () => {
    const api = request(app.getHttpServer());
    const path = '/api/student/profile';
    const cookie = cookieFor(STUDENT);
    const original = { nickname: 'Lis_123', avatarId: 'fox' };
    await api.patch(path).set('Cookie', cookie).send(original).expect(200);
    await api
      .patch(path)
      .set('Cookie', cookieFor(OTHER_STUDENT))
      .send({ nickname: 'Sowa' })
      .expect(200);

    await api
      .patch(path)
      .set('Cookie', cookie)
      .send({ nickname: 'sOWA', avatarId: 'owl' })
      .expect(409);
    await api.get(path).set('Cookie', cookie).expect(200).expect(original);
    await api
      .patch(path)
      .set('Cookie', cookie)
      .send({ nickname: ' Nowy', avatarId: 'cat' })
      .expect(400);
    await api.get(path).set('Cookie', cookie).expect(200).expect(original);

    await api
      .patch(path)
      .set('Cookie', cookie)
      .send({ avatarId: 'owl' })
      .expect(200)
      .expect({ ...original, avatarId: 'owl' });
  });

  it('rejects invalid nickname, unknown avatar and empty patch', async () => {
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ nickname: 'ab' })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({ avatarId: 'dragonfly' })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(STUDENT))
      .send({})
      .expect(400);
  });

  it('forbids lecturers and admins from reading or changing a student profile', async () => {
    await request(app.getHttpServer()).get('/api/student/profile').expect(401);
    await request(app.getHttpServer())
      .get('/api/student/profile')
      .set('Cookie', cookieFor(LECTURER))
      .expect(403);
    await request(app.getHttpServer())
      .patch('/api/student/profile')
      .set('Cookie', cookieFor(ADMIN))
      .send({ nickname: 'AdminNick' })
      .expect(403);
  });
});

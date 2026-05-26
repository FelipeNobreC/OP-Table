import type { User } from '@prisma/client';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import type { UserRepository, MatchHistoryPage } from '../repositories/user.repository.js';
import type { CreateProfileInput, UpdateProfileInput } from '../schemas/profile.schema.js';

export class ProfileService {
  constructor(private readonly users: UserRepository) {}

  /**
   * Create profile on first login.
   * `userId` must match the Supabase auth UID.
   */
  async createProfile(userId: string, input: CreateProfileInput): Promise<User> {
    // Check if the user already has a profile
    const existing = await this.users.findById(userId);
    if (existing) {
      throw new ConflictError('Profile already exists for this user');
    }

    // Validate nickname uniqueness
    const taken = await this.users.nicknameExists(input.nickname);
    if (taken) {
      throw new ConflictError(`Nickname "${input.nickname}" is already taken`);
    }

    return this.users.create({
      id: userId,
      nickname: input.nickname,
      avatarUrl: input.avatarUrl ?? null,
    });
  }

  async getMyProfile(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('Profile');
    return user;
  }

  async updateMyProfile(userId: string, input: UpdateProfileInput): Promise<User> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('Profile');

    if (input.nickname && input.nickname !== user.nickname) {
      const taken = await this.users.nicknameExists(input.nickname, userId);
      if (taken) {
        throw new ConflictError(`Nickname "${input.nickname}" is already taken`);
      }
    }

    return this.users.update(userId, {
      nickname: input.nickname,
      avatarUrl: input.avatarUrl,
    });
  }

  async getPublicProfile(nickname: string): Promise<User> {
    const user = await this.users.findByNickname(nickname);
    if (!user) throw new NotFoundError('Profile');
    return user;
  }

  async getMatchHistory(
    userId: string,
    limit: number,
    cursor?: string | undefined,
  ): Promise<MatchHistoryPage> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('Profile');

    return this.users.getMatchHistory(userId, limit, cursor);
  }
}

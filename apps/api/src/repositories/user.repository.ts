import type { PrismaClient, User, MatchHistory, Prisma } from '@prisma/client';

export interface CreateUserInput {
  id: string;
  nickname: string;
  avatarUrl?: string | null | undefined;
}

export interface UpdateUserInput {
  nickname?: string | undefined;
  avatarUrl?: string | null | undefined;
}

export interface MatchHistoryPage {
  items: Array<
    MatchHistory & {
      opponent: Pick<User, 'id' | 'nickname'>;
    }
  >;
  nextCursor: string | null;
}

export class UserRepository {
  constructor(private readonly db: PrismaClient) {}

  async findById(id: string): Promise<User | null> {
    return this.db.user.findUnique({ where: { id } });
  }

  async findByNickname(nickname: string): Promise<User | null> {
    return this.db.user.findUnique({ where: { nickname } });
  }

  async nicknameExists(nickname: string, excludeId?: string): Promise<boolean> {
    const user = await this.db.user.findFirst({
      where: {
        nickname,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    return user !== null;
  }

  async create(input: CreateUserInput): Promise<User> {
    return this.db.user.create({
      data: {
        id: input.id,
        nickname: input.nickname,
        avatarUrl: input.avatarUrl ?? null,
      },
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    const data: Prisma.UserUpdateInput = {};
    if (input.nickname !== undefined) data.nickname = input.nickname;
    if ('avatarUrl' in input) data.avatarUrl = input.avatarUrl ?? null;

    return this.db.user.update({ where: { id }, data });
  }

  async getMatchHistory(
    playerId: string,
    limit: number,
    cursor?: string | undefined,
  ): Promise<MatchHistoryPage> {
    const decodedCursor = cursor ? decodeCursor(cursor) : undefined;

    // Fetch one extra to detect if there's a next page
    const rows = await this.db.matchHistory.findMany({
      where: {
        playerId,
        ...(decodedCursor
          ? { playedAt: { lt: new Date(decodedCursor) } }
          : {}),
      },
      include: {
        opponent: { select: { id: true, nickname: true } },
      },
      orderBy: { playedAt: 'desc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const lastItem = items.at(-1);

    return {
      items,
      nextCursor:
        hasMore && lastItem ? encodeCursor(lastItem.playedAt.toISOString()) : null,
    };
  }
}

// ─── Cursor helpers ───────────────────────────────────────────────────────────

function encodeCursor(isoDate: string): string {
  return Buffer.from(isoDate).toString('base64url');
}

function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, 'base64url').toString('utf8');
}

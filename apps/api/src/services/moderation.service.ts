/**
 * ModerationService — reports and user blocks.
 *
 * Room-level actions (kick, panic) are handled in the rooms route because they
 * need access to the WebSocket broadcast helpers.
 */
import type { PrismaClient } from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import type { CreateReportBody } from '../schemas/moderation.schema.js';

export class ModerationService {
  constructor(private readonly db: PrismaClient) {}

  // ── Reports ────────────────────────────────────────────────────────────────

  async createReport(
    reporterId: string,
    body: CreateReportBody,
  ): Promise<{ id: string }> {
    if (reporterId === body.reportedUserId) {
      throw new ForbiddenError('You cannot report yourself');
    }

    // Verify the reported user exists
    const reported = await this.db.user.findUnique({
      where: { id: body.reportedUserId },
      select: { id: true },
    });
    if (!reported) throw new NotFoundError('Reported user');

    const report = await this.db.report.create({
      data: {
        reporterId,
        reportedUserId: body.reportedUserId,
        roomId: body.roomId ?? null,
        reason: body.reason,
        details: body.details ?? null,
        status: 'PENDING',
      },
      select: { id: true },
    });

    return { id: report.id };
  }

  // ── Blocks ─────────────────────────────────────────────────────────────────

  async blockUser(blockerId: string, blockedId: string): Promise<void> {
    if (blockerId === blockedId) {
      throw new ForbiddenError('You cannot block yourself');
    }

    // Verify the target user exists
    const target = await this.db.user.findUnique({
      where: { id: blockedId },
      select: { id: true },
    });
    if (!target) throw new NotFoundError('User');

    // Upsert — idempotent (block twice = still blocked)
    await this.db.userBlock.upsert({
      where: {
        blockerId_blockedId: { blockerId, blockedId },
      },
      create: { blockerId, blockedId },
      update: {},
    });
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<void> {
    const existing = await this.db.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId, blockedId } },
    });
    if (!existing) throw new NotFoundError('Block record');

    await this.db.userBlock.delete({
      where: { blockerId_blockedId: { blockerId, blockedId } },
    });
  }

  async listBlocks(
    blockerId: string,
  ): Promise<Array<{ blockedId: string; nickname: string; createdAt: string }>> {
    const blocks = await this.db.userBlock.findMany({
      where: { blockerId },
      include: { blocked: { select: { nickname: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return blocks.map((b) => ({
      blockedId: b.blockedId,
      nickname: b.blocked.nickname,
      createdAt: b.createdAt.toISOString(),
    }));
  }

  /**
   * Returns true if user A has blocked user B OR user B has blocked user A.
   * Used by RoomService.joinRoom to prevent blocked users from sharing a room.
   */
  async isBlocked(userA: string, userB: string): Promise<boolean> {
    const count = await this.db.userBlock.count({
      where: {
        OR: [
          { blockerId: userA, blockedId: userB },
          { blockerId: userB, blockedId: userA },
        ],
      },
    });
    return count > 0;
  }
}

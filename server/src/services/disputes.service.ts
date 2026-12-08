import { Container } from '../config/container';
import { Dispute, DisputeEvidence, DisputeFilters, DisputeSummary, DisputeResolution, DisputeStatus, isTerminalDisputeStatus } from '../utils/dispute.entity';
import { ConflictError, DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';

export interface DisputesFacade {
  raiseDispute(input: {
    bookingId: string;
    raisedBy: string;
    category: string;
    description: string;
    evidence?: Array<{ type: string; url: string; description: string }>;
  }): Promise<Dispute>;

  addEvidence(input: {
    disputeId: string;
    userId: string;
    type: string;
    url: string;
    description: string;
  }): Promise<DisputeEvidence>;

  assignDispute(disputeId: string, adminId: string): Promise<Dispute>;
  resolveDispute(input: {
    disputeId: string;
    adminId: string;
    decision: 'REFUND_RENTER_FULL' | 'REFUND_RENTER_PARTIAL' | 'REFUND_HOST_FULL' | 'REFUND_HOST_PARTIAL' | 'NO_REFUND' | 'SPLIT_REFUND' | 'HOST_PENALTY';
    reasoning: string;
    refundAmountPaise?: number;
    hostPenaltyPaise?: number;
  }): Promise<Dispute>;

  getDispute(disputeId: string, userId?: string): Promise<Dispute | null>;
  listDisputes(filters: DisputeFilters, cursor?: string, limit?: number): Promise<{ items: Dispute[]; nextCursor: string | null }>;
  getDisputeSummary(filters?: DisputeFilters): Promise<DisputeSummary>;
}

export function createDisputesFacade(container: Container): DisputesFacade {
  const useCases = new DisputesUseCases(container);

  return {
    async raiseDispute(input) { return useCases.raiseDispute(input); },
    async addEvidence(input) { return useCases.addEvidence(input); },

    async assignDispute(disputeId, adminId) { return useCases.assignDispute(disputeId, adminId); },
    async resolveDispute(input) { return useCases.resolveDispute(input); },

    async getDispute(disputeId, userId) { return useCases.getDispute(disputeId, userId); },
    async listDisputes(filters, cursor, limit) { return useCases.listDisputes(filters, cursor, limit); },
    async getDisputeSummary(filters) { return useCases.getDisputeSummary(filters); },
  };
}

interface DisputeMetadataEnvelope {
  evidence?: DisputeEvidence[];
  assignedAdminId?: string;
  decidedBy?: string;
  decision?: DisputeResolution['decision'];
  reasoning?: string;
  refundAmountPaise?: number;
  hostPenaltyPaise?: number;
  decidedAt?: Date | string;
}

export class DisputesUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }

  private getAdminPhoneSet(): string[] {
    return (this.config.ADMIN_PHONES || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
  }

  private async isAdminUser(userId: string): Promise<boolean> {
    const adminPhones = this.getAdminPhoneSet();
    if (adminPhones.length === 0) return false;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phoneE164: true },
    });
    return Boolean(user?.phoneE164 && adminPhones.includes(user.phoneE164.trim()));
  }

  async raiseDispute(input: {
    bookingId: string;
    raisedBy: string;
    category: string;
    description: string;
    evidence?: Array<{
      type: string;
      url: string;
      description: string;
    }>;
  }): Promise<Dispute> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: {
        renter: true,
        listing: { select: { hostId: true } },
      },
    });

    if (!booking) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
    }

    if (booking.renterId !== input.raisedBy && booking.listing.hostId !== input.raisedBy) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not a party to this booking');
    }

    const existing = await this.prisma.dispute.findFirst({
      where: {
        bookingId: input.bookingId,
        status: { notIn: ['RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT'] },
      },
    });

    if (existing) {
      throw new ConflictError('Active dispute already exists for this booking');
    }

    const disputableStatuses = [
      'CONFIRMED',
      'ACTIVE',
      'COMPLETED',
      'EXPIRED',
      'CANCELLED_BY_RENTER',
      'CANCELLED_BY_HOST',
    ];
    if (!disputableStatuses.includes(booking.status)) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Booking not in a disputable state');
    }

    const againstUserId =
      booking.renterId === input.raisedBy ? booking.listing.hostId : booking.renterId;

    const initialEvidence: DisputeEvidence[] = (input.evidence || []).map((e) => ({
      type: e.type as DisputeEvidence['type'],
      url: e.url,
      description: e.description,
      uploadedBy: input.raisedBy,
      uploadedAt: this.clock.now(),
    }));

    const initialResolutionMeta: DisputeMetadataEnvelope =
      initialEvidence.length > 0 ? { evidence: initialEvidence } : {};

    const dispute = await this.prisma.dispute.create({
      data: {
        id: generateId(),
        bookingId: input.bookingId,
        raisedBy: input.raisedBy,
        againstUserId,
        category: input.category,
        description: input.description,
        status: 'OPEN',
        ...(initialEvidence.length > 0 ? { resolution: initialResolutionMeta as any } : {}),
      },
    });

    await this.recordAuditEvent({
      disputeId: dispute.id,
      fromStatus: null,
      toStatus: 'OPEN',
      actorType: input.raisedBy === booking.renterId ? 'RENTER' : 'HOST',
      actorId: input.raisedBy,
      reason: 'Dispute raised',
      meta: { category: input.category, description: input.description, evidenceCount: initialEvidence.length },
    });

    await this.notifyUser(againstUserId, {
      type: 'DISPUTE_RAISED',
      title: 'Dispute Raised',
      body: `A dispute has been raised for booking ${booking.code}`,
      data: { disputeId: dispute.id, bookingId: booking.id },
    });

    await this.notifyAdmins({
      type: 'DISPUTE_RAISED',
      title: 'New Dispute',
      body: `Dispute raised for booking ${booking.code}`,
      data: { disputeId: dispute.id },
    });

    return this.mapDispute(dispute);
  }

  async addEvidence(input: {
    disputeId: string;
    userId: string;
    type: string;
    url: string;
    description: string;
  }): Promise<DisputeEvidence> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: input.disputeId },
    });

    if (!dispute) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Dispute not found');
    }

    if (dispute.raisedBy !== input.userId && dispute.againstUserId !== input.userId) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not a party to this dispute');
    }

    if (isTerminalDisputeStatus(dispute.status)) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Cannot add evidence to resolved dispute');
    }

    const evidence: DisputeEvidence = {
      type: input.type as DisputeEvidence['type'],
      url: input.url,
      description: input.description,
      uploadedBy: input.userId,
      uploadedAt: this.clock.now(),
    };

    const existingMeta = ((dispute.resolution as DisputeMetadataEnvelope | null) ?? {}) as DisputeMetadataEnvelope;
    const nextEvidence = [...(Array.isArray(existingMeta.evidence) ? existingMeta.evidence : []), evidence];

    await this.prisma.dispute.update({
      where: { id: input.disputeId },
      data: {
        resolution: {
          ...existingMeta,
          evidence: nextEvidence,
        } as any,
      },
    });

    await this.recordAuditEvent({
      disputeId: dispute.id,
      fromStatus: dispute.status,
      toStatus: dispute.status,
      actorType: input.userId === dispute.raisedBy ? 'RENTER' : 'HOST',
      actorId: input.userId,
      reason: 'Evidence added',
      meta: { evidence },
    });

    return evidence;
  }

  async getDispute(disputeId: string, userId?: string): Promise<Dispute | null> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: {
        booking: { include: { listing: true, renter: true } },
        raiser: { select: { id: true, fullName: true, email: true } },
        against: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!dispute) return null;

    if (userId && dispute.raisedBy !== userId && dispute.againstUserId !== userId) {
      const admin = await this.isAdminUser(userId);
      if (!admin) {
        return null;
      }
    }

    return this.mapDispute(dispute);
  }

  async listDisputes(
    filters: DisputeFilters,
    cursor?: string,
    limit = 20
  ): Promise<{ items: Dispute[]; nextCursor: string | null }> {
    const where: Record<string, any> = {};

    if (filters.status) where['status'] = filters.status;
    if (filters.category) where['category'] = filters.category;
    if (filters.participantId) {
      where['OR'] = [
        { raisedBy: filters.participantId },
        { againstUserId: filters.participantId },
      ];
    }
    if (filters.raisedBy) where['raisedBy'] = filters.raisedBy;
    if (filters.againstUserId) where['againstUserId'] = filters.againstUserId;
    if (filters.bookingId) where['bookingId'] = filters.bookingId;
    if (filters.dateFrom || filters.dateTo) {
      where['createdAt'] = {};
      if (filters.dateFrom) where['createdAt']['gte'] = new Date(filters.dateFrom);
      if (filters.dateTo) where['createdAt']['lte'] = new Date(filters.dateTo);
    }

    const disputes = await this.prisma.dispute.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        booking: { select: { code: true, status: true } },
        raiser: { select: { id: true, fullName: true } },
        against: { select: { id: true, fullName: true } },
      },
    });

    const items = disputes.slice(0, limit).map((d) => this.mapDispute(d));
    const nextCursor = disputes.length > limit ? disputes[limit]!.id : null;

    return { items, nextCursor };
  }

  async getDisputeSummary(filters?: DisputeFilters): Promise<DisputeSummary> {
    const where: Record<string, any> = {};
    if (filters?.status) where['status'] = filters.status;
    if (filters?.category) where['category'] = filters.category;

    const openWhere = { ...where, status: 'OPEN' as const };
    const underReviewWhere = { ...where, status: 'UNDER_REVIEW' as const };
    const resolvedWhere = {
      ...where,
      status: { in: ['RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT'] as DisputeStatus[] },
    };

    const [total, open, underReview, resolved, byCategory, resolvedDisputes] = await Promise.all([
      this.prisma.dispute.count({ where }),
      this.prisma.dispute.count({ where: openWhere }),
      this.prisma.dispute.count({ where: underReviewWhere }),
      this.prisma.dispute.count({ where: resolvedWhere }),
      this.prisma.dispute.groupBy({ by: ['category'], where, _count: { category: true } }),
      this.prisma.dispute.findMany({
        where: resolvedWhere,
        select: { createdAt: true, resolvedAt: true },
      }),
    ]);

    const validResolved = resolvedDisputes.filter((d) => d.resolvedAt != null);
    let avgResolutionTimeHours = 0;
    if (validResolved.length > 0) {
      const totalHours = validResolved.reduce((sum, d) => {
        const created = new Date(d.createdAt).getTime();
        const resolvedAt = new Date(d.resolvedAt!).getTime();
        return sum + Math.max(0, (resolvedAt - created) / (1000 * 60 * 60));
      }, 0);
      avgResolutionTimeHours = totalHours / validResolved.length;
    }

    return {
      total,
      open,
      underReview,
      resolved,
      avgResolutionTimeHours,
      byCategory: Object.fromEntries(byCategory.map((b) => [b.category, b._count.category])),
    };
  }

  async assignDispute(disputeId: string, adminId: string): Promise<Dispute> {
    const dispute = await this.prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!dispute) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Dispute not found');
    }
    if (dispute.status !== 'OPEN') {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Dispute not open for assignment');
    }

    const existingMeta = ((dispute.resolution as DisputeMetadataEnvelope | null) ?? {}) as DisputeMetadataEnvelope;

    const updated = await this.prisma.dispute.update({
      where: { id: disputeId },
      data: {
        status: 'UNDER_REVIEW',
        resolution: {
          ...existingMeta,
          assignedAdminId: adminId,
        } as any,
      },
    });

    await this.recordAuditEvent({
      disputeId,
      fromStatus: 'OPEN',
      toStatus: 'UNDER_REVIEW',
      actorType: 'ADMIN',
      actorId: adminId,
      reason: 'Assigned for review',
    });

    return this.mapDispute(updated);
  }

  async resolveDispute(input: {
    disputeId: string;
    adminId: string;
    decision:
      | 'REFUND_RENTER_FULL'
      | 'REFUND_RENTER_PARTIAL'
      | 'REFUND_HOST_FULL'
      | 'REFUND_HOST_PARTIAL'
      | 'NO_REFUND'
      | 'SPLIT_REFUND'
      | 'HOST_PENALTY';
    reasoning: string;
    refundAmountPaise?: number;
    hostPenaltyPaise?: number;
  }): Promise<Dispute> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: input.disputeId },
      include: { booking: true },
    });

    if (!dispute) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Dispute not found');
    }
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Dispute not in reviewable state');
    }

    let newStatus: 'RESOLVED_RENTER' | 'RESOLVED_HOST' | 'RESOLVED_SPLIT';
    switch (input.decision) {
      case 'REFUND_RENTER_FULL':
      case 'REFUND_RENTER_PARTIAL':
        newStatus = 'RESOLVED_RENTER';
        break;
      case 'REFUND_HOST_FULL':
      case 'REFUND_HOST_PARTIAL':
      case 'HOST_PENALTY':
        newStatus = 'RESOLVED_HOST';
        break;
      case 'SPLIT_REFUND':
      case 'NO_REFUND':
        newStatus = 'RESOLVED_SPLIT';
        break;
    }

    const existingMeta = ((dispute.resolution as DisputeMetadataEnvelope | null) ?? {}) as DisputeMetadataEnvelope;
    const decidedAt = this.clock.now();

    const resolutionPayload: DisputeMetadataEnvelope = {
      ...existingMeta,
      assignedAdminId: existingMeta.assignedAdminId ?? input.adminId,
      decidedBy: input.adminId,
      decision: input.decision,
      reasoning: input.reasoning,
      refundAmountPaise: input.refundAmountPaise,
      hostPenaltyPaise: input.hostPenaltyPaise,
      decidedAt: decidedAt.toISOString(),
    };

    const updated = await this.prisma.dispute.update({
      where: { id: input.disputeId },
      data: {
        status: newStatus,
        resolution: resolutionPayload as any,
        resolvedAt: decidedAt,
      },
    });

    await this.recordAuditEvent({
      disputeId: input.disputeId,
      fromStatus: dispute.status,
      toStatus: newStatus,
      actorType: 'ADMIN',
      actorId: input.adminId,
      reason: input.reasoning,
      meta: {
        decision: input.decision,
        refundAmountPaise: input.refundAmountPaise,
        hostPenaltyPaise: input.hostPenaltyPaise,
      },
    });

    if (input.refundAmountPaise && input.refundAmountPaise > 0) {
      await this.initiateDisputeRefund({
        disputeId: input.disputeId,
        amountPaise: input.refundAmountPaise,
        reason: `Dispute resolution: ${input.decision}`,
      });
    }

    if (input.hostPenaltyPaise && input.hostPenaltyPaise > 0) {
      await this.applyHostPenalty({
        disputeId: input.disputeId,
        amountPaise: input.hostPenaltyPaise,
        reason: `Dispute resolution penalty: ${input.decision}`,
      });
    }

    await this.notifyUser(dispute.raisedBy, {
      type: 'DISPUTE_RESOLVED',
      title: 'Dispute Resolved',
      body: `Your dispute has been resolved: ${input.decision}`,
      data: { disputeId: input.disputeId, decision: input.decision },
    });

    await this.notifyUser(dispute.againstUserId, {
      type: 'DISPUTE_RESOLVED',
      title: 'Dispute Resolved',
      body: `A dispute you were involved in has been resolved: ${input.decision}`,
      data: { disputeId: input.disputeId, decision: input.decision },
    });

    return this.mapDispute(updated);
  }

  private async recordAuditEvent(input: {
    disputeId: string;
    fromStatus: string | null;
    toStatus: string;
    actorType: string;
    actorId: string | null;
    reason: string | null;
    meta?: Record<string, any>;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: input.actorId,
        actorType: input.actorType,
        action: `DISPUTE_${input.toStatus}`,
        entity: 'dispute',
        entityId: input.disputeId,
        meta: {
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          reason: input.reason,
          ...(input.meta || {}),
        },
      },
    });
  }

  private async notifyUser(
    userId: string,
    notification: {
      type: string;
      title: string;
      body: string;
      data?: Record<string, any>;
    }
  ): Promise<void> {
    await this.prisma.notification.create({
      data: {
        id: generateId(),
        userId,
        channel: 'in_app',
        template: notification.type,
        payload: {
          title: notification.title,
          body: notification.body,
          ...(notification.data || {}),
        },
        status: 'SENT',
        sentAt: this.clock.now(),
      },
    });
  }

  private async notifyAdmins(notification: {
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
  }): Promise<void> {
    const adminPhones = this.getAdminPhoneSet();
    if (adminPhones.length === 0) return;

    const admins = await this.prisma.user.findMany({
      where: { phoneE164: { in: adminPhones } },
      select: { id: true },
    });

    await Promise.all(admins.map((admin) => this.notifyUser(admin.id, notification)));
  }

  private async initiateDisputeRefund(input: {
    disputeId: string;
    amountPaise: number;
    reason: string;
  }): Promise<void> {
    const paymentsFacade = this.container.getPaymentsFacade();

    const dispute = await this.prisma.dispute.findUnique({
      where: { id: input.disputeId },
      include: {
        booking: {
          include: {
            payments: { where: { status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } } },
          },
        },
      },
    });

    if (dispute?.booking?.payments?.[0]) {
      await paymentsFacade.initiateRefund({
        bookingId: dispute.bookingId,
        paymentId: dispute.booking.payments[0].id,
        amountPaise: input.amountPaise,
        reason: input.reason,
        type: 'ADMIN',
      });
    }
  }

  private async applyHostPenalty(input: {
    disputeId: string;
    amountPaise: number;
    reason: string;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: 'ADMIN',
        action: 'DISPUTE_HOST_PENALTY',
        entity: 'dispute',
        entityId: input.disputeId,
        meta: {
          amountPaise: input.amountPaise,
          reason: input.reason,
        },
      },
    });

    this.logger.warn({ disputeId: input.disputeId, amount: input.amountPaise }, 'Host penalty applied');
  }

  private mapDispute(row: any): Dispute {
    const meta = (row.resolution as DisputeMetadataEnvelope | null) ?? null;
    const hasDecision = Boolean(meta?.decision);

    const resolution: DisputeResolution | null = hasDecision
      ? {
          decidedBy: meta!.decidedBy || '',
          decision: meta!.decision!,
          reasoning: meta!.reasoning || '',
          refundAmountPaise: meta!.refundAmountPaise,
          hostPenaltyPaise: meta!.hostPenaltyPaise,
          decidedAt: meta!.decidedAt ? new Date(meta!.decidedAt) : row.resolvedAt ?? row.createdAt,
        }
      : null;

    return {
      id: row.id,
      bookingId: row.bookingId,
      raisedBy: row.raisedBy,
      againstUserId: row.againstUserId,
      category: row.category,
      description: row.description ?? '',
      evidence: Array.isArray(meta?.evidence) ? meta!.evidence : [],
      status: row.status,
      resolution,
      mediatorId: meta?.assignedAdminId ?? meta?.decidedBy ?? null,
      createdAt: row.createdAt,
      updatedAt: row.resolvedAt ?? row.createdAt,
      resolvedAt: row.resolvedAt ?? null,
    };
  }
}

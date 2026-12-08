import { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { serializeJsonSafe } from '../utils/serialization';

export interface AdminOverview {
  users: { total: number };
  listings: { total: number; active: number; pendingReview: number };
  bookings: { total: number; byStatus: Record<string, number> };
  disputes: { open: number };
  revenue: {
    totalCapturedRevenuePaise: number;
    totalHostPayoutsPaise: number;
  };
}

export interface AdminFacade {
  getOverview(): Promise<AdminOverview>;
  listListings(input?: {
    status?: string;
    city?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: any[]; nextCursor: string | null }>;
  reviewListing(input: {
    listingId: string;
    adminId: string;
    decision: 'APPROVE' | 'REJECT';
    reason?: string;
  }): Promise<any>;
  listUsers(input?: {
    status?: string;
    kycStatus?: string;
    search?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: any[]; nextCursor: string | null }>;
}

export function createAdminFacade(container: Container): AdminFacade {
  const { prisma, clock, storageService } = container;

  return {
    async getOverview(): Promise<AdminOverview> {
      const [
        totalUsers,
        activeListings,
        pendingListings,
        totalListings,
        bookingGroups,
        openDisputes,
        capturedRevenueAgg,
        hostPayoutAgg,
      ] = await Promise.all([
        prisma.user.count(),
        prisma.listing.count({ where: { status: 'ACTIVE' } }),
        prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
        prisma.listing.count(),
        prisma.booking.groupBy({
          by: ['status'],
          _count: { status: true },
        }),
        prisma.dispute.count({
          where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } },
        }),
        prisma.payment.aggregate({
          where: { status: 'CAPTURED' },
          _sum: { amountPaise: true },
        }),
        prisma.payout.aggregate({
          where: { status: 'PAID' },
          _sum: { amountPaise: true },
        }),
      ]);

      const byStatus: Record<string, number> = {};
      let totalBookings = 0;
      for (const group of bookingGroups) {
        const count = group._count.status;
        byStatus[group.status] = count;
        totalBookings += count;
      }

      return {
        users: { total: totalUsers },
        listings: {
          total: totalListings,
          active: activeListings,
          pendingReview: pendingListings,
        },
        bookings: {
          total: totalBookings,
          byStatus,
        },
        disputes: { open: openDisputes },
        revenue: {
          totalCapturedRevenuePaise: Number(capturedRevenueAgg?._sum?.amountPaise ?? 0),
          totalHostPayoutsPaise: Number(hostPayoutAgg?._sum?.amountPaise ?? 0),
        },
      };
    },

    async listListings(input = {}) {
      const limit = input.limit ?? 20;
      const where: Record<string, any> = {};
      if (input.status) where['status'] = input.status;
      if (input.city) where['city'] = { contains: input.city, mode: 'insensitive' };

      const rows = await prisma.listing.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
        include: {
          host: {
            select: {
              id: true,
              fullName: true,
              phoneE164: true,
              email: true,
              kycStatus: true,
              hostProfile: {
                select: {
                  payoutStatus: true,
                  reliabilityScore: true,
                },
              },
            },
          },
          spaces: { select: { id: true, label: true, isActive: true } },
          photos: { select: { id: true, kind: true, objectKey: true, status: true, sortOrder: true } },
          documents: { select: { id: true, kind: true, objectKey: true, reviewStatus: true } },
          _count: { select: { bookings: true } },
        },
      });

      const items = rows.slice(0, limit).map((row: any) =>
        serializeJsonSafe({
          id: row.id,
          hostId: row.hostId,
          title: row.title,
          description: row.description,
          parkingType: row.parkingType,
          status: row.status,
          addressLine: row.addressLine,
          city: row.city,
          postalCode: row.postalCode,
          pricingPolicy: row.pricingPolicy,
          hourlyRatePaise: row.hourlyRatePaise != null ? Number(row.hourlyRatePaise) : null,
          dailyRatePaise: row.dailyRatePaise != null ? Number(row.dailyRatePaise) : null,
          weeklyRatePaise: row.weeklyRatePaise != null ? Number(row.weeklyRatePaise) : null,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          spaces: row.spaces ?? [],
          photos: (row.photos ?? []).map((p: any) => ({
            ...p,
            url: storageService.getPublicUrl(p.objectKey),
          })),
          documents: row.documents ?? [],
          bookingCount: row._count?.bookings ?? 0,
          host: row.host
            ? {
                id: row.host.id,
                fullName: row.host.fullName,
                phoneE164: row.host.phoneE164,
                email: row.host.email,
                kycStatus: row.host.kycStatus,
                payoutStatus: row.host.hostProfile?.payoutStatus ?? 'NONE',
                reliabilityScore:
                  row.host.hostProfile?.reliabilityScore != null
                    ? Number(row.host.hostProfile.reliabilityScore)
                    : 1,
              }
            : null,
        })
      );

      const nextCursor = rows.length > limit ? rows[limit]!.id : null;
      return { items, nextCursor };
    },

    async reviewListing(input) {
      const listing = await prisma.listing.findUnique({
        where: { id: input.listingId },
      });

      if (!listing) {
        throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
      }

      if (listing.status !== 'PENDING_REVIEW') {
        throw new DomainError(
          ERROR_CODES.ILLEGAL_TRANSITION,
          `Listing in status ${listing.status} cannot be reviewed`
        );
      }

      const nextStatus = input.decision === 'APPROVE' ? 'ACTIVE' : 'REJECTED';

      const updated = await prisma.listing.update({
        where: { id: input.listingId },
        data: { status: nextStatus },
      });

      if (prisma.listingDocument?.updateMany) {
        await prisma.listingDocument.updateMany({
          where: { listingId: input.listingId, reviewStatus: 'PENDING' },
          data: {
            reviewStatus: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            reviewedBy: input.adminId,
            reviewedAt: clock.now(),
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          actorId: input.adminId,
          actorType: 'ADMIN',
          action: input.decision === 'APPROVE' ? 'LISTING_APPROVED' : 'LISTING_REJECTED',
          entity: 'listing',
          entityId: input.listingId,
          meta: {
            previousStatus: listing.status,
            newStatus: nextStatus,
            reason: input.reason ?? null,
          },
        },
      });

      return serializeJsonSafe(updated);
    },

    async listUsers(input = {}) {
      const limit = input.limit ?? 20;
      const where: Record<string, any> = {};

      if (input.status) where['status'] = input.status;
      if (input.kycStatus) where['kycStatus'] = input.kycStatus;
      if (input.search) {
        where['OR'] = [
          { fullName: { contains: input.search, mode: 'insensitive' } },
          { email: { contains: input.search, mode: 'insensitive' } },
          { phoneE164: { contains: input.search } },
        ];
      }

      const rows = await prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
        select: {
          id: true,
          phoneE164: true,
          email: true,
          fullName: true,
          phoneVerifiedAt: true,
          emailVerifiedAt: true,
          kycStatus: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          hostProfile: {
            select: {
              payoutStatus: true,
              payoutProviderAccountId: true,
              gstRegistered: true,
              reliabilityScore: true,
            },
          },
          _count: {
            select: {
              bookings: true,
              listings: true,
              vehicles: true,
            },
          },
        },
      });

      const items = rows.slice(0, limit).map((u: any) =>
        serializeJsonSafe({
          id: u.id,
          phoneE164: u.phoneE164,
          email: u.email,
          fullName: u.fullName,
          phoneVerified: Boolean(u.phoneVerifiedAt),
          emailVerified: Boolean(u.emailVerifiedAt),
          kycStatus: u.kycStatus,
          status: u.status,
          payoutStatus: u.hostProfile?.payoutStatus ?? 'NONE',
          gstRegistered: Boolean(u.hostProfile?.gstRegistered),
          reliabilityScore:
            u.hostProfile?.reliabilityScore != null ? Number(u.hostProfile.reliabilityScore) : 1,
          counts: {
            bookings: u._count?.bookings ?? 0,
            listings: u._count?.listings ?? 0,
            vehicles: u._count?.vehicles ?? 0,
          },
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        })
      );

      const nextCursor = rows.length > limit ? rows[limit]!.id : null;
      return { items, nextCursor };
    },
  };
}

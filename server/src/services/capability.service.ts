import { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface CapabilityFacade {
  getCapabilities(userId: string): Promise<UserCapabilities>;
  canBook(userId: string): Promise<boolean>;
  canList(userId: string): Promise<boolean>;
  getBookingLimits(userId: string): Promise<{ maxValuePaise: number; maxActive: number }>;
  getMissingVerifications(userId: string): Promise<string[]>;
}

export interface UserCapabilities {
  canBook: boolean;
  canList: boolean;
  isAdmin: boolean;
  capabilities: string[];
  maxBookingValuePaise: number;
  maxActiveBookings: number;
  missingVerifications: string[];
  verificationFlags: {
    phoneVerified: boolean;
    emailVerified: boolean;
    vehicleAdded: boolean;
    kycVerified: boolean;
    payoutVerified: boolean;
    propertyDoc: boolean;
  };
}

export function createCapabilityFacade(container: Container): CapabilityFacade {
  return {
    async getCapabilities(userId: string): Promise<UserCapabilities> {
      const user = await container.prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

      const [hostProfile, vehicle] = await Promise.all([
        container.prisma.hostProfile.findUnique({ where: { userId } }),
        container.prisma.vehicle.findFirst({
          where: { ownerId: userId, deletedAt: null, verifiedAt: { not: null } },
        }),
      ]);

      const flags = {
        phoneVerified: Boolean(user.phoneVerifiedAt),
        emailVerified: Boolean(user.emailVerifiedAt),
        vehicleAdded: Boolean(vehicle?.verifiedAt),
        kycVerified: user.kycStatus === 'VERIFIED',
        payoutVerified: hostProfile?.payoutStatus === 'VERIFIED',
        propertyDoc: Boolean(hostProfile && hostProfile.payoutStatus === 'VERIFIED'),
      };

      const adminPhones = (container.config.ADMIN_PHONES || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const isAdmin = Boolean(user.phoneE164 && adminPhones.includes(user.phoneE164.trim()));

      const missing: string[] = [];
      if (!flags.phoneVerified) missing.push('phone');
      if (!flags.emailVerified) missing.push('email');
      if (!flags.vehicleAdded) missing.push('vehicle');
      if (!flags.kycVerified) missing.push('kyc');
      if (!flags.payoutVerified) missing.push('payout');

      const canBook = flags.phoneVerified && flags.emailVerified && flags.vehicleAdded;
      const canList = flags.kycVerified && flags.payoutVerified && flags.propertyDoc;

      const capabilities: string[] = [];
      if (canBook) capabilities.push('booking');
      if (canList) capabilities.push('listing');
      if (flags.kycVerified) capabilities.push('kyc');
      if (isAdmin) capabilities.push('admin');

      const maxBookingValuePaise = flags.kycVerified ? 10_000_000 : 50_000; // ₹1L vs ₹500
      const maxActiveBookings = flags.kycVerified ? 10 : 2;

      return {
        canBook,
        canList,
        isAdmin,
        capabilities,
        maxBookingValuePaise,
        maxActiveBookings,
        missingVerifications: missing,
        verificationFlags: flags,
      };
    },

    async canBook(userId: string): Promise<boolean> {
      const caps = await this.getCapabilities(userId);
      return caps.canBook;
    },

    async canList(userId: string): Promise<boolean> {
      const caps = await this.getCapabilities(userId);
      return caps.canList;
    },

    async getBookingLimits(userId: string): Promise<{ maxValuePaise: number; maxActive: number }> {
      const caps = await this.getCapabilities(userId);
      return { maxValuePaise: caps.maxBookingValuePaise, maxActive: caps.maxActiveBookings };
    },

    async getMissingVerifications(userId: string): Promise<string[]> {
      const caps = await this.getCapabilities(userId);
      return caps.missingVerifications;
    },
  };
}


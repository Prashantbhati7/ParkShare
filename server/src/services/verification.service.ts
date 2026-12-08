import { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { UserCapabilities } from './capability.service';

export interface VerificationStatusResult {
  allowDemoVerification: boolean;
  phoneVerified: boolean;
  emailVerified: boolean;
  vehicleAdded: boolean;
  kycStatus: string;
  kycVerified: boolean;
  payoutVerified: boolean;
  capabilities: UserCapabilities;
}

export interface MockVerificationResult {
  verified: boolean;
  kycStatus?: string;
  user: {
    id: string;
    phoneE164: string | null;
    email: string | null;
    fullName: string | null;
    phoneVerifiedAt: Date | null;
    emailVerifiedAt: Date | null;
    kycStatus: string;
    kycVerifiedAt: Date | null;
    status: string;
  };
  capabilities: UserCapabilities;
}

export interface VerificationFacade {
  getStatus(userId: string): Promise<VerificationStatusResult>;
  mockVerifyPhone(input: { userId: string; phone: string }): Promise<MockVerificationResult>;
  mockVerifyEmail(input: { userId: string; email?: string }): Promise<MockVerificationResult>;
  mockVerifyKyc(input: { userId: string; providerRef?: string }): Promise<MockVerificationResult>;
  mockVerifyVehicle(input: { userId: string; vehicleId: string }): Promise<any>;
}

export function createVerificationFacade(container: Container): VerificationFacade {
  const assertDemoEnabled = () => {
    if (!container.config.ALLOW_DEMO_VERIFICATION) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Mock verification is disabled');
    }
  };

  const getCapabilitiesForUser = async (userId: string): Promise<UserCapabilities> => {
    const capFacade = container.getCapabilityFacade?.();
    if (capFacade && typeof capFacade.getCapabilities === 'function') {
      return capFacade.getCapabilities(userId);
    }
    const { createCapabilityFacade } = require('./capability.service');
    return createCapabilityFacade(container).getCapabilities(userId);
  };

  const formatUserSummary = (user: any) => ({
    id: user.id,
    phoneE164: user.phoneE164 ?? null,
    email: user.email ?? null,
    fullName: user.fullName ?? null,
    phoneVerifiedAt: user.phoneVerifiedAt ?? null,
    emailVerifiedAt: user.emailVerifiedAt ?? null,
    kycStatus: user.kycStatus,
    kycVerifiedAt: user.kycVerifiedAt ?? null,
    status: user.status,
  });

  return {
    async getStatus(userId: string): Promise<VerificationStatusResult> {
      const user = await container.prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

      const capabilities = await getCapabilitiesForUser(userId);

      return {
        allowDemoVerification: Boolean(container.config.ALLOW_DEMO_VERIFICATION),
        phoneVerified: capabilities.verificationFlags.phoneVerified,
        emailVerified: capabilities.verificationFlags.emailVerified,
        vehicleAdded: capabilities.verificationFlags.vehicleAdded,
        kycStatus: user.kycStatus,
        kycVerified: capabilities.verificationFlags.kycVerified,
        payoutVerified: capabilities.verificationFlags.payoutVerified,
        capabilities,
      };
    },

    async mockVerifyPhone(input: { userId: string; phone: string }): Promise<MockVerificationResult> {
      assertDemoEnabled();

      const user = await container.prisma.user.findUnique({ where: { id: input.userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

      const normalizedPhone = input.phone.trim();
      if (!/^\+[1-9]\d{1,14}$/.test(normalizedPhone)) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Enter a valid E.164 phone number');
      }

      if (normalizedPhone !== user.phoneE164) {
        const existing = await container.prisma.user.findUnique({ where: { phoneE164: normalizedPhone } });
        if (existing && existing.id !== user.id) {
          throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Phone number is already linked to another account');
        }
      }

      const updated = await container.prisma.user.update({
        where: { id: user.id },
        data: {
          phoneE164: normalizedPhone,
          phoneVerifiedAt: user.phoneVerifiedAt ?? container.clock.now(),
        },
      });

      const capabilities = await getCapabilitiesForUser(user.id);
      return {
        verified: true,
        user: formatUserSummary(updated),
        capabilities,
      };
    },

    async mockVerifyEmail(input: { userId: string; email?: string }): Promise<MockVerificationResult> {
      assertDemoEnabled();

      const user = await container.prisma.user.findUnique({ where: { id: input.userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

      const targetEmail = input.email?.trim() || user.email?.trim();
      if (!targetEmail) {
        throw new DomainError(
          ERROR_CODES.VALIDATION_FAILED,
          'Please enter an email address before verifying'
        );
      }

      const updateData: { email?: string; emailVerifiedAt: Date } = {
        emailVerifiedAt: container.clock.now(),
      };

      const normalizedEmail = targetEmail.toLowerCase();
      if (normalizedEmail !== user.email) {
        const existing = await container.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existing && existing.id !== user.id) {
          throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Email already in use');
        }
        updateData.email = normalizedEmail;
      }

      const updated = await container.prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      const capabilities = await getCapabilitiesForUser(user.id);

      return {
        verified: true,
        user: formatUserSummary(updated),
        capabilities,
      };
    },

    async mockVerifyKyc(input: { userId: string; providerRef?: string }): Promise<MockVerificationResult> {
      assertDemoEnabled();

      const user = await container.prisma.user.findUnique({ where: { id: input.userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

      const now = container.clock.now();
      const updated = await container.prisma.user.update({
        where: { id: user.id },
        data: {
          kycStatus: 'VERIFIED',
          kycVerifiedAt: now,
          kycProviderRef: input.providerRef || `mock_kyc_${user.id.slice(0, 8)}`,
        },
      });

      const capabilities = await getCapabilitiesForUser(user.id);

      return {
        verified: true,
        kycStatus: updated.kycStatus,
        user: formatUserSummary(updated),
        capabilities,
      };
    },

    async mockVerifyVehicle(input: { userId: string; vehicleId: string }) {
      assertDemoEnabled();

      const vehicle = await container.prisma.vehicle.findFirst({
        where: { id: input.vehicleId, ownerId: input.userId, deletedAt: null },
      });
      if (!vehicle) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Vehicle not found');

      const updated = await container.prisma.vehicle.update({
        where: { id: vehicle.id },
        data: { verifiedAt: vehicle.verifiedAt ?? container.clock.now() },
      });

      const capabilities = await getCapabilitiesForUser(input.userId);
      return {
        verified: true,
        vehicle: updated,
        capabilities,
      };
    },
  };
}


import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { DomainError, ERROR_CODES } from '../utils/errors';

export function createIdentityController(container: Container) {
  const identityService = container.getIdentityFacade();

  return {
    requestOtp: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.requestOtp({
        phone: req.body.phone,
        deviceId: req.body.deviceId,
      });
      res.status(202).json({
        message: 'OTP sent',
        ...(result?.devOtp ? { devOtp: result.devOtp } : {}),
      });
    }),

    verifyOtp: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.verifyOtp(req.body);
      res.json(result);
    }),

    refreshTokens: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.refreshTokens(req.body);
      res.json(result);
    }),

    getOAuthConfig: asyncHandler(async (_req: Request, res: Response) => {
      const googleClientId = container.config.GOOGLE_CLIENT_ID?.trim() || null;
      res.json({
        googleEnabled: Boolean(googleClientId),
        googleClientId,
      });
    }),

    oauthGoogle: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.startOAuth({
        provider: 'google',
        idToken: req.body.idToken,
        deviceId: req.body.deviceId,
      });
      res.json(result);
    }),

    oauthApple: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.startOAuth({
        provider: 'apple',
        idToken: req.body.idToken,
        deviceId: req.body.deviceId,
      });
      res.json(result);
    }),

    startRecovery: asyncHandler(async (req: Request, res: Response) => {
      await identityService.startAccountRecovery(req.body);
      res.status(202).json({ message: 'Recovery started' });
    }),

    confirmRecovery: asyncHandler(async (req: Request, res: Response) => {
      const result = await identityService.confirmAccountRecovery(req.body);
      res.json(result);
    }),

    logout: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await identityService.revokeSession({ sessionId: req.body.sessionId, userId: req.user!.id });
      res.json({ message: 'Logged out' });
    }),

    getSessions: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const sessions = await identityService.getUserSessions({
        userId: req.user!.id,
        currentSessionId: req.user!.sessionId,
      });
      res.json({ items: sessions });
    }),

    revokeSession: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const sessionId = req.params['id'];
      if (!sessionId) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Session ID required');
      await identityService.revokeSession({ sessionId, userId: req.user!.id });
      res.json({ message: 'Session revoked' });
    }),

    requestEmailVerification: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await identityService.startEmailVerification({ userId: req.user!.id });
      res.status(202).json({ message: 'Verification email sent' });
    }),

    confirmEmailVerification: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await identityService.confirmEmailVerification({ userId: req.user!.id, token: req.body.token });
      res.json({ message: 'Email verified' });
    }),

    getMe: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const profile = await identityService.getUserProfile({ userId: req.user!.id });
      if (!profile) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');
      res.json(profile);
    }),

    updateMe: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const profile = await identityService.updateUserProfile({
        userId: req.user!.id,
        fullName: req.body.fullName,
        email: req.body.email,
      });
      res.json(profile);
    }),

    getMyVerification: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const capabilities = await identityService.getCapabilities({ userId: req.user!.id });
      res.json({
        flags: capabilities.verificationFlags ?? {
          phoneVerified: !capabilities.missingVerifications.includes('phone'),
          emailVerified: !capabilities.missingVerifications.includes('email'),
          vehicleAdded: !capabilities.missingVerifications.includes('vehicle'),
          kycVerified: !capabilities.missingVerifications.includes('kyc'),
          payoutVerified: !capabilities.missingVerifications.includes('payout'),
        },
        capabilities,
      });
    }),

    getMyVehicles: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const vehicles = await identityService.getVehicles({ userId: req.user!.id });
      res.json({ items: vehicles });
    }),

    createVehicle: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const vehicle = await identityService.createVehicle({ userId: req.user!.id, ...req.body });
      res.status(201).json(vehicle);
    }),

    updateVehicle: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const vehicleId = req.params['id'];
      if (!vehicleId) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Vehicle ID required');
      const vehicle = await identityService.updateVehicle({ userId: req.user!.id, vehicleId, ...req.body });
      res.json(vehicle);
    }),

    deleteVehicle: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const vehicleId = req.params['id'];
      if (!vehicleId) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Vehicle ID required');
      await identityService.deleteVehicle({ userId: req.user!.id, vehicleId });
      res.json({ message: 'Vehicle deleted' });
    }),
  };
}

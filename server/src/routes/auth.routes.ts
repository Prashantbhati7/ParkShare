import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createIdentityController } from '../controllers/identity.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateBody } from '../middleware/validation.middleware';

const phoneSchema = z.string().regex(/^\+[1-9]\d{1,14}$/);
const otpCodeSchema = z.string().regex(/^\d{6}$/);
const deviceIdSchema = z.string().min(1).max(100);
const idTokenSchema = z.string().min(1);
const emailSchema = z.string().email();

export function createAuthRoutes(container: Container): Router {
  const router = Router();
  const controller = createIdentityController(container);

  router.post(
    '/otp/request',
    rateLimiters.otpRequest(container.redis),
    validateBody(z.object({ phone: phoneSchema, deviceId: z.string().max(100).optional() })),
    controller.requestOtp
  );

  router.post(
    '/otp/verify',
    rateLimiters.otpVerify(container.redis),
    validateBody(
      z.object({
        phone: phoneSchema,
        code: otpCodeSchema,
        deviceId: deviceIdSchema,
        deviceName: z.string().max(100).optional(),
      })
    ),
    controller.verifyOtp
  );

  router.post(
    '/token/refresh',
    rateLimiters.auth(container.redis),
    validateBody(z.object({ refreshToken: z.string().min(1) })),
    controller.refreshTokens
  );

  router.get('/oauth/config', controller.getOAuthConfig);

  router.post(
    '/oauth/google',
    rateLimiters.auth(container.redis),
    validateBody(z.object({ idToken: idTokenSchema, deviceId: deviceIdSchema })),
    controller.oauthGoogle
  );

  router.post(
    '/oauth/apple',
    rateLimiters.auth(container.redis),
    validateBody(z.object({ idToken: idTokenSchema, deviceId: deviceIdSchema })),
    controller.oauthApple
  );

  router.post(
    '/recovery/start',
    rateLimiters.auth(container.redis),
    validateBody(z.object({ phone: phoneSchema, email: emailSchema })),
    controller.startRecovery
  );

  router.post(
    '/recovery/confirm',
    rateLimiters.auth(container.redis),
    validateBody(z.object({ phone: phoneSchema, code: otpCodeSchema, newPhone: phoneSchema.optional() })),
    controller.confirmRecovery
  );

  const protectedRouter = Router();
  protectedRouter.use(authMiddleware(container));
  protectedRouter.post('/logout', validateBody(z.object({ sessionId: z.string().uuid() })), controller.logout);
  protectedRouter.get('/sessions', controller.getSessions);
  protectedRouter.delete('/sessions/:id', controller.revokeSession);
  protectedRouter.post('/email/verify/request', controller.requestEmailVerification);
  protectedRouter.post('/email/verify/confirm', validateBody(z.object({ token: z.string().min(1) })), controller.confirmEmailVerification);

  router.use(protectedRouter);
  return router;
}

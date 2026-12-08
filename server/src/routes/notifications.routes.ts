import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createNotificationsController } from '../controllers/notifications.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();

export function createNotificationsRoutes(container: Container): Router {
  const router = Router();
  const controller = createNotificationsController(container);

  router.use(authMiddleware(container));

  const adminRouter = Router();
  adminRouter.use(requireCapability('admin'));
  adminRouter.post(
    '/admin/templates',
    validateBody(
      z.object({
        name: z.string().min(1).max(100),
        type: z.string().min(1),
        channel: z.enum(['push', 'email', 'sms', 'in_app']),
        subject: z.string().max(200).optional(),
        titleTemplate: z.string().min(1).max(200),
        bodyTemplate: z.string().min(1).max(5000),
        variables: z.array(z.string()).max(20),
      })
    ),
    controller.createTemplate
  );
  adminRouter.get(
    '/admin/templates',
    validateQuery(z.object({ type: z.string().optional(), channel: z.string().optional(), isActive: z.coerce.boolean().optional() })),
    controller.listTemplates
  );
  adminRouter.get('/admin/templates/:id', validateParams(z.object({ id: uuidSchema })), controller.getTemplate);
  adminRouter.post(
    '/admin/send',
    validateBody(
      z.object({
        userId: z.union([uuidSchema, z.array(uuidSchema)]),
        type: z.string().min(1),
        title: z.string().min(1).max(200),
        body: z.string().min(1).max(5000),
        data: z.record(z.any()).optional(),
        channel: z.enum(['push', 'email', 'sms', 'in_app', 'all']).optional(),
        templateId: uuidSchema.optional(),
        templateData: z.record(z.any()).optional(),
        scheduledAt: z.string().datetime().optional(),
        priority: z.enum(['normal', 'high']).optional(),
      })
    ),
    controller.sendNotification
  );
  adminRouter.post(
    '/admin/send-template',
    validateBody(
      z.object({
        userId: z.union([uuidSchema, z.array(uuidSchema)]),
        templateId: uuidSchema,
        templateData: z.record(z.any()),
        channel: z.enum(['push', 'email', 'sms', 'in_app', 'all']).optional(),
        scheduledAt: z.string().datetime().optional(),
      })
    ),
    controller.sendTemplatedNotification
  );
  adminRouter.post(
    '/admin/batch',
    validateBody(
      z.object({
        name: z.string().min(1).max(100),
        type: z.string().min(1),
        channel: z.enum(['push', 'email', 'sms', 'in_app']),
        templateId: uuidSchema,
        recipients: z.array(uuidSchema).min(1).max(10000),
        templateData: z.record(z.any()),
        scheduledAt: z.string().datetime().optional(),
      })
    ),
    controller.sendBatch
  );
  adminRouter.get('/admin/stats', validateQuery(z.object({ from: z.string().datetime(), to: z.string().datetime() })), controller.getStats);
  router.use(adminRouter);

  router.post('/devices', validateBody(z.object({ token: z.string().min(1), platform: z.enum(['ios', 'android', 'web']) })), controller.registerDeviceToken);
  router.get('/preferences', controller.getPreferences);
  router.patch(
    '/preferences',
    validateBody(
      z.object({
        pushEnabled: z.boolean().optional(),
        pushBookingConfirmed: z.boolean().optional(),
        pushBookingStarting: z.boolean().optional(),
        pushBookingEnding: z.boolean().optional(),
        pushPaymentReceived: z.boolean().optional(),
        pushRefundProcessed: z.boolean().optional(),
        pushListingApproved: z.boolean().optional(),
        pushDisputeRaised: z.boolean().optional(),
        pushReminders: z.boolean().optional(),
        emailEnabled: z.boolean().optional(),
        emailBookingConfirmed: z.boolean().optional(),
        emailBookingStarting: z.boolean().optional(),
        emailBookingEnding: z.boolean().optional(),
        emailPaymentReceived: z.boolean().optional(),
        emailRefundProcessed: z.boolean().optional(),
        emailListingApproved: z.boolean().optional(),
        emailDisputeRaised: z.boolean().optional(),
        emailReminders: z.boolean().optional(),
        emailMarketing: z.boolean().optional(),
        smsEnabled: z.boolean().optional(),
        smsBookingConfirmed: z.boolean().optional(),
        smsBookingStarting: z.boolean().optional(),
        smsBookingEnding: z.boolean().optional(),
        smsPaymentReceived: z.boolean().optional(),
        smsReminders: z.boolean().optional(),
        inAppEnabled: z.boolean().optional(),
        inAppBookingConfirmed: z.boolean().optional(),
        inAppBookingStarting: z.boolean().optional(),
        inAppBookingEnding: z.boolean().optional(),
        inAppPaymentReceived: z.boolean().optional(),
        inAppRefundProcessed: z.boolean().optional(),
        inAppListingApproved: z.boolean().optional(),
        inAppDisputeRaised: z.boolean().optional(),
        inAppReminders: z.boolean().optional(),
        quietHoursEnabled: z.boolean().optional(),
        quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
        quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
        timezone: z.string().optional(),
      })
    ),
    controller.updatePreferences
  );

  router.get(
    '/',
    validateQuery(
      z.object({
        status: z.enum(['PENDING', 'SENT', 'DELIVERED', 'FAILED', 'READ']).optional(),
        type: z.string().optional(),
        channel: z.enum(['push', 'email', 'sms', 'in_app']).optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().positive().max(100).default(20),
      })
    ),
    controller.listNotifications
  );
  router.get('/unread-count', controller.getUnreadCount);
  router.patch('/read-all', controller.markAllAsRead);
  router.post('/read-all', controller.markAllAsRead);
  router.patch('/:id/read', validateParams(z.object({ id: uuidSchema })), controller.markAsRead);
  router.post('/:id/read', validateParams(z.object({ id: uuidSchema })), controller.markAsRead);

  return router;
}

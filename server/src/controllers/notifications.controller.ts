import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createNotificationsController(container: Container) {
  const notificationsService = container.getNotificationsFacade();

  return {
    createTemplate: asyncHandler(async (req: Request, res: Response) => {
      const template = await notificationsService.createTemplate(req.body);
      res.status(201).json(template);
    }),

    listTemplates: asyncHandler(async (req: Request, res: Response) => {
      const templates = await notificationsService.listTemplates({
        type: req.query['type'] as string | undefined,
        channel: req.query['channel'] as string | undefined,
        isActive: req.query['isActive'] !== undefined ? Boolean(req.query['isActive']) : undefined,
      });
      res.json({ items: templates });
    }),

    getTemplate: asyncHandler(async (req: Request, res: Response) => {
      const template = await notificationsService.getTemplate(req.params['id']!);
      if (!template) {
        res.status(404).json({ error: 'Template not found' });
        return;
      }
      res.json(template);
    }),

    sendNotification: asyncHandler(async (req: Request, res: Response) => {
      const result = await notificationsService.sendNotification({
        ...req.body,
        scheduledAt: req.body.scheduledAt ? new Date(req.body.scheduledAt) : undefined,
      });
      res.json(result);
    }),

    sendTemplatedNotification: asyncHandler(async (req: Request, res: Response) => {
      const result = await notificationsService.sendTemplatedNotification({
        ...req.body,
        scheduledAt: req.body.scheduledAt ? new Date(req.body.scheduledAt) : undefined,
      });
      res.json(result);
    }),

    sendBatch: asyncHandler(async (req: Request, res: Response) => {
      const batch = await notificationsService.sendBatch({
        ...req.body,
        scheduledAt: req.body.scheduledAt ? new Date(req.body.scheduledAt) : undefined,
      });
      res.status(201).json(batch);
    }),

    getStats: asyncHandler(async (req: Request, res: Response) => {
      const stats = await notificationsService.getStats(
        new Date(req.query['from'] as string),
        new Date(req.query['to'] as string)
      );
      res.json(stats);
    }),

    registerDeviceToken: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await notificationsService.registerDeviceToken(
        req.user!.id,
        req.body.token,
        req.body.platform
      );
      res.status(201).json(result);
    }),

    getPreferences: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const prefs = await notificationsService.getPreferences(req.user!.id);
      res.json(prefs);
    }),

    updatePreferences: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const prefs = await notificationsService.updatePreferences(req.user!.id, req.body);
      res.json(prefs);
    }),

    listNotifications: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await notificationsService.listNotifications({
        userId: req.user!.id,
        status: req.query['status'] as string | undefined,
        channel: req.query['channel'] as string | undefined,
        cursor: req.query['cursor'] as string | undefined,
        limit: Number(req.query['limit']),
      });
      res.json(result);
    }),

    getUnreadCount: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const count = await notificationsService.getUnreadCount(req.user!.id);
      res.json({ count });
    }),

    markAllAsRead: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await notificationsService.markAllAsRead(req.user!.id);
      res.json({ success: true });
    }),

    markAsRead: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await notificationsService.markAsRead(req.user!.id, req.params['id']!);
      res.json({ success: true });
    }),
  };
}

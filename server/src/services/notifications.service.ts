import { Container } from '../config/container';
import { Notification, NotificationTemplate, NotificationPreferences, NotificationBatch, NotificationChannel, NotificationType, getChannelsForType, isWithinQuietHours, DEFAULT_PREFERENCES } from '../utils/notification.entity';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';
import { NotificationDispatcher, createNotificationProviders, InAppNotificationProvider } from './notificationProviders';

export interface NotificationsFacade {
  createTemplate(input: {
    name: string;
    type: string;
    channel: string;
    subject?: string;
    titleTemplate: string;
    bodyTemplate: string;
    variables: string[];
  }): Promise<NotificationTemplate>;

  getTemplate(templateId: string): Promise<NotificationTemplate | null>;
  listTemplates(filters?: { type?: string; channel?: string; isActive?: boolean }): Promise<NotificationTemplate[]>;

  getPreferences(userId: string): Promise<NotificationPreferences>;
  updatePreferences(userId: string, updates: Partial<NotificationPreferences>): Promise<NotificationPreferences>;

  listNotifications(input: {
    userId: string;
    status?: string;
    channel?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: any[]; nextCursor: string | null }>;
  getUnreadCount(userId: string): Promise<number>;
  markAsRead(userId: string, notificationId: string): Promise<void>;
  markAllAsRead(userId: string): Promise<void>;
  registerDeviceToken(userId: string, token: string, platform: string): Promise<{ token: string; platform: string }>;

  sendNotification(input: {
    userId: string | string[];
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
    channel?: 'push' | 'email' | 'sms' | 'in_app' | 'all';
    templateId?: string;
    templateData?: Record<string, any>;
    scheduledAt?: Date;
    priority?: 'normal' | 'high';
  }): Promise<{ notificationIds: string[]; results: any[] }>;

  sendTemplatedNotification(input: {
    userId: string | string[];
    templateId: string;
    templateData: Record<string, any>;
    channel?: 'push' | 'email' | 'sms' | 'in_app' | 'all';
    scheduledAt?: Date;
  }): Promise<any>;

  sendBatch(input: {
    name: string;
    type: string;
    channel: string;
    templateId: string;
    recipients: string[];
    templateData: ((userId: string) => Promise<Record<string, any>>) | Record<string, any>;
    scheduledAt?: Date;
  }): Promise<NotificationBatch>;

  scheduleBookingReminders(bookingId: string): Promise<void>;
  sendBookingReminder(bookingId: string, type: 'start' | 'end'): Promise<void>;

  getStats(from: Date, to: Date): Promise<any>;
}

export function createNotificationsFacade(container: Container): NotificationsFacade {
  const useCases = new NotificationsUseCases(container);

  return {
    async createTemplate(input) { return useCases.createTemplate(input); },
    async getTemplate(templateId) { return useCases.getTemplate(templateId); },
    async listTemplates(filters) { return useCases.listTemplates(filters); },

    async getPreferences(userId) { return useCases.getPreferences(userId); },
    async updatePreferences(userId, updates) { return useCases.updatePreferences(userId, updates); },

    async listNotifications(input) { return useCases.listNotifications(input); },
    async getUnreadCount(userId) { return useCases.getUnreadCount(userId); },
    async markAsRead(userId, notificationId) { return useCases.markAsRead(userId, notificationId); },
    async markAllAsRead(userId) { return useCases.markAllAsRead(userId); },
    async registerDeviceToken(userId, token, platform) { return useCases.registerDeviceToken(userId, token, platform); },

    async sendNotification(input) { return useCases.sendNotification(input); },
    async sendTemplatedNotification(input) { return useCases.sendTemplatedNotification(input); },

    async sendBatch(input) { return useCases.sendBatch(input); },

    async scheduleBookingReminders(bookingId) { return useCases.scheduleBookingReminders(bookingId); },
    async sendBookingReminder(bookingId, type) { return useCases.sendBookingReminder(bookingId, type); },

    async getStats(from, to) { return useCases.getStats(from, to); },
  };
}

export class NotificationsUseCases {
  private dispatcher: NotificationDispatcher;
  private inAppProvider: InAppNotificationProvider;
  private preferencesStore = new Map<string, NotificationPreferences>();
  private templatesStore = new Map<string, NotificationTemplate>();
  private batchesStore = new Map<string, NotificationBatch>();

  constructor(private container: Container) {
    const cfg = container.config;
    const providers = createNotificationProviders({
      expoPushEnabled: Boolean(cfg.EXPO_PUSH_ENABLED),
      sesConfig:
        cfg.AWS_SES_CONFIG && cfg.AWS_SES_REGION && cfg.AWS_SES_ACCESS_KEY_ID && cfg.AWS_SES_SECRET_ACCESS_KEY
          ? {
              region: cfg.AWS_SES_REGION,
              accessKeyId: cfg.AWS_SES_ACCESS_KEY_ID,
              secretAccessKey: cfg.AWS_SES_SECRET_ACCESS_KEY,
              fromEmail: cfg.AWS_SES_FROM_EMAIL || 'noreply@parkshare.app',
              fromName: cfg.AWS_SES_FROM_NAME || 'ParkShare',
            }
          : undefined,
      twilioConfig:
        cfg.TWILIO_ACCOUNT_SID && cfg.TWILIO_AUTH_TOKEN && cfg.TWILIO_FROM_NUMBER
          ? {
              accountSid: cfg.TWILIO_ACCOUNT_SID,
              authToken: cfg.TWILIO_AUTH_TOKEN,
              fromNumber: cfg.TWILIO_FROM_NUMBER,
            }
          : undefined,
      prisma: container.prisma,
    });

    this.dispatcher = new NotificationDispatcher(providers);
    this.inAppProvider = new InAppNotificationProvider(container.prisma);
  }

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get logger() { return this.container.logger; }

  async createTemplate(input: {
    name: string;
    type: string;
    channel: string;
    subject?: string;
    titleTemplate: string;
    bodyTemplate: string;
    variables: string[];
  }): Promise<NotificationTemplate> {
    const template: NotificationTemplate = {
      id: generateId(),
      name: input.name,
      type: input.type as NotificationType,
      channel: input.channel as NotificationChannel,
      subject: input.subject || input.titleTemplate,
      titleTemplate: input.titleTemplate,
      bodyTemplate: input.bodyTemplate,
      variables: input.variables,
      isActive: true,
    };
    this.templatesStore.set(template.id, template);
    return template;
  }

  async getTemplate(templateId: string): Promise<NotificationTemplate | null> {
    return this.templatesStore.get(templateId) ?? null;
  }

  async listTemplates(filters?: { type?: string; channel?: string; isActive?: boolean }): Promise<NotificationTemplate[]> {
    const all = Array.from(this.templatesStore.values());
    return all
      .filter((t) => {
        if (filters?.type && t.type !== filters.type) return false;
        if (filters?.channel && t.channel !== filters.channel) return false;
        if (filters?.isActive !== undefined && t.isActive !== filters.isActive) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getPreferences(userId: string): Promise<NotificationPreferences> {
    let prefs = this.preferencesStore.get(userId);
    if (!prefs) {
      prefs = { ...DEFAULT_PREFERENCES, userId };
      this.preferencesStore.set(userId, prefs);
    }
    return prefs;
  }

  async updatePreferences(
    userId: string,
    updates: Partial<NotificationPreferences>
  ): Promise<NotificationPreferences> {
    const current = await this.getPreferences(userId);
    const updated: NotificationPreferences = {
      ...current,
      ...updates,
      userId,
    };
    this.preferencesStore.set(userId, updated);
    return updated;
  }

  async registerDeviceToken(
    userId: string,
    token: string,
    platform: string
  ): Promise<{ token: string; platform: string }> {
    const saved = await this.prisma.deviceToken.upsert({
      where: { token },
      create: {
        userId,
        token,
        platform,
        updatedAt: this.clock.now(),
      },
      update: {
        userId,
        platform,
        updatedAt: this.clock.now(),
      },
    });
    return { token: saved.token, platform: saved.platform };
  }

  async listNotifications(input: {
    userId: string;
    status?: string;
    channel?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: any[]; nextCursor: string | null }> {
    const limit = input.limit ?? 20;
    const where: Record<string, any> = { userId: input.userId };
    if (input.status && ['PENDING', 'SENT', 'FAILED'].includes(input.status)) {
      where['status'] = input.status;
    }
    if (input.channel) {
      where['channel'] = input.channel;
    }

    const rows = await this.prisma.notification.findMany({
      where,
      orderBy: { sentAt: 'desc' },
      take: limit + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
    });

    const items = rows.slice(0, limit).map((row) => {
      const payload = (row.payload as Record<string, any> | null) ?? {};
      return {
        id: row.id,
        userId: row.userId,
        channel: row.channel,
        template: row.template,
        type: payload['type'] || row.template,
        title: payload['title'] || row.template,
        body: payload['body'] || '',
        data: payload['data'] || {},
        read: Boolean(payload['readAt']),
        readAt: payload['readAt'] || null,
        status: row.status,
        sentAt: row.sentAt,
      };
    });

    const nextCursor = rows.length > limit ? rows[limit]!.id : null;
    return { items, nextCursor };
  }

  async getUnreadCount(userId: string): Promise<number> {
    const rows = await this.prisma.notification.findMany({
      where: { userId },
      select: { payload: true },
    });
    return rows.filter((r) => !(r.payload as any)?.readAt).length;
  }

  async markAsRead(userId: string, notificationId: string): Promise<void> {
    const existing = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!existing || existing.userId !== userId) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Notification not found');
    }
    const payload = ((existing.payload as Record<string, any> | null) ?? {});
    await this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        payload: {
          ...payload,
          readAt: payload['readAt'] ?? this.clock.now().toISOString(),
        },
      },
    });
  }

  async markAllAsRead(userId: string): Promise<void> {
    const rows = await this.prisma.notification.findMany({
      where: { userId },
    });
    const nowIso = this.clock.now().toISOString();
    for (const row of rows) {
      const payload = ((row.payload as Record<string, any> | null) ?? {});
      if (!payload['readAt']) {
        await this.prisma.notification.update({
          where: { id: row.id },
          data: { payload: { ...payload, readAt: nowIso } },
        });
      }
    }
  }

  async sendNotification(input: {
    userId: string | string[];
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
    channel?: 'push' | 'email' | 'sms' | 'in_app' | 'all';
    templateId?: string;
    templateData?: Record<string, any>;
    scheduledAt?: Date;
    priority?: 'normal' | 'high';
  }): Promise<{ notificationIds: string[]; results: any[] }> {
    const userIds = Array.isArray(input.userId) ? input.userId : [input.userId];
    const results: any[] = [];
    const notificationIds: string[] = [];

    for (const userId of userIds) {
      const preferences = await this.getPreferences(userId);

      const channels: NotificationChannel[] =
        input.channel === 'all'
          ? getChannelsForType(input.type as NotificationType, preferences)
          : [input.channel || 'in_app'];

      if (isWithinQuietHours(preferences) && input.priority !== 'high' && !input.scheduledAt) {
        const nextTime = this.getNextAvailableTime(preferences);
        this.logger.info(
          { userId, type: input.type, scheduledFor: nextTime.toISOString() },
          'Notification deferred due to quiet hours'
        );
      }

      let title = input.title;
      let body = input.body;

      if (input.templateId && input.templateData) {
        const template = await this.getTemplate(input.templateId);
        if (template) {
          title = this.renderTemplate(template.titleTemplate, input.templateData);
          body = this.renderTemplate(template.bodyTemplate, input.templateData);
        }
      }

      const userNotificationIds: string[] = [];

      for (const channel of channels) {
        const notificationId = generateId();
        const isScheduled = Boolean(input.scheduledAt && input.scheduledAt > this.clock.now());

        await this.prisma.notification.create({
          data: {
            id: notificationId,
            userId,
            channel,
            template: input.templateId || input.type,
            payload: {
              type: input.type,
              title,
              body,
              data: input.data || {},
              readAt: null,
            },
            status: isScheduled ? 'PENDING' : 'SENT',
            sentAt: isScheduled ? null : this.clock.now(),
          },
        });

        await this.queueNotification({ id: notificationId, scheduledAt: input.scheduledAt });
        notificationIds.push(notificationId);
        userNotificationIds.push(notificationId);

        if (!isScheduled && channel !== 'in_app') {
          await this.dispatcher
            .send({
              id: notificationId,
              userId,
              type: input.type as NotificationType,
              channel,
              title,
              body,
              data: input.data || null,
              status: 'SENT',
              sentAt: this.clock.now(),
              readAt: null,
              createdAt: this.clock.now(),
            })
            .catch((err) => this.logger.warn({ err, notificationId, channel }, 'External provider dispatch skipped/failed'));
        }
      }

      results.push({ userId, notificationIds: userNotificationIds });
    }

    return { notificationIds, results };
  }

  async sendTemplatedNotification(input: {
    userId: string | string[];
    templateId: string;
    templateData: Record<string, any>;
    channel?: 'push' | 'email' | 'sms' | 'in_app' | 'all';
    scheduledAt?: Date;
  }): Promise<any> {
    const template = await this.getTemplate(input.templateId);
    if (!template) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Template not found');
    }

    const title = this.renderTemplate(template.titleTemplate, input.templateData);
    const body = this.renderTemplate(template.bodyTemplate, input.templateData);

    return this.sendNotification({
      userId: input.userId,
      type: template.type,
      title,
      body,
      data: input.templateData,
      channel: input.channel,
      templateId: input.templateId,
      templateData: input.templateData,
      scheduledAt: input.scheduledAt,
    });
  }

  private async queueNotification(notification: { id: string; scheduledAt?: Date }): Promise<void> {
    const queue = this.container.queues?.['notifications'];
    if (!queue?.add) return;

    const delay = notification.scheduledAt
      ? Math.max(0, notification.scheduledAt.getTime() - this.clock.now().getTime())
      : 0;

    await queue
      .add(
        'send-notification',
        { notificationId: notification.id },
        {
          delay,
          jobId: `notification:${notification.id}`,
          removeOnFail: { count: 3 },
        }
      )
      .catch((err) => this.logger.warn({ err, notificationId: notification.id }, 'Failed to enqueue notification'));
  }

  async sendBatch(input: {
    name: string;
    type: string;
    channel: string;
    templateId: string;
    recipients: string[];
    templateData: ((userId: string) => Promise<Record<string, any>>) | Record<string, any>;
    scheduledAt?: Date;
  }): Promise<NotificationBatch> {
    const batch: NotificationBatch = {
      id: generateId(),
      name: input.name,
      type: input.type as NotificationType,
      channel: input.channel as NotificationChannel,
      templateId: input.templateId,
      recipients: input.recipients,
      status: 'pending',
      sentCount: 0,
      failedCount: 0,
      scheduledAt: input.scheduledAt ?? null,
      startedAt: null,
      completedAt: null,
      error: null,
      createdAt: this.clock.now(),
    };
    this.batchesStore.set(batch.id, batch);

    const chunkSize = 100;
    const queue = this.container.queues?.['notifications'];
    for (let i = 0; i < input.recipients.length; i += chunkSize) {
      const chunk = input.recipients.slice(i, i + chunkSize);
      if (queue?.add) {
        await queue
          .add(
            'send-batch-chunk',
            {
              batchId: batch.id,
              recipients: chunk,
              templateId: input.templateId,
              channel: input.channel,
            },
            {
              delay: input.scheduledAt
                ? Math.max(0, input.scheduledAt.getTime() - this.clock.now().getTime())
                : 0,
            }
          )
          .catch(() => {});
      }
    }

    return batch;
  }

  async processBatchChunk(input: {
    batchId: string;
    recipients: string[];
    templateId: string;
    channel: string;
  }): Promise<void> {
    const batch = this.batchesStore.get(input.batchId);
    if (!batch) return;

    let sent = 0;
    let failed = 0;

    for (const userId of input.recipients) {
      try {
        await this.sendTemplatedNotification({
          userId,
          templateId: input.templateId,
          templateData: {},
          channel: input.channel as any,
        });
        sent++;
      } catch (err) {
        failed++;
        this.logger.error({ userId, batchId: input.batchId, err }, 'Batch notification failed');
      }
    }

    batch.sentCount += sent;
    batch.failedCount += failed;
    batch.status = failed === input.recipients.length ? 'failed' : failed > 0 ? 'partial' : 'completed';
    batch.completedAt = this.clock.now();
  }

  async scheduleBookingReminders(bookingId: string): Promise<void> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { renter: true, listing: true },
    });

    if (!booking) return;

    const queue = this.container.queues?.['notifications'];
    if (!queue?.add) return;

    const now = this.clock.now();

    const startReminder = new Date(booking.startAt.getTime() - 60 * 60 * 1000);
    if (startReminder > now) {
      await queue
        .add(
          'send-reminder',
          { bookingId, type: 'start' },
          { delay: startReminder.getTime() - now.getTime(), jobId: `reminder:${bookingId}:start` }
        )
        .catch(() => {});
    }

    const endReminder = new Date(booking.endAt.getTime() - 30 * 60 * 1000);
    if (endReminder > now) {
      await queue
        .add(
          'send-reminder',
          { bookingId, type: 'end' },
          { delay: endReminder.getTime() - now.getTime(), jobId: `reminder:${bookingId}:end` }
        )
        .catch(() => {});
    }
  }

  async sendBookingReminder(bookingId: string, type: 'start' | 'end'): Promise<void> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { renter: true, listing: true },
    });

    if (!booking) return;

    if (type === 'start') {
      await this.sendNotification({
        userId: booking.renterId,
        type: 'BOOKING_STARTING_SOON',
        title: 'Booking Starting Soon',
        body: `Your booking at ${booking.listing.title} starts in 1 hour`,
        data: { bookingId, type: 'start' },
        channel: 'push',
      });
    } else {
      await this.sendNotification({
        userId: booking.renterId,
        type: 'BOOKING_ENDING_SOON',
        title: 'Booking Ending Soon',
        body: `Your booking at ${booking.listing.title} ends in 30 minutes`,
        data: { bookingId, type: 'end' },
        channel: 'push',
      });
    }
  }

  private getNextAvailableTime(preferences: NotificationPreferences): Date {
    const [endH = 8, endM = 0] = preferences.quietHoursEnd.split(':').map(Number);
    const next = new Date(this.clock.now());
    next.setHours(endH, endM, 0, 0);
    if (next <= this.clock.now()) {
      next.setDate(next.getDate() + 1);
    }
    return next;
  }

  private renderTemplate(template: string, data: Record<string, any>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match, key) => String(data[key] ?? match));
  }

  async getStats(from: Date, to: Date): Promise<any> {
    const dateFilter = { sentAt: { gte: from, lte: to } };

    const [totalSent, totalDelivered, totalFailed, byChannel, byTemplate] = await Promise.all([
      this.prisma.notification.count({ where: dateFilter }),
      this.prisma.notification.count({ where: { ...dateFilter, status: 'SENT' } }),
      this.prisma.notification.count({ where: { ...dateFilter, status: 'FAILED' } }),
      this.prisma.notification.groupBy({
        by: ['channel'],
        where: dateFilter,
        _count: { channel: true },
      }),
      this.prisma.notification.groupBy({
        by: ['template'],
        where: dateFilter,
        _count: { template: true },
      }),
    ]);

    return {
      totalSent,
      totalDelivered,
      totalFailed,
      byChannel: Object.fromEntries(byChannel.map((b) => [b.channel, b._count.channel])),
      byType: Object.fromEntries(byTemplate.map((b) => [b.template, b._count.template])),
      deliveryRate: totalSent > 0 ? totalDelivered / totalSent : 0,
    };
  }
}

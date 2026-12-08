import { Notification, NotificationChannel } from '../utils/notification.entity';

export interface NotificationProvider {
  send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }>;
  sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>>;
}

export class ExpoPushProvider implements NotificationProvider {
  private baseUrl = 'https://exp.host/--/api/v2/push/send';
  private prisma: any;

  constructor(prisma: any) {
    this.prisma = prisma;
  }

  async send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
    try {
      const deviceToken = await this.prisma.deviceToken.findFirst({
        where: { userId: notification.userId },
        orderBy: { updatedAt: 'desc' },
      });

      if (!deviceToken || !deviceToken.token.startsWith('ExponentPushToken[')) {
        return { success: false, error: 'No Expo push token registered for user' };
      }

      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: deviceToken.token,
          title: notification.title,
          body: notification.body,
          data: notification.data,
          sound: 'default',
          priority: 'high',
        }),
      });

      const result = (await response.json()) as any;

      if (!response.ok || result?.errors) {
        return { success: false, error: result?.errors?.[0]?.message || 'Expo push send failed' };
      }

      return { success: true, providerId: result?.data?.id };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>> {
    const deviceTokens = await this.prisma.deviceToken.findMany({
      where: { userId: { in: notifications.map((n) => n.userId) } },
    });

    const tokenMap = new Map<string, string>(deviceTokens.map((dt: any) => [dt.userId, dt.token]));
    const validNotifications = notifications.filter((n) => {
      const token = tokenMap.get(n.userId);
      return Boolean(token && token.startsWith('ExponentPushToken['));
    });

    if (validNotifications.length === 0) {
      return notifications.map(() => ({ success: false, error: 'No Expo push tokens' }));
    }

    const messages = validNotifications.map((n) => ({
      to: tokenMap.get(n.userId)!,
      title: n.title,
      body: n.body,
      data: n.data,
      sound: 'default',
      priority: 'high',
    }));

    try {
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });

      const results = (await response.json()) as any;

      return validNotifications.map((_, i) => {
        const result = results?.data?.[i] ?? results?.[i];
        if (result?.status === 'ok') {
          return { success: true, providerId: result.id };
        }
        return { success: false, error: result?.message || 'Expo push batch failed' };
      });
    } catch (err: any) {
      return validNotifications.map(() => ({ success: false, error: err.message }));
    }
  }
}

export class FCMPushProvider implements NotificationProvider {
  private baseUrl = 'https://fcm.googleapis.com/fcm/send';
  private prisma: any;
  private serverKey: string;

  constructor(prisma: any, serverKey = '') {
    this.prisma = prisma;
    this.serverKey = serverKey;
  }

  async send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
    try {
      const deviceToken = await this.prisma.deviceToken.findFirst({
        where: { userId: notification.userId },
        orderBy: { updatedAt: 'desc' },
      });

      if (!deviceToken) {
        return { success: false, error: 'No FCM token registered for user' };
      }

      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `key=${this.serverKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: deviceToken.token,
          notification: {
            title: notification.title,
            body: notification.body,
          },
          data: notification.data,
        }),
      });

      if (!response.ok) {
        const error = (await response.json().catch(() => ({}))) as any;
        return { success: false, error: error.message || 'FCM send failed' };
      }

      const result = (await response.json()) as any;
      return { success: true, providerId: result.message_id };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>> {
    const userIds = notifications.map((n) => n.userId);
    const deviceTokens = await this.prisma.deviceToken.findMany({
      where: { userId: { in: userIds } },
    });

    const tokenMap = new Map<string, string>(deviceTokens.map((dt: any) => [dt.userId, dt.token]));
    const tokens = notifications.map((n) => tokenMap.get(n.userId)).filter(Boolean) as string[];

    if (tokens.length === 0) {
      return notifications.map(() => ({ success: false, error: 'No FCM tokens' }));
    }

    try {
      const first = notifications[0];
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `key=${this.serverKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          registration_ids: tokens,
          notification: {
            title: first?.title || '',
            body: first?.body || '',
          },
          data: first?.data || {},
        }),
      });

      if (!response.ok) {
        return notifications.map(() => ({ success: false, error: 'Batch send failed' }));
      }

      const result = (await response.json()) as any;
      return (result.results || []).map((r: any) => ({
        success: Boolean(r.message_id),
        providerId: r.message_id,
        error: r.error,
      }));
    } catch (err: any) {
      return notifications.map(() => ({ success: false, error: err.message }));
    }
  }
}

export class SESEmailProvider implements NotificationProvider {
  private config: {
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    fromEmail: string;
    fromName: string;
  };

  constructor(config: {
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    fromEmail: string;
    fromName: string;
  }) {
    this.config = config;
  }

  async send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
    try {
      console.log(
        `[EMAIL] From: ${this.config.fromEmail} To: ${notification.data?.['email'] || notification.userId} Subject: ${notification.title}`
      );
      return { success: true, providerId: `ses-${Date.now()}` };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>> {
    return notifications.map(() => ({ success: true, providerId: `ses-batch-${Date.now()}` }));
  }
}

export class TwilioSMSProvider implements NotificationProvider {
  private config: {
    accountSid: string;
    authToken: string;
    fromNumber: string;
  };

  constructor(config: {
    accountSid: string;
    authToken: string;
    fromNumber: string;
  }) {
    this.config = config;
  }

  async send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
    try {
      console.log(
        `[SMS] From: ${this.config.fromNumber} To: ${notification.data?.['phone'] || notification.userId} Body: ${notification.body}`
      );
      return { success: true, providerId: `twilio-${Date.now()}` };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>> {
    return notifications.map(() => ({ success: true, providerId: `twilio-batch-${Date.now()}` }));
  }
}

export class InAppNotificationProvider implements NotificationProvider {
  private prisma: any;

  constructor(prisma: any) {
    this.prisma = prisma;
  }

  async send(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
    try {
      const saved = await this.prisma.notification.create({
        data: {
          id: notification.id,
          userId: notification.userId,
          channel: notification.channel,
          template: notification.template || notification.type,
          payload: {
            type: notification.type,
            title: notification.title,
            body: notification.body,
            data: notification.data || {},
            readAt: notification.readAt ?? null,
          },
          status: 'SENT',
          sentAt: new Date(),
        },
      });
      return { success: true, providerId: saved.id };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; providerId?: string; error?: string }>> {
    try {
      await this.prisma.notification.createMany({
        data: notifications.map((n) => ({
          id: n.id,
          userId: n.userId,
          channel: n.channel,
          template: n.template || n.type,
          payload: {
            type: n.type,
            title: n.title,
            body: n.body,
            data: n.data || {},
            readAt: n.readAt ?? null,
          },
          status: 'SENT',
          sentAt: new Date(),
        })),
      });
      return notifications.map((n, i) => ({ success: true, providerId: `${n.id}-${i}` }));
    } catch (err: any) {
      return notifications.map(() => ({ success: false, error: err.message }));
    }
  }
}

export function createNotificationProviders(config: {
  expoPushEnabled?: boolean;
  sesConfig?: { region: string; accessKeyId: string; secretAccessKey: string; fromEmail: string; fromName: string };
  twilioConfig?: { accountSid: string; authToken: string; fromNumber: string };
  prisma: any;
}): Partial<Record<NotificationChannel, NotificationProvider>> {
  const providers: Partial<Record<NotificationChannel, NotificationProvider>> = {
    in_app: new InAppNotificationProvider(config.prisma),
  };

  if (config.expoPushEnabled) {
    providers.push = new ExpoPushProvider(config.prisma);
  }

  if (config.sesConfig) {
    providers.email = new SESEmailProvider(config.sesConfig);
  }

  if (config.twilioConfig) {
    providers.sms = new TwilioSMSProvider(config.twilioConfig);
  }

  return providers;
}

export class NotificationDispatcher {
  private providers: Partial<Record<NotificationChannel, NotificationProvider>>;
  private defaultChannels: NotificationChannel[];

  constructor(
    providers: Partial<Record<NotificationChannel, NotificationProvider>>,
    defaultChannels: NotificationChannel[] = ['in_app']
  ) {
    this.providers = providers;
    this.defaultChannels = defaultChannels;
  }

  async send(
    notification: Notification
  ): Promise<{ success: boolean; results: Array<{ channel: NotificationChannel; success: boolean; providerId?: string; error?: string }> }> {
    const channels: NotificationChannel[] =
      (notification.channel as string) === 'all' ? this.defaultChannels : [notification.channel];

    const results = await Promise.all(
      channels.map(async (channel) => {
        const provider = this.providers[channel];
        if (!provider) {
          return { channel, success: false, error: `No provider for channel: ${channel}` };
        }
        const result = await provider.send(notification);
        return { channel, ...result };
      })
    );

    const success = results.some((r) => r.success);
    return { success, results };
  }

  async sendBatch(notifications: Notification[]): Promise<Array<{ success: boolean; results: any[] }>> {
    return Promise.all(notifications.map((n) => this.send(n)));
  }
}

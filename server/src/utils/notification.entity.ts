import { NotificationType, NotificationStatus, NotificationChannel } from './contracts/index';

export type { NotificationType, NotificationStatus, NotificationChannel };
export type NotificationTypeType = NotificationType;
export type NotificationStatusType = NotificationStatus;
export type NotificationChannelType = NotificationChannel;

export interface Notification {
  id: string;
  userId: string;
  type: NotificationTypeType;
  channel: NotificationChannelType;
  title: string;
  body: string;
  data: Record<string, any> | null;
  status: NotificationStatusType;
  sentAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
  template?: string;
  templateData?: Record<string, any>;
}

export interface NotificationTemplate {
  id: string;
  name: string;
  type: NotificationTypeType;
  channel: NotificationChannelType;
  subject: string; // for email
  titleTemplate: string;
  bodyTemplate: string;
  variables: string[];
  isActive: boolean;
}

export interface NotificationPreferences {
  userId: string;
  pushEnabled: boolean;
  pushBookingConfirmed: boolean;
  pushBookingStarting: boolean;
  pushBookingEnding: boolean;
  pushPaymentReceived: boolean;
  pushRefundProcessed: boolean;
  pushListingApproved: boolean;
  pushDisputeRaised: boolean;
  pushReminders: boolean;
  emailEnabled: boolean;
  emailBookingConfirmed: boolean;
  emailBookingStarting: boolean;
  emailBookingEnding: boolean;
  emailPaymentReceived: boolean;
  emailRefundProcessed: boolean;
  emailListingApproved: boolean;
  emailDisputeRaised: boolean;
  emailReminders: boolean;
  emailMarketing: boolean;
  smsEnabled: boolean;
  smsBookingConfirmed: boolean;
  smsBookingStarting: boolean;
  smsBookingEnding: boolean;
  smsPaymentReceived: boolean;
  smsReminders: boolean;
  inAppEnabled: boolean;
  inAppBookingConfirmed: boolean;
  inAppBookingStarting: boolean;
  inAppBookingEnding: boolean;
  inAppPaymentReceived: boolean;
  inAppRefundProcessed: boolean;
  inAppListingApproved: boolean;
  inAppDisputeRaised: boolean;
  inAppReminders: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:MM in user timezone
  quietHoursEnd: string; // HH:MM in user timezone
  timezone: string;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
  userId: '',
  pushEnabled: true,
  pushBookingConfirmed: true,
  pushBookingStarting: true,
  pushBookingEnding: true,
  pushPaymentReceived: true,
  pushRefundProcessed: true,
  pushListingApproved: true,
  pushDisputeRaised: true,
  pushReminders: true,
  emailEnabled: true,
  emailBookingConfirmed: true,
  emailBookingStarting: true,
  emailBookingEnding: true,
  emailPaymentReceived: true,
  emailRefundProcessed: true,
  emailListingApproved: true,
  emailDisputeRaised: true,
  emailReminders: true,
  emailMarketing: false,
  smsEnabled: false,
  smsBookingConfirmed: false,
  smsBookingStarting: false,
  smsBookingEnding: false,
  smsPaymentReceived: false,
  smsReminders: false,
  inAppEnabled: true,
  inAppBookingConfirmed: true,
  inAppBookingStarting: true,
  inAppBookingEnding: true,
  inAppPaymentReceived: true,
  inAppRefundProcessed: true,
  inAppListingApproved: true,
  inAppDisputeRaised: true,
  inAppReminders: true,
  quietHoursEnabled: true,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  timezone: 'Asia/Kolkata',
};

export interface NotificationBatch {
  id: string;
  name: string;
  type: NotificationTypeType;
  channel: NotificationChannelType;
  templateId: string;
  recipients: string[]; // user IDs
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'partial';
  sentCount: number;
  failedCount: number;
  scheduledAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  error: string | null;
  createdAt: Date;
}

export interface NotificationStats {
  totalSent: number;
  totalDelivered: number;
  totalFailed: number;
  byChannel: Record<NotificationChannelType, { sent: number; delivered: number; failed: number }>;
  byType: Record<NotificationTypeType, { sent: number; delivered: number; failed: number }>;
  deliveryRate: number;
}

export const NOTIFICATION_TYPE_CHANNEL_MAP: Record<NotificationTypeType, NotificationChannelType[]> = {
  BOOKING_CONFIRMED: ['push', 'email', 'in_app'],
  BOOKING_STARTING_SOON: ['push', 'sms', 'in_app'],
  BOOKING_ENDING_SOON: ['push', 'sms', 'in_app'],
  BOOKING_COMPLETED: ['push', 'email', 'in_app'],
  BOOKING_CANCELLED: ['push', 'email', 'in_app'],
  PAYMENT_RECEIVED: ['push', 'email', 'in_app'],
  PAYMENT_FAILED: ['push', 'email', 'sms', 'in_app'],
  REFUND_PROCESSED: ['push', 'email', 'in_app'],
  HOST_BOOKING_REQUEST: ['push', 'email', 'in_app'],
  HOST_BOOKING_CANCELLED: ['push', 'email', 'in_app'],
  LISTING_APPROVED: ['push', 'email', 'in_app'],
  LISTING_REJECTED: ['push', 'email', 'in_app'],
  REVIEW_RECEIVED: ['push', 'in_app'],
  SYSTEM_ANNOUNCEMENT: ['push', 'email', 'in_app'],
  DISPUTE_RAISED: ['push', 'email', 'in_app'],
  DISPUTE_RESOLVED: ['push', 'email', 'in_app'],
};

export function getChannelsForType(type: NotificationTypeType, preferences: NotificationPreferences): NotificationChannelType[] {
  const channels = NOTIFICATION_TYPE_CHANNEL_MAP[type] || ['in_app'];
  
  const enabled: NotificationChannelType[] = [];
  
  if (channels.includes('push') && preferences.pushEnabled) enabled.push('push');
  if (channels.includes('email') && preferences.emailEnabled) enabled.push('email');
  if (channels.includes('sms') && preferences.smsEnabled) enabled.push('sms');
  if (channels.includes('in_app') && preferences.inAppEnabled) enabled.push('in_app');
  
  const typeKey = `inApp${type.charAt(0).toUpperCase() + type.slice(1).toLowerCase()}` as keyof NotificationPreferences;
  if (typeKey in preferences && channels.includes('in_app')) {
    if (!(preferences as any)[typeKey]) {
      const idx = enabled.indexOf('in_app');
      if (idx > -1) enabled.splice(idx, 1);
    }
  }
  
  return enabled;
}

export function isWithinQuietHours(preferences: NotificationPreferences): boolean {
  if (!preferences.quietHoursEnabled) return false;
  
  const now = new Date();
  const userTime = new Date(now.toLocaleString('en-US', { timeZone: preferences.timezone }));
  const currentMinutes = userTime.getHours() * 60 + userTime.getMinutes();
  
  const [startH = 22, startM = 0] = preferences.quietHoursStart.split(':').map(Number);
  const [endH = 8, endM = 0] = preferences.quietHoursEnd.split(':').map(Number);
  const startMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;
  
  if (startMinutes <= endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  } else {
    // Overnight quiet hours (e.g., 22:00 - 08:00)
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }
}
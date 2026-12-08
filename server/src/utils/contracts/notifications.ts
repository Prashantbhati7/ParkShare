import { z } from 'zod';

export const NotificationTypeSchema = z.enum([
  'BOOKING_CONFIRMED',
  'BOOKING_STARTING_SOON',
  'BOOKING_ENDING_SOON',
  'BOOKING_COMPLETED',
  'BOOKING_CANCELLED',
  'PAYMENT_RECEIVED',
  'PAYMENT_FAILED',
  'REFUND_PROCESSED',
  'HOST_BOOKING_REQUEST',
  'HOST_BOOKING_CANCELLED',
  'LISTING_APPROVED',
  'LISTING_REJECTED',
  'REVIEW_RECEIVED',
  'SYSTEM_ANNOUNCEMENT',
  'DISPUTE_RAISED',
  'DISPUTE_RESOLVED',
]);

export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationStatusSchema = z.enum(['PENDING', 'SENT', 'DELIVERED', 'FAILED', 'READ']);
export type NotificationStatus = z.infer<typeof NotificationStatusSchema>;

export const NotificationChannelSchema = z.enum(['push', 'email', 'sms', 'in_app']);
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;

import { Container } from '../config/container';

export interface SmsProvider {
  send(to: string, body: string): Promise<void>;
}

export class ConsoleSmsProvider implements SmsProvider {
  async send(to: string, body: string): Promise<void> {
    console.log(`[SMS] to=${to} body=${body}`);
  }
}

export class Msg91SmsProvider implements SmsProvider {
  constructor(private apiKey: string, private templateId: string) {}

  async send(to: string, body: string): Promise<void> {
    // Requires DLT-registered template
    throw new Error('MSG91 provider not implemented');
  }
}

export class TwilioSmsProvider implements SmsProvider {
  constructor(private accountSid: string, private authToken: string, private fromNumber: string) {}

  async send(to: string, body: string): Promise<void> {
    throw new Error('Twilio provider not implemented');
  }
}

export function getSmsProvider(container: Container): SmsProvider {
  const provider = container.config.SMS_PROVIDER;
  switch (provider) {
    case 'console':
      return new ConsoleSmsProvider();
    case 'msg91':
      return new Msg91SmsProvider(
        process.env['MSG91_API_KEY']!,
        process.env['MSG91_TEMPLATE_ID']!
      );
    case 'twilio':
      return new TwilioSmsProvider(
        process.env['TWILIO_ACCOUNT_SID']!,
        process.env['TWILIO_AUTH_TOKEN']!,
        process.env['TWILIO_FROM_NUMBER']!
      );
    default:
      throw new Error(`Unknown SMS provider: ${provider}`);
  }
}

export async function sendOtp(phone: string, code: string, container: Container): Promise<void> {
  const provider = getSmsProvider(container);
  const body = `Your ParkShare OTP is ${code}. Valid for 5 minutes. Do not share.`;
  await provider.send(phone, body);
}

export interface EmailProvider {
  send(to: string, subject: string, html: string, text?: string): Promise<void>;
}

export class ConsoleEmailProvider implements EmailProvider {
  constructor(private smtpUrl: string) {}

  async send(to: string, subject: string, html: string, text?: string): Promise<void> {
    console.log(`[EMAIL] to=${to} subject=${subject}`);
    // In development, Mailpit catches via SMTP
    // Actual sending would use nodemailer with this.smtpUrl
  }
}

export class SesEmailProvider implements EmailProvider {
  async send(to: string, subject: string, html: string, text?: string): Promise<void> {
    throw new Error('SES provider not implemented');
  }
}

export function getEmailProvider(container: Container): EmailProvider {
  return new ConsoleEmailProvider(container.config.EMAIL_SMTP_URL);
}

export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  container: Container,
  text?: string
): Promise<void> {
  const provider = getEmailProvider(container);
  await provider.send(to, subject, html, text);
}

export interface PushProvider {
  send(token: string, title: string, body: string, data?: Record<string, string>): Promise<void>;
}

export class FcmPushProvider implements PushProvider {
  constructor(private credentialsPath: string) {}

  async send(token: string, title: string, body: string, data?: Record<string, string>): Promise<void> {
    throw new Error('FCM provider not implemented');
  }
}

export function getPushProvider(container: Container): PushProvider {
  return new FcmPushProvider(container.config.FCM_CREDENTIALS_PATH || '');
}

export async function sendPush(
  token: string,
  title: string,
  body: string,
  container: Container,
  data?: Record<string, string>
): Promise<void> {
  const provider = getPushProvider(container);
  await provider.send(token, title, body, data);
}
import { createHmac, timingSafeEqual, randomBytes } from 'crypto';

export async function hashOtp(code: string, secret: string): Promise<Buffer> {
  return createHmac('sha256', secret).update(code).digest();
}

export async function verifyOtp(code: string, hash: Buffer, secret: string): Promise<boolean> {
  const computed = await hashOtp(code, secret);
  return timingSafeEqual(computed, hash);
}

export async function hashToken(token: string, secret: string): Promise<Buffer> {
  return createHmac('sha256', secret).update(token).digest();
}

export async function verifyToken(token: string, hash: Buffer, secret: string): Promise<boolean> {
  const computed = await hashToken(token, secret);
  return timingSafeEqual(computed, hash);
}

export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function verifyWebhookSignature(
  payload: Buffer,
  signature: string,
  secret: string
): boolean {
  const expected = createHmac('sha256', secret).update(payload).digest('hex');
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export interface KeyPair {
  privateKey: string;
  publicKey: string;
}

export async function generateEd25519KeyPair(): Promise<KeyPair> {
  const { privateKey, publicKey } = await import('crypto').then(c =>
    c.generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    })
  );
  return { privateKey, publicKey };
}
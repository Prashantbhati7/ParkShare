import { SignJWT, jwtVerify, importPKCS8, importSPKI } from 'jose';
import { existsSync, readFileSync } from 'fs';
import path from 'node:path';

export interface AccessTokenPayload {
  sub: string;
  sid: string;           // session family ID
  aud: 'app' | 'admin';
  capabilities: string[];
  iat: number;
  exp: number;
  jti: string;
}

let privateKeyCache: any = null;
let publicKeyCache: any = null;

function resolveKeyPath(filePath: string): string {
  if (existsSync(filePath)) return filePath;
  const candidates = [
    path.resolve(process.cwd(), filePath),
    path.resolve(process.cwd(), '..', filePath),
    path.resolve(__dirname, '../../..', filePath),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return filePath;
}

async function getPrivateKey(keyPath: string): Promise<any> {
  if (privateKeyCache) return privateKeyCache;
  const pem = readFileSync(resolveKeyPath(keyPath), 'utf-8');
  privateKeyCache = await importPKCS8(pem, 'EdDSA');
  return privateKeyCache;
}

async function getPublicKey(keyPath: string): Promise<any> {
  if (publicKeyCache) return publicKeyCache;
  const pem = readFileSync(resolveKeyPath(keyPath), 'utf-8');
  publicKeyCache = await importSPKI(pem, 'EdDSA');
  return publicKeyCache;
}

export async function createAccessToken(
  payload: Omit<AccessTokenPayload, 'iat' | 'exp' | 'jti'>,
  privateKeyPath: string,
  ttlSeconds: number
): Promise<string> {
  const privateKey = await getPrivateKey(privateKeyPath);
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ iss: 'parkshare', ...payload })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .setJti(crypto.randomUUID())
    .sign(privateKey);
}

export async function verifyAccessToken(
  token: string,
  publicKeyPath: string
): Promise<AccessTokenPayload> {
  const publicKey = await getPublicKey(publicKeyPath);
  const { payload } = await jwtVerify(token, publicKey, {
    issuer: 'parkshare',
    audience: ['app', 'admin'],
  });
  return payload as unknown as AccessTokenPayload;
}

/**
 * Decode token without verification (for logging/debugging)
 */
export function decodeToken(token: string): AccessTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const middle = parts[1];
    if (!middle) return null;
    const payload = JSON.parse(Buffer.from(middle, 'base64url').toString());
    return payload as AccessTokenPayload;
  } catch {
    return null;
  }
}
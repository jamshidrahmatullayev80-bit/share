import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

function loadOrCreatePersistentSecret(): string {
  const storageDir = path.resolve(process.env.LINKPHONE_STORAGE_DIR || './storage');
  const secretPath = path.join(storageDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(storageDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const PERSISTENT_FALLBACK_SECRET = loadOrCreatePersistentSecret();

export function getJwtSecret(): string {
  const configured = process.env.LINKPHONE_JWT_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : PERSISTENT_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: 'user' | 'device' | 'agent';
  deviceId?: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function signToken(
  payload: Omit<JwtPayload, 'iat' | 'exp'>,
  expiresInSeconds = 60 * 60 * 12
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(body).toString('utf8')) as JwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.exp || decoded.exp < now || !decoded.sub || !decoded.role) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function generatePairingCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashPairingCode(code: string): string {
  return crypto.createHmac('sha256', getJwtSecret()).update(code).digest('hex');
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'upload.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.slice(0, 120);
  return trimmed.length > 0 && trimmed !== '.' && trimmed !== '..' ? trimmed : 'upload.bin';
}

export function resolveSafeStoragePath(baseDir: string, storedName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, storedName);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    throw new Error('Unsafe storage path rejected');
  }
  return candidate;
}

interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = buckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);
    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
      return;
    }
    bucket.timestamps.push(now);
    buckets.set(key, bucket);
    next();
  };
}

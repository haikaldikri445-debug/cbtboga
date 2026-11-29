import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import { db } from '../db/index.ts';
import { examSessions } from '../db/schema.ts';

// Ephemeral fallback key if SESSION_SECRET is not provided in environment
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export interface AdminAuthRequest extends Request {
  adminUser?: {
    uid: string;
    email: string;
    method: 'firebase' | 'pin';
  };
}

export interface StudentSessionRequest extends Request {
  examSession?: typeof examSessions.$inferSelect;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(pin, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function verifyPlainPinConstantTime(inputPin: string, envPin: string): boolean {
  const a = Buffer.from(inputPin, 'utf8');
  const b = Buffer.from(envPin, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createAdminSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('hex');
  return `pin.${payload}.${sig}`;
}

export function verifyAdminSessionToken(token: string): boolean {
  if (!token.startsWith('pin.')) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (decoded.role !== 'admin' || typeof decoded.exp !== 'number') return false;
    return decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export const requireAdminAuth = async (
  req: AdminAuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Akses ditolak: Token otentikasi admin tidak ditemukan.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();

  // Check HMAC-signed Admin PIN session token
  if (token.startsWith('pin.')) {
    if (verifyAdminSessionToken(token)) {
      req.adminUser = { uid: 'pin-admin', email: 'admin boga', method: 'pin' };
      return next();
    }
    return res.status(401).json({ error: 'Sesi PIN Admin tidak valid atau telah berakhir.' });
  }

  // Verify Firebase ID Token
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    await getOrCreateUser(decodedToken.uid, decodedToken.email || 'admin@madrasah.id');
    req.adminUser = {
      uid: decodedToken.uid,
      email: decodedToken.email || 'admin@madrasah.id',
      method: 'firebase',
    };
    return next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Token otentikasi Firebase tidak valid.' });
  }
};

export const requireStudentSession = async (
  req: StudentSessionRequest,
  res: Response,
  next: NextFunction
) => {
  const tokenHeader = req.headers['x-exam-session-token'];
  const token = typeof tokenHeader === 'string' ? tokenHeader.trim() : '';

  if (!token) {
    return res.status(401).json({ error: 'Token sesi ujian tidak ditemukan.' });
  }

  try {
    const rows = await db
      .select()
      .from(examSessions)
      .where(eq(examSessions.sessionToken, token))
      .limit(1);

    if (!rows.length) {
      return res.status(401).json({ error: 'Sesi ujian tidak valid atau telah direset proktor.' });
    }

    req.examSession = rows[0];
    return next();
  } catch (error) {
    console.error('Student session lookup failed:', error);
    return res.status(500).json({ error: 'Gagal memverifikasi sesi ujian.' });
  }
};

import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  examResults,
  examSessions,
  exams,
  institutionSettings,
  mediaAssets,
  participants,
  supabaseIntegrations,
} from './src/db/schema.ts';
import { ensureInitialSeed } from './src/db/seed.ts';
import {
  fetchAndParseGoogleForm,
  isSafeGoogleImageUrl,
  submitNativeGoogleFormResponse,
} from './src/lib/google-form-parser.ts';
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
  testSupabaseRestConnection,
  upsertSupabaseRows,
  validateSupabaseUrl,
} from './src/lib/supabase-sync.ts';
import {
  type AdminAuthRequest,
  type StudentSessionRequest,
  createAdminSessionToken,
  hashPin,
  requireAdminAuth,
  requireStudentSession,
  verifyPinHash,
  verifyPlainPinConstantTime,
} from './src/middleware/auth.ts';

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '6mb' }));

// ==========================================
// ZOD SCHEMAS
// ==========================================
const studentLoginSchema = z.object({
  examNumber: z.string().trim().min(1, 'Nomor peserta wajib diisi').max(64),
  fullName: z.string().trim().min(1, 'Nama peserta wajib diisi').max(120),
  examId: z.coerce.number().int().positive('Pilih mata pelajaran ujian'),
});

const studentAnswerSchema = z.object({
  questionId: z.number().int().positive(),
  selectedOption: z.string().max(10000).nullable(),
  isDoubtful: z.boolean(),
  remainingSeconds: z.number().int().min(0).optional(),
});

const studentViolationSchema = z.object({
  reason: z.string().trim().min(1).max(200),
  awaySeconds: z.number().min(0).max(36000).optional(),
});

const adminPinSchema = z.object({
  pin: z.string().trim().min(4, 'PIN minimal 4 karakter').max(32),
});

const changePinSchema = z.object({
  newPin: z.string().trim().min(4, 'PIN baru minimal 4 karakter').max(32),
});

const settingsUpdateSchema = z.object({
  schoolName: z.string().trim().min(2).max(160),
  logoUrl: z.string().trim().min(1).max(500),
  academicYear: z.string().trim().min(4).max(32),
  examEventName: z.string().trim().min(2).max(200),
  passingScore: z.coerce.number().int().min(0).max(100),
  maxViolations: z.coerce.number().int().min(1).max(20).default(3),
});

const participantSchema = z.object({
  examNumber: z.string().trim().min(1).max(64),
  fullName: z.string().trim().min(1).max(120),
  nisn: z.string().trim().max(40).default(''),
  className: z.string().trim().min(1).max(60).default('IX A'),
  isActive: z.boolean().default(true),
});

const participantImportSchema = z.object({
  items: z.array(participantSchema).min(1).max(2000),
});

const examSchema = z.object({
  examName: z.string().trim().max(180).optional(),
  title: z.string().trim().max(180).optional(),
  subjectName: z.string().trim().max(120).optional(),
  examUrl: z.string().trim().min(1, 'URL Soal Google Form wajib diisi').max(1000),
  displayMode: z.enum(['native', 'iframe']).default('native'),
  openAt: z.string().trim().nullable().optional(),
  closeAt: z.string().trim().nullable().optional(),
  durationMinutes: z.coerce.number().int().min(1).max(720),
  examDate: z.string().trim().max(64).optional(),
  examTime: z.string().trim().max(64).optional(),
  passingScore: z.coerce.number().int().min(0).max(100).default(75),
  isActive: z.boolean().default(true),
  randomizeQuestions: z.boolean().default(false),
});

const studentSubmitSchema = z.object({
  forceCheat: z.boolean().optional(),
  isAutoTimeout: z.boolean().optional(),
  emailAddress: z.string().trim().max(200).optional(),
  nativeAnswers: z
    .record(
      z.string().max(40),
      z.union([z.string().max(10000), z.array(z.string().max(2000))])
    )
    .optional(),
});

const mediaUploadSchema = z.object({
  filename: z.string().trim().min(1).max(180),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  dataBase64: z.string().min(8),
});

const resetParticipantSchema = z.object({
  participantId: z.coerce.number().int().positive(),
  examId: z.coerce.number().int().positive(),
});

const resetParticipantsBulkSchema = z.object({
  items: z
    .array(resetParticipantSchema)
    .min(1, 'Pilih minimal 1 peserta untuk direset.')
    .max(2000),
});

const unlockSessionSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
});

const supabaseConfigSchema = z.object({
  supabaseUrl: z.string().trim().max(300),
  storageBucket: z.string().trim().min(1).max(100).default('cbt-media'),
  isEnabled: z.boolean().default(false),
  anonKey: z.string().trim().max(1000).optional(),
  serviceRoleKey: z.string().trim().max(1000).optional(),
  clearKeys: z.boolean().optional(),
});

// ==========================================
// HELPERS
// ==========================================
function isSafeImageUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  return (
    url.startsWith('/api/media/') ||
    url.startsWith('/src/assets/images/') ||
    url.startsWith('https://') ||
    url.startsWith('http://')
  );
}

const ALLOWED_SHORTENER_HOSTS = new Set([
  'forms.gle',
  'goo.gl',
  'bit.ly',
  'www.bit.ly',
  'bitly.com',
  's.id',
  'tinyurl.com',
  'rb.gy',
  'gg.gg',
  'cutt.ly',
  'shorturl.at',
  'is.gd',
  'tiny.cc',
  'rebrand.ly',
]);

function isDocsGoogleFormUrl(u: URL): boolean {
  return (
    u.protocol === 'https:' &&
    (!u.port || u.port === '443') &&
    !u.username &&
    !u.password &&
    u.hostname.toLowerCase() === 'docs.google.com' &&
    u.pathname.startsWith('/forms/')
  );
}

async function normalizeAndValidateGoogleFormUrl(
  rawUrl: string
): Promise<{ valid: true; url: string } | { valid: false; error: string }> {
  let trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL Soal Google Form wajib diisi.' };
  }

  // Allow users to paste short links like bit.ly/xxx without typing https://
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Format URL Soal tidak valid.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'URL Soal Google Form harus menggunakan protokol https://.',
    };
  }

  if ((parsed.port && parsed.port !== '443') || parsed.username || parsed.password) {
    return { valid: false, error: 'Format URL Soal tidak diizinkan.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isDocsForm = isDocsGoogleFormUrl(parsed);
  const isShortLink =
    ALLOWED_SHORTENER_HOSTS.has(host) && parsed.pathname.length > 1;

  if (!isDocsForm && !isShortLink) {
    return {
      valid: false,
      error:
        'URL Soal harus berupa tautan Google Form (docs.google.com/forms/..., forms.gle/..., atau short link seperti bit.ly/..., s.id/..., tinyurl.com/...).',
    };
  }

  // Safely resolve allowlisted short links (bit.ly, forms.gle, s.id, etc.) to docs.google.com/forms/...
  if (isShortLink) {
    let currentUrl = parsed;
    let resolvedDocsForm: URL | null = null;

    for (let hop = 0; hop < 4; hop++) {
      try {
        const resp = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(5000),
        });
        resp.body?.cancel().catch(() => {});

        const location = resp.headers.get('location');
        if (!location || resp.status < 300 || resp.status >= 400) {
          break;
        }

        const nextUrl = new URL(location, currentUrl.toString());
        if (
          nextUrl.protocol !== 'https:' ||
          (nextUrl.port && nextUrl.port !== '443') ||
          nextUrl.username ||
          nextUrl.password
        ) {
          return {
            valid: false,
            error: 'Tautan pendek mengarah ke tujuan yang tidak aman.',
          };
        }

        if (isDocsGoogleFormUrl(nextUrl)) {
          resolvedDocsForm = nextUrl;
          break;
        }

        const nextHost = nextUrl.hostname.toLowerCase();
        if (ALLOWED_SHORTENER_HOSTS.has(nextHost) && nextUrl.pathname.length > 1) {
          currentUrl = nextUrl;
          continue;
        }

        return {
          valid: false,
          error:
            'Tautan pendek tersebut tidak mengarah ke Google Form (docs.google.com/forms/...). Pastikan link mengarah langsung ke formulir publik.',
        };
      } catch {
        break;
      }
    }

    if (resolvedDocsForm) {
      parsed = resolvedDocsForm;
    } else if (host !== 'forms.gle') {
      return {
        valid: false,
        error:
          'Tidak dapat mendeteksi tautan Google Form dari short link tersebut. Pastikan link aktif atau tempel URL lengkap https://docs.google.com/forms/...',
      };
    }
  }

  if (isDocsGoogleFormUrl(parsed)) {
    if (parsed.pathname.endsWith('/edit')) {
      parsed.pathname = parsed.pathname.replace(/\/edit$/, '/viewform');
    }
    parsed.searchParams.set('embedded', 'true');
  }

  return { valid: true, url: parsed.toString() };
}

function formatDatePart(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatTimePart(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

let cachedInstitution: any = null;
let institutionCacheTime = 0;
let cachedActiveExams: any = null;
let examsCacheTime = 0;

async function getInstitutionPublic() {
  const now = Date.now();
  if (cachedInstitution && now - institutionCacheTime < 30000) {
    return cachedInstitution;
  }
  const rows = await db.select().from(institutionSettings).limit(1);
  if (!rows.length) return null;
  const row = rows[0];
  cachedInstitution = {
    id: row.id,
    schoolName: row.schoolName,
    logoUrl: row.logoUrl,
    academicYear: row.academicYear,
    examEventName: row.examEventName,
    passingScore: row.passingScore,
    maxViolations: row.maxViolations ?? 3,
  };
  institutionCacheTime = now;
  return cachedInstitution;
}

async function finalizeExamSession(
  session: typeof examSessions.$inferSelect,
  isCheatLock: boolean
) {
  const [examRow] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, session.examId))
    .limit(1);

  if (!examRow) {
    throw new Error('Data ujian tidak ditemukan.');
  }

  const passingStatus = isCheatLock
    ? 'Dicurigai Curang'
    : 'Terkirim via Google Form';
  const integrityStatus = isCheatLock ? 'Dicurigai Curang' : 'Normal';
  const statusNote = isCheatLock ? 'Dicurigai Curang' : 'Selesai';
  const completedAt = new Date();

  await db
    .update(examSessions)
    .set({
      isCompleted: true,
      endTime: completedAt,
      statusNote,
      remainingSeconds: isCheatLock ? 0 : session.remainingSeconds,
    })
    .where(eq(examSessions.id, session.id));

  const [savedResult] = await db
    .insert(examResults)
    .values({
      examId: session.examId,
      participantId: session.participantId,
      totalCorrect: 0,
      totalWrong: 0,
      totalEmpty: 0,
      finalScore: 0,
      passingStatus,
      integrityStatus,
      completedAt,
    })
    .onConflictDoUpdate({
      target: [examResults.examId, examResults.participantId],
      set: {
        totalCorrect: 0,
        totalWrong: 0,
        totalEmpty: 0,
        finalScore: 0,
        passingStatus,
        integrityStatus,
        completedAt,
      },
    })
    .returning();

  const [participantRow] = await db
    .select()
    .from(participants)
    .where(eq(participants.id, session.participantId))
    .limit(1);

  return {
    ...savedResult,
    totalQuestions: 0,
    passingScoreThreshold: examRow.passingScore,
    examTitle: examRow.title,
    subjectName: examRow.subjectName,
    participantName: participantRow?.fullName ?? '',
    examNumber: participantRow?.examNumber ?? '',
    className: participantRow?.className ?? '',
    violationsCount: session.violationsCount,
  };
}

// ==========================================
// PUBLIC & MEDIA ROUTES
// ==========================================
app.get('/api/public/bootstrap', async (_req, res) => {
  try {
    await ensureInitialSeed();
    const institution = await getInstitutionPublic();
    const now = Date.now();
    let activeExams = cachedActiveExams;
    if (!activeExams || now - examsCacheTime > 15000) {
      activeExams = await db
        .select()
        .from(exams)
        .where(eq(exams.isActive, true))
        .orderBy(asc(exams.id));

      cachedActiveExams = activeExams;
      examsCacheTime = now;
    }

    return res.json({
      institution,
      exams: (activeExams as any[]).map((e) => ({
        ...e,
        questionCount: 0,
      })),
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    return res
      .status(500)
      .json({ error: 'Gagal memuat konfigurasi sistem ujian.' });
  }
});

app.get('/api/media/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).send('ID media tidak valid.');
  }
  try {
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1);

    if (!rows.length) {
      return res.status(404).send('Gambar tidak ditemukan.');
    }

    const asset = rows[0];
    const buffer = Buffer.from(asset.dataBase64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buffer);
  } catch (error) {
    console.error('Media serve error:', error);
    return res.status(500).send('Gagal memuat aset gambar.');
  }
});

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
]);

function detectRasterImageMime(buf: Uint8Array): string | null {
  if (buf.length < 12) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return 'image/gif';
  }
  // WEBP (RIFF....WEBP)
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  // BMP
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return 'image/bmp';
  }
  // AVIF / HEIF (....ftypavif or ....ftypavis)
  if (
    buf[4] === 0x66 &&
    buf[5] === 0x74 &&
    buf[6] === 0x79 &&
    buf[7] === 0x70
  ) {
    const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'image/avif';
    }
  }
  return null;
}

function buildGoogleImageCandidates(initialSafeUrl: string): string[] {
  const candidates: string[] = [initialSafeUrl];
  try {
    const parsed = new URL(initialSafeUrl);
    const host = parsed.hostname.toLowerCase();
    let mediaId: string | null = null;

    if (host.endsWith('googleusercontent.com') && parsed.pathname.startsWith('/d/')) {
      const m = parsed.pathname.match(/^\/d\/([a-zA-Z0-9_-]{18,128})/);
      if (m?.[1]) mediaId = m[1];
    } else if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
      const qId = parsed.searchParams.get('id');
      if (qId && /^[a-zA-Z0-9_-]{18,128}$/.test(qId)) {
        mediaId = qId;
      }
    }

    if (mediaId) {
      const encodedId = encodeURIComponent(mediaId);
      const extras = [
        `https://lh3.googleusercontent.com/d/${encodedId}=w1600`,
        `https://drive.google.com/thumbnail?id=${encodedId}&sz=w1600`,
        `https://drive.usercontent.google.com/download?id=${encodedId}&export=view`,
        `https://drive.google.com/uc?export=view&id=${encodedId}`,
      ];
      for (const extra of extras) {
        const safeExtra = isSafeGoogleImageUrl(extra);
        if (safeExtra && safeExtra.startsWith('https://') && !candidates.includes(safeExtra)) {
          candidates.push(safeExtra);
        }
      }
    }
  } catch {
    // ignore candidate expansion error
  }
  return candidates;
}

app.get('/api/google-form-image', async (req, res) => {
  const rawUrl = typeof req.query.u === 'string' ? req.query.u : '';
  const initialSafeUrl = isSafeGoogleImageUrl(rawUrl);
  if (!initialSafeUrl || !initialSafeUrl.startsWith('https://')) {
    return res.status(400).send('URL gambar Google Form tidak valid.');
  }

  try {
    const candidates = buildGoogleImageCandidates(initialSafeUrl);

    for (const startUrl of candidates) {
      let currentUrl = startUrl;
      let finalResp: Response | null = null;
      let blockedRedirect = false;

      for (let hop = 0; hop < 5; hop++) {
        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'image/webp,image/png,image/jpeg,image/gif,image/avif;q=0.5,image/*;q=0.4',
          },
          signal: AbortSignal.timeout(8000),
        });

        if (resp.status >= 300 && resp.status < 400) {
          resp.body?.cancel().catch(() => {});
          const loc = resp.headers.get('location');
          if (!loc) break;
          const resolved = new URL(loc, currentUrl).toString();
          const safeNext = isSafeGoogleImageUrl(resolved);
          if (!safeNext || !safeNext.startsWith('https://')) {
            blockedRedirect = true;
            break;
          }
          currentUrl = safeNext;
          continue;
        }

        finalResp = resp;
        break;
      }

      if (blockedRedirect || !finalResp || !finalResp.ok) {
        finalResp?.body?.cancel().catch(() => {});
        continue;
      }

      const contentLen = Number(finalResp.headers.get('content-length') || '0');
      if (contentLen > 8 * 1024 * 1024) {
        finalResp.body?.cancel().catch(() => {});
        return res.status(413).send('Ukuran gambar terlalu besar.');
      }

      const rawContentType = (finalResp.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const arrayBuf = await finalResp.arrayBuffer();
      if (arrayBuf.byteLength > 8 * 1024 * 1024) {
        return res.status(413).send('Ukuran gambar terlalu besar.');
      }

      const buffer = Buffer.from(arrayBuf);
      const sniffedMime = detectRasterImageMime(buffer);
      let resolvedMime: string | null = null;

      if (ALLOWED_IMAGE_MIME_TYPES.has(rawContentType)) {
        resolvedMime = rawContentType;
      } else if (
        sniffedMime &&
        (!rawContentType ||
          rawContentType === 'application/octet-stream' ||
          rawContentType === 'binary/octet-stream')
      ) {
        resolvedMime = sniffedMime;
      }

      if (!resolvedMime) {
        continue;
      }

      res.setHeader('Content-Type', resolvedMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(buffer);
    }

    return res.status(404).send('Gambar soal tidak tersedia.');
  } catch (error) {
    console.error('Google Form image proxy error:', error);
    return res.status(502).send('Gagal memuat gambar Google Form.');
  }
});

// ==========================================
// STUDENT / PARTICIPANT ROUTES
// ==========================================
app.post('/api/student/login', async (req, res) => {
  const parsed = studentLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Input login tidak valid.',
    });
  }

  const { examNumber, fullName, examId } = parsed.data;

  try {
    await ensureInitialSeed();

    const allMatches = await db
      .select()
      .from(participants)
      .where(sql`lower(${participants.examNumber}) = lower(${examNumber})`)
      .limit(1);

    if (!allMatches.length || !allMatches[0].isActive) {
      return res.status(404).json({
        code: 'PARTICIPANT_NOT_FOUND',
        message: 'Data tidak ditemukan - No Peserta tidak ada di Database.',
      });
    }

    const participant = allMatches[0];
    const normalizedInputName = fullName.trim().toLowerCase().replace(/\s+/g, ' ');
    const normalizedDbName = participant.fullName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

    if (normalizedInputName !== normalizedDbName) {
      return res.status(401).json({
        code: 'NAME_MISMATCH',
        message:
          'Data tidak ditemukan - Nama Peserta tidak sesuai dengan No Peserta di Database.',
      });
    }

    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.isActive, true)))
      .limit(1);

    if (!exam) {
      return res.status(404).json({
        code: 'EXAM_NOT_FOUND',
        message: 'Ujian tidak aktif atau tidak ditemukan.',
      });
    }

    if (!exam.examUrl) {
      return res.status(400).json({
        code: 'NO_EXAM_URL',
        message: 'Tautan Google Form untuk ujian ini belum diatur oleh Admin.',
      });
    }

    const nowMs = Date.now();
    if (exam.openAt && nowMs < new Date(exam.openAt).getTime()) {
      return res.status(403).json({
        code: 'EXAM_NOT_OPEN',
        message: `Ujian belum dibuka. Jadwal buka: ${new Date(exam.openAt).toLocaleString('id-ID')}.`,
      });
    }
    if (exam.closeAt && nowMs > new Date(exam.closeAt).getTime()) {
      return res.status(403).json({
        code: 'EXAM_CLOSED',
        message: 'Waktu akses ujian ini sudah ditutup.',
      });
    }

    // Check existing completion in exam_results or exam_sessions
    const existingResults = await db
      .select()
      .from(examResults)
      .where(
        and(
          eq(examResults.examId, exam.id),
          eq(examResults.participantId, participant.id)
        )
      )
      .limit(1);

    if (existingResults.length) {
      return res.status(409).json({
        code: 'ALREADY_COMPLETED',
        message:
          'Maaf Anda sudah mengikuti ujian ini. Jika ingin mengulang, silakan hubungi admin.',
      });
    }

    const existingSessions = await db
      .select()
      .from(examSessions)
      .where(
        and(
          eq(examSessions.examId, exam.id),
          eq(examSessions.participantId, participant.id)
        )
      )
      .limit(1);

    let session: typeof examSessions.$inferSelect;

    if (existingSessions.length) {
      const existing = existingSessions[0];
      if (existing.isCompleted) {
        return res.status(409).json({
          code: 'ALREADY_COMPLETED',
          message:
            'Maaf Anda sudah mengikuti ujian ini. Jika ingin mengulang, silakan hubungi admin.',
        });
      }
      if (existing.isLocked) {
        session = existing;
      } else {
        // Resume session with server-authoritative remaining time
        const elapsedSeconds = Math.floor(
          (Date.now() - new Date(existing.startTime).getTime()) / 1000
        );
        const totalAllowed = exam.durationMinutes * 60;
        const computedRemaining = Math.max(0, totalAllowed - elapsedSeconds);

        if (computedRemaining <= 0) {
          await finalizeExamSession(existing, false);
          return res.status(409).json({
            code: 'ALREADY_COMPLETED',
            message:
              'Waktu ujian untuk sesi Anda telah habis. Hubungi proktor jika memerlukan reset.',
          });
        }

        const [updated] = await db
          .update(examSessions)
          .set({ remainingSeconds: computedRemaining })
          .where(eq(examSessions.id, existing.id))
          .returning();
        session = updated;
      }
    } else {
      const newToken = crypto.randomBytes(32).toString('hex');
      const clientIp = req.ip || req.socket.remoteAddress || '';

      const [inserted] = await db
        .insert(examSessions)
        .values({
          examId: exam.id,
          participantId: participant.id,
          sessionToken: newToken,
          questionOrderJson: '[]',
          remainingSeconds: exam.durationMinutes * 60,
          isCompleted: false,
          isLocked: false,
          violationsCount: 0,
          statusNote: 'Normal',
          ipAddress: String(clientIp).slice(0, 64),
        })
        .returning();
      session = inserted;
    }

    const instConfig = await getInstitutionPublic();
    const maxViolations = instConfig?.maxViolations ?? 3;

    let effectiveDisplayMode: 'native' | 'iframe' =
      exam.displayMode === 'iframe' ? 'iframe' : 'native';
    let nativeForm = null;

    if (effectiveDisplayMode === 'native') {
      const parsedForm = await fetchAndParseGoogleForm(exam.examUrl);
      if (parsedForm.ok) {
        nativeForm = parsedForm.data.schema;
      } else {
        // Fallback safely to iframe mode if form requires Google Sign-In or fails parsing
        effectiveDisplayMode = 'iframe';
      }
    }

    return res.json({
      sessionToken: session.sessionToken,
      sessionId: session.id,
      remainingSeconds: session.remainingSeconds,
      violationsCount: session.violationsCount,
      isLocked: Boolean(session.isLocked),
      maxViolations,
      participant: {
        id: participant.id,
        examNumber: participant.examNumber,
        fullName: participant.fullName,
        className: participant.className,
        nisn: participant.nisn,
      },
      exam: {
        id: exam.id,
        title: exam.title,
        subjectName: exam.subjectName,
        examUrl: exam.examUrl,
        displayMode: effectiveDisplayMode,
        openAt: exam.openAt ? exam.openAt.toISOString() : null,
        closeAt: exam.closeAt ? exam.closeAt.toISOString() : null,
        durationMinutes: exam.durationMinutes,
        passingScore: exam.passingScore,
      },
      nativeForm,
    });
  } catch (error) {
    console.error('Student login error:', error);
    return res.status(500).json({
      code: 'SERVER_ERROR',
      message: 'Terjadi gangguan pada server saat memverifikasi peserta.',
    });
  }
});

app.post(
  '/api/student/violation',
  requireStudentSession,
  async (req: StudentSessionRequest, res) => {
    const session = req.examSession!;
    const instConfig = await getInstitutionPublic();
    const maxViolations = instConfig?.maxViolations ?? 3;

    if (session.isCompleted) {
      return res.json({
        locked: true,
        isCompleted: true,
        violationsCount: session.violationsCount,
        maxViolations,
      });
    }

    if (session.isLocked) {
      return res.json({
        locked: true,
        isCompleted: false,
        violationsCount: session.violationsCount,
        maxViolations,
      });
    }

    const parsed = studentViolationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Data pelanggaran tidak valid.' });
    }

    try {
      const cleanReason = parsed.data.reason.replace(/\s+/g, ' ').trim().slice(0, 140);
      const [incremented] = await db
        .update(examSessions)
        .set({
          violationsCount: sql`${examSessions.violationsCount} + 1`,
        })
        .where(eq(examSessions.id, session.id))
        .returning();

      if (!incremented) {
        return res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      }

      const nextCount = incremented.violationsCount;
      const locked = nextCount >= maxViolations;
      const nextNote = locked
        ? `Terkunci (${nextCount}/${maxViolations}): ${cleanReason}`
        : `Pelanggaran ${nextCount}/${maxViolations}: ${cleanReason}`;

      await db
        .update(examSessions)
        .set({
          isLocked: locked,
          statusNote: nextNote,
        })
        .where(eq(examSessions.id, session.id));

      return res.json({
        locked,
        isCompleted: false,
        violationsCount: nextCount,
        maxViolations,
      });
    } catch (error) {
      console.error('Record violation error:', error);
      return res.status(500).json({ error: 'Gagal mencatat pelanggaran.' });
    }
  }
);

app.get(
  '/api/student/session-status',
  requireStudentSession,
  async (req: StudentSessionRequest, res) => {
    const session = req.examSession!;
    const instConfig = await getInstitutionPublic();
    const maxViolations = instConfig?.maxViolations ?? 3;
    return res.json({
      isLocked: Boolean(session.isLocked),
      isCompleted: Boolean(session.isCompleted),
      violationsCount: session.violationsCount,
      maxViolations,
    });
  }
);

app.post(
  '/api/student/submit',
  requireStudentSession,
  async (req: StudentSessionRequest, res) => {
    const session = req.examSession!;
    if (session.isLocked) {
      return res.status(423).json({
        error: 'Layar ujian sedang terkunci. Hubungi admin/proktor untuk membuka kunci.',
        locked: true,
      });
    }

    const parsedBody = studentSubmitSchema.safeParse(req.body ?? {});
    const forceCheat = Boolean(
      parsedBody.success ? parsedBody.data.forceCheat : req.body?.forceCheat
    );
    const isAutoTimeout = Boolean(
      parsedBody.success ? parsedBody.data.isAutoTimeout : false
    );
    const nativeAnswers = parsedBody.success ? parsedBody.data.nativeAnswers : undefined;
    const emailAddress = parsedBody.success ? parsedBody.data.emailAddress : undefined;

    try {
      const [exam] = await db
        .select()
        .from(exams)
        .where(eq(exams.id, session.examId))
        .limit(1);

      if (exam && exam.displayMode !== 'iframe' && !forceCheat && nativeAnswers) {
        const parsedForm = await fetchAndParseGoogleForm(exam.examUrl);
        if (parsedForm.ok) {
          const googleSubmit = await submitNativeGoogleFormResponse(
            parsedForm.data,
            nativeAnswers,
            emailAddress
          );
          if (!googleSubmit.ok && !isAutoTimeout) {
            return res.status(400).json({ error: googleSubmit.error });
          }
        }
      }

      const instConfig = await getInstitutionPublic();
      const maxViolations = instConfig?.maxViolations ?? 3;
      const result = await finalizeExamSession(
        session,
        forceCheat || session.violationsCount >= maxViolations
      );
      return res.json({ result });
    } catch (error) {
      console.error('Submit exam error:', error);
      return res.status(500).json({ error: 'Gagal menyelesaikan ujian.' });
    }
  }
);

// ==========================================
// ADMIN AUTH ROUTES
// ==========================================
app.get('/api/admin/auth/status', async (_req, res) => {
  try {
    await ensureInitialSeed();
    const envPin = process.env.ADMIN_PIN?.trim() || '';
    const [settings] = await db.select().from(institutionSettings).limit(1);
    const hasDbPin = Boolean(settings?.adminPinHash);
    return res.json({
      needsPinSetup: !envPin && !hasDbPin,
      hasEnvPin: Boolean(envPin),
    });
  } catch (error) {
    console.error('Admin auth status error:', error);
    return res.status(500).json({ error: 'Gagal memeriksa status admin.' });
  }
});

app.post('/api/admin/auth/claim-pin', async (req, res) => {
  const parsed = adminPinSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'PIN tidak valid.' });
  }

  try {
    await ensureInitialSeed();
    const envPin = process.env.ADMIN_PIN?.trim() || '';
    if (envPin) {
      return res
        .status(403)
        .json({ error: 'PIN Admin dikelola oleh environment server.' });
    }

    const [settings] = await db.select().from(institutionSettings).limit(1);
    if (!settings) {
      return res.status(500).json({ error: 'Pengaturan institusi belum siap.' });
    }

    if (settings.adminPinHash) {
      return res
        .status(409)
        .json({ error: 'PIN Admin sudah pernah dibuat. Silakan login dengan PIN.' });
    }

    const pinHash = hashPin(parsed.data.pin);
    await db
      .update(institutionSettings)
      .set({ adminPinHash: pinHash, updatedAt: new Date() })
      .where(eq(institutionSettings.id, settings.id));

    const token = createAdminSessionToken();
    return res.json({ token, email: 'admin boga' });
  } catch (error) {
    console.error('Claim PIN error:', error);
    return res.status(500).json({ error: 'Gagal menyimpan PIN Admin.' });
  }
});

app.post('/api/admin/auth/pin-login', async (req, res) => {
  const parsed = adminPinSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'PIN tidak valid.' });
  }

  try {
    await ensureInitialSeed();
    const envPin = process.env.ADMIN_PIN?.trim() || '';

    if (envPin) {
      if (!verifyPlainPinConstantTime(parsed.data.pin, envPin)) {
        return res.status(401).json({ error: 'PIN Admin tidak sesuai.' });
      }
      const token = createAdminSessionToken();
      return res.json({ token, email: 'admin boga' });
    }

    const [settings] = await db.select().from(institutionSettings).limit(1);
    if (!settings?.adminPinHash) {
      return res.status(400).json({
        error: 'PIN Admin belum dibuat. Silakan buat PIN pertama terlebih dahulu.',
      });
    }

    if (!verifyPinHash(parsed.data.pin, settings.adminPinHash)) {
      return res.status(401).json({ error: 'PIN Admin tidak sesuai.' });
    }

    const token = createAdminSessionToken();
    return res.json({ token, email: 'admin boga' });
  } catch (error) {
    console.error('PIN login error:', error);
    return res.status(500).json({ error: 'Gagal memverifikasi PIN Admin.' });
  }
});

app.post(
  '/api/admin/auth/firebase-verify',
  requireAdminAuth,
  (req: AdminAuthRequest, res) => {
    return res.json({
      authenticated: true,
      email: req.adminUser?.email || 'admin@madrasah.id',
    });
  }
);

// ==========================================
// PROTECTED ADMIN / PROCTOR ROUTES
// ==========================================
app.get('/api/admin/overview', requireAdminAuth, async (_req, res) => {
  try {
    await ensureInitialSeed();
    const institution = await getInstitutionPublic();
    const allExams = await db.select().from(exams).orderBy(asc(exams.id));
    const allParticipants = await db
      .select()
      .from(participants)
      .orderBy(asc(participants.examNumber));

    const allSessions = await db
      .select()
      .from(examSessions)
      .orderBy(desc(examSessions.startTime));

    const allResults = await db
      .select()
      .from(examResults)
      .orderBy(desc(examResults.completedAt));

    const participantMap = new Map(allParticipants.map((p) => [p.id, p]));
    const examMap = new Map(allExams.map((e) => [e.id, e]));

    const enrichedResults = allResults.map((r) => {
      const p = participantMap.get(r.participantId);
      const e = examMap.get(r.examId);
      return {
        ...r,
        examNumber: p?.examNumber ?? '-',
        fullName: p?.fullName ?? '-',
        nisn: p?.nisn ?? '-',
        className: p?.className ?? '-',
        examTitle: e?.title ?? '-',
        subjectName: e?.subjectName ?? '-',
      };
    });

    const enrichedSessions = allSessions.map((s) => {
      const p = participantMap.get(s.participantId);
      const e = examMap.get(s.examId);
      return {
        id: s.id,
        examId: s.examId,
        participantId: s.participantId,
        startTime: s.startTime,
        endTime: s.endTime,
        remainingSeconds: s.remainingSeconds,
        isCompleted: s.isCompleted,
        isLocked: Boolean(s.isLocked),
        violationsCount: s.violationsCount,
        statusNote: s.statusNote,
        ipAddress: s.ipAddress,
        examNumber: p?.examNumber ?? '-',
        fullName: p?.fullName ?? '-',
        className: p?.className ?? '-',
        subjectName: e?.subjectName ?? '-',
      };
    });

    const totalParticipants = allParticipants.length;
    const totalCompleted = allResults.length;
    const activeSessionsCount = allSessions.filter((s) => !s.isCompleted).length;
    const flaggedCount = allSessions.filter(
      (s) =>
        s.isLocked ||
        s.statusNote === 'Dicurigai Curang' ||
        s.violationsCount > 0
    ).length;
    const averageScore =
      totalCompleted > 0
        ? Math.round(
            allResults.reduce((acc, r) => acc + r.finalScore, 0) /
              totalCompleted
          )
        : 0;

    return res.json({
      institution,
      metrics: {
        totalParticipants,
        totalExams: allExams.length,
        totalCompleted,
        notStartedCount: Math.max(
          0,
          totalParticipants - new Set(allResults.map((r) => r.participantId)).size
        ),
        activeSessionsCount,
        flaggedCount,
        averageScore,
      },
      exams: allExams.map((e) => ({
        ...e,
        questionCount: 0,
      })),
      participants: allParticipants,
      results: enrichedResults,
      sessions: enrichedSessions,
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    return res.status(500).json({ error: 'Gagal memuat data dashboard admin.' });
  }
});

app.put('/api/admin/settings', requireAdminAuth, async (req, res) => {
  const parsed = settingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Data profil tidak valid.' });
  }
  if (!isSafeImageUrl(parsed.data.logoUrl)) {
    return res.status(400).json({ error: 'URL logo tidak valid.' });
  }

  try {
    const [existing] = await db.select().from(institutionSettings).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Pengaturan belum diinisialisasi.' });
    }
    const [updated] = await db
      .update(institutionSettings)
      .set({
        schoolName: parsed.data.schoolName,
        logoUrl: parsed.data.logoUrl,
        academicYear: parsed.data.academicYear,
        examEventName: parsed.data.examEventName,
        passingScore: parsed.data.passingScore,
        maxViolations: parsed.data.maxViolations,
        updatedAt: new Date(),
      })
      .where(eq(institutionSettings.id, existing.id))
      .returning();

    cachedInstitution = null;
    institutionCacheTime = 0;

    return res.json({
      institution: {
        id: updated.id,
        schoolName: updated.schoolName,
        logoUrl: updated.logoUrl,
        academicYear: updated.academicYear,
        examEventName: updated.examEventName,
        passingScore: updated.passingScore,
        maxViolations: updated.maxViolations ?? 3,
      },
    });
  } catch (error) {
    console.error('Update settings error:', error);
    return res.status(500).json({ error: 'Gagal menyimpan pengaturan institusi.' });
  }
});

app.post('/api/admin/settings/change-pin', requireAdminAuth, async (req, res) => {
  const parsed = changePinSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'PIN baru tidak valid.' });
  }

  try {
    const [existing] = await db.select().from(institutionSettings).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Pengaturan institusi tidak ditemukan.' });
    }
    const pinHash = hashPin(parsed.data.newPin);
    await db
      .update(institutionSettings)
      .set({ adminPinHash: pinHash, updatedAt: new Date() })
      .where(eq(institutionSettings.id, existing.id));

    return res.json({
      updated: true,
      overriddenByEnv: Boolean(process.env.ADMIN_PIN?.trim()),
    });
  } catch (error) {
    console.error('Change PIN error:', error);
    return res.status(500).json({ error: 'Gagal memperbarui PIN Admin.' });
  }
});

app.post('/api/admin/media', requireAdminAuth, async (req, res) => {
  const parsed = mediaUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Format gambar harus PNG, JPEG, WebP, atau GIF.',
    });
  }

  const rawBase64 = parsed.data.dataBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    return res
      .status(400)
      .json({ error: 'Ukuran gambar maksimal adalah 2 MB.' });
  }

  try {
    const [inserted] = await db
      .insert(mediaAssets)
      .values({
        filename: parsed.data.filename,
        mimeType: parsed.data.mimeType,
        dataBase64: rawBase64,
      })
      .returning();

    return res.json({ url: `/api/media/${inserted.id}` });
  } catch (error) {
    console.error('Media upload error:', error);
    return res.status(500).json({ error: 'Gagal mengunggah gambar.' });
  }
});

// Participants CRUD & Bulk Import
app.post('/api/admin/participants', requireAdminAuth, async (req, res) => {
  const parsed = participantSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Data peserta tidak valid.' });
  }

  try {
    const [inserted] = await db
      .insert(participants)
      .values(parsed.data)
      .returning();
    return res.json({ participant: inserted });
  } catch (error) {
    console.error('Create participant error:', error);
    return res
      .status(400)
      .json({ error: 'Nomor peserta sudah terdaftar atau data tidak valid.' });
  }
});

app.put('/api/admin/participants/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  const parsed = participantSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Data pembaruan peserta tidak valid.' });
  }

  try {
    const [updated] = await db
      .update(participants)
      .set(parsed.data)
      .where(eq(participants.id, id))
      .returning();
    if (!updated) {
      return res.status(404).json({ error: 'Peserta tidak ditemukan.' });
    }
    return res.json({ participant: updated });
  } catch (error) {
    console.error('Update participant error:', error);
    return res.status(500).json({ error: 'Gagal memperbarui data peserta.' });
  }
});

app.delete('/api/admin/participants/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID peserta tidak valid.' });
  }
  try {
    await db.delete(participants).where(eq(participants.id, id));
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete participant error:', error);
    return res.status(500).json({ error: 'Gagal menghapus peserta.' });
  }
});

app.post('/api/admin/participants/import', requireAdminAuth, async (req, res) => {
  const parsed = participantImportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Format data impor Excel/CSV tidak valid.' });
  }

  try {
    let importedCount = 0;
    for (const item of parsed.data.items) {
      await db
        .insert(participants)
        .values(item)
        .onConflictDoUpdate({
          target: participants.examNumber,
          set: {
            fullName: item.fullName,
            nisn: item.nisn,
            className: item.className,
            isActive: item.isActive,
          },
        });
      importedCount += 1;
    }
    return res.json({ importedCount });
  } catch (error) {
    console.error('Import participants error:', error);
    return res.status(500).json({ error: 'Gagal mengimpor data peserta.' });
  }
});

// Exams CRUD (Google Form Link & Schedule)
app.post('/api/admin/exams', requireAdminAuth, async (req, res) => {
  const parsed = examSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Data ujian tidak valid.' });
  }

  const d = parsed.data;
  const resolvedName = (d.examName || d.title || d.subjectName || '').trim();
  if (!resolvedName) {
    return res.status(400).json({ error: 'Nama Ujian wajib diisi.' });
  }

  const urlCheck = await normalizeAndValidateGoogleFormUrl(d.examUrl);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: urlCheck.error });
  }

  if (d.displayMode === 'native') {
    const formCheck = await fetchAndParseGoogleForm(urlCheck.url, true);
    if (!formCheck.ok) {
      return res.status(400).json({ error: formCheck.message });
    }
  }

  const openDate = d.openAt ? new Date(d.openAt) : null;
  const closeDate = d.closeAt ? new Date(d.closeAt) : null;
  if (openDate && Number.isNaN(openDate.getTime())) {
    return res.status(400).json({ error: 'Format waktu Buka Ujian tidak valid.' });
  }
  if (closeDate && Number.isNaN(closeDate.getTime())) {
    return res.status(400).json({ error: 'Format waktu Tutup Ujian tidak valid.' });
  }
  if (openDate && closeDate && closeDate.getTime() <= openDate.getTime()) {
    return res
      .status(400)
      .json({ error: 'Waktu Tutup Ujian harus lebih lambat dari Buka Ujian.' });
  }

  const examDate =
    d.examDate && d.examDate.trim()
      ? d.examDate.trim()
      : openDate
      ? formatDatePart(openDate)
      : formatDatePart(new Date());
  const examTime =
    d.examTime && d.examTime.trim()
      ? d.examTime.trim()
      : openDate && closeDate
      ? `${formatTimePart(openDate)} - ${formatTimePart(closeDate)}`
      : openDate
      ? `${formatTimePart(openDate)}`
      : 'Fleksibel';

  try {
    cachedActiveExams = null;
    examsCacheTime = 0;
    const [inserted] = await db
      .insert(exams)
      .values({
        title: d.title?.trim() || resolvedName,
        subjectName: d.subjectName?.trim() || resolvedName,
        examUrl: urlCheck.url,
        displayMode: d.displayMode,
        openAt: openDate,
        closeAt: closeDate,
        durationMinutes: d.durationMinutes,
        examDate,
        examTime,
        passingScore: d.passingScore,
        isActive: d.isActive,
        randomizeQuestions: false,
      })
      .returning();
    return res.json({ exam: inserted });
  } catch (error) {
    console.error('Create exam error:', error);
    return res.status(500).json({ error: 'Gagal membuat ujian baru.' });
  }
});

app.put('/api/admin/exams/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID ujian tidak valid.' });
  }
  const parsed = examSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Data pembaruan ujian tidak valid.',
    });
  }

  const d = parsed.data;
  const resolvedName = (d.examName || d.title || d.subjectName || '').trim();
  if (!resolvedName) {
    return res.status(400).json({ error: 'Nama Ujian wajib diisi.' });
  }

  const urlCheck = await normalizeAndValidateGoogleFormUrl(d.examUrl);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: urlCheck.error });
  }

  if (d.displayMode === 'native') {
    const formCheck = await fetchAndParseGoogleForm(urlCheck.url, true);
    if (!formCheck.ok) {
      return res.status(400).json({ error: formCheck.message });
    }
  }

  const openDate = d.openAt ? new Date(d.openAt) : null;
  const closeDate = d.closeAt ? new Date(d.closeAt) : null;
  if (openDate && Number.isNaN(openDate.getTime())) {
    return res.status(400).json({ error: 'Format waktu Buka Ujian tidak valid.' });
  }
  if (closeDate && Number.isNaN(closeDate.getTime())) {
    return res.status(400).json({ error: 'Format waktu Tutup Ujian tidak valid.' });
  }
  if (openDate && closeDate && closeDate.getTime() <= openDate.getTime()) {
    return res
      .status(400)
      .json({ error: 'Waktu Tutup Ujian harus lebih lambat dari Buka Ujian.' });
  }

  const examDate =
    d.examDate && d.examDate.trim()
      ? d.examDate.trim()
      : openDate
      ? formatDatePart(openDate)
      : formatDatePart(new Date());
  const examTime =
    d.examTime && d.examTime.trim()
      ? d.examTime.trim()
      : openDate && closeDate
      ? `${formatTimePart(openDate)} - ${formatTimePart(closeDate)}`
      : openDate
      ? `${formatTimePart(openDate)}`
      : 'Fleksibel';

  try {
    cachedActiveExams = null;
    examsCacheTime = 0;
    const [updated] = await db
      .update(exams)
      .set({
        title: d.title?.trim() || resolvedName,
        subjectName: d.subjectName?.trim() || resolvedName,
        examUrl: urlCheck.url,
        displayMode: d.displayMode,
        openAt: openDate,
        closeAt: closeDate,
        durationMinutes: d.durationMinutes,
        examDate,
        examTime,
        passingScore: d.passingScore,
        isActive: d.isActive,
        randomizeQuestions: false,
      })
      .where(eq(exams.id, id))
      .returning();
    if (!updated) {
      return res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    }
    return res.json({ exam: updated });
  } catch (error) {
    console.error('Update exam error:', error);
    return res.status(500).json({ error: 'Gagal memperbarui ujian.' });
  }
});

app.delete('/api/admin/exams/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID ujian tidak valid.' });
  }
  try {
    cachedActiveExams = null;
    examsCacheTime = 0;
    await db.delete(exams).where(eq(exams.id, id));
    return res.json({ deleted: true });
  } catch (error) {
    console.error('Delete exam error:', error);
    return res.status(500).json({ error: 'Gagal menghapus ujian.' });
  }
});

// Reset Participant Session & Result (Proctor Emergency Reset)
app.post('/api/admin/reset-participant', requireAdminAuth, async (req, res) => {
  const parsed = resetParticipantSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Parameter reset tidak valid.' });
  }
  const { participantId, examId } = parsed.data;

  try {
    await db
      .delete(examResults)
      .where(
        and(
          eq(examResults.participantId, participantId),
          eq(examResults.examId, examId)
        )
      );
    await db
      .delete(examSessions)
      .where(
        and(
          eq(examSessions.participantId, participantId),
          eq(examSessions.examId, examId)
        )
      );

    return res.json({ reset: true });
  } catch (error) {
    console.error('Reset participant error:', error);
    return res.status(500).json({ error: 'Gagal me-reset status ujian peserta.' });
  }
});

// Bulk Reset Selected Participant Sessions & Results
app.post('/api/admin/reset-participants-bulk', requireAdminAuth, async (req, res) => {
  const parsed = resetParticipantsBulkSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Parameter reset massal tidak valid.',
    });
  }

  const uniqueMap = new Map<string, { participantId: number; examId: number }>();
  for (const item of parsed.data.items) {
    uniqueMap.set(`${item.participantId}:${item.examId}`, item);
  }
  const uniquePairs = Array.from(uniqueMap.values());

  try {
    await db.transaction(async (tx) => {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniquePairs.length; i += CHUNK_SIZE) {
        const chunk = uniquePairs.slice(i, i + CHUNK_SIZE);
        const tupleList = sql.join(
          chunk.map((p) => sql`(${p.participantId}, ${p.examId})`),
          sql`, `
        );
        await tx.execute(
          sql`DELETE FROM exam_results WHERE (participant_id, exam_id) IN (${tupleList})`
        );
        await tx.execute(
          sql`DELETE FROM exam_sessions WHERE (participant_id, exam_id) IN (${tupleList})`
        );
      }
    });

    return res.json({ reset: true, resetCount: uniquePairs.length });
  } catch (error) {
    console.error('Bulk reset participants error:', error);
    return res.status(500).json({ error: 'Gagal mereset status ujian peserta terpilih.' });
  }
});

// Unlock Locked Student Session (Admin / Proctor Only)
app.post('/api/admin/unlock-session', requireAdminAuth, async (req, res) => {
  const parsed = unlockSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'ID sesi tidak valid.' });
  }

  try {
    const [updated] = await db
      .update(examSessions)
      .set({
        isLocked: false,
        violationsCount: 0,
        statusNote: 'Dibuka Proktor',
      })
      .where(
        and(
          eq(examSessions.id, parsed.data.sessionId),
          eq(examSessions.isCompleted, false)
        )
      )
      .returning();

    if (!updated) {
      return res.status(404).json({
        error: 'Sesi ujian aktif tidak ditemukan atau sudah selesai.',
      });
    }

    return res.json({ unlocked: true, session: updated });
  } catch (error) {
    console.error('Unlock session error:', error);
    return res.status(500).json({ error: 'Gagal membuka kunci layar peserta.' });
  }
});

// ==========================================
// ADMIN SUPABASE INTEGRATION SETTINGS & SYNC
// ==========================================
async function resolveSupabaseEffectiveCredentials() {
  const [row] = await db.select().from(supabaseIntegrations).limit(1);
  const envUrl = (process.env.SUPABASE_URL || '').trim();
  const envAnon = (process.env.SUPABASE_ANON_KEY || '').trim();
  const envService = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const envBucket = (process.env.SUPABASE_STORAGE_BUCKET || '').trim();

  const dbAnon = decryptSecret(row?.anonKeyEnc);
  const dbService = decryptSecret(row?.serviceKeyEnc);

  const supabaseUrl = envUrl || row?.supabaseUrl || '';
  const anonKey = envAnon || dbAnon;
  const serviceRoleKey = envService || dbService;
  const storageBucket = envBucket || row?.storageBucket || 'cbt-media';
  const envOverrideActive = Boolean(envUrl || envAnon || envService);

  return {
    row,
    supabaseUrl,
    anonKey,
    serviceRoleKey,
    storageBucket,
    isEnabled: Boolean(row?.isEnabled || envOverrideActive),
    envOverrideActive,
  };
}

app.get('/api/admin/supabase/config', requireAdminAuth, async (_req, res) => {
  try {
    const resolved = await resolveSupabaseEffectiveCredentials();
    return res.json({
      supabaseUrl: resolved.supabaseUrl,
      storageBucket: resolved.storageBucket,
      isEnabled: resolved.isEnabled,
      envOverrideActive: resolved.envOverrideActive,
      hasAnonKey: Boolean(resolved.anonKey),
      hasServiceKey: Boolean(resolved.serviceRoleKey),
      anonKeyPreview: maskSecret(resolved.anonKey),
      serviceKeyPreview: maskSecret(resolved.serviceRoleKey),
      lastTestStatus: resolved.row?.lastTestStatus ?? null,
      lastTestedAt: resolved.row?.lastTestedAt
        ? resolved.row.lastTestedAt.toISOString()
        : null,
    });
  } catch (error) {
    console.error('Get Supabase config error:', error);
    return res.status(500).json({ error: 'Gagal memuat konfigurasi Supabase.' });
  }
});

app.put('/api/admin/supabase/config', requireAdminAuth, async (req, res) => {
  const parsed = supabaseConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Format pengaturan Supabase tidak valid.',
    });
  }

  const d = parsed.data;
  const urlCheck = validateSupabaseUrl(d.supabaseUrl);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: urlCheck.error });
  }

  try {
    const [existing] = await db.select().from(supabaseIntegrations).limit(1);

    const nextAnonEnc = d.clearKeys
      ? null
      : d.anonKey && d.anonKey.length > 0
      ? encryptSecret(d.anonKey)
      : existing?.anonKeyEnc ?? null;

    const nextServiceEnc = d.clearKeys
      ? null
      : d.serviceRoleKey && d.serviceRoleKey.length > 0
      ? encryptSecret(d.serviceRoleKey)
      : existing?.serviceKeyEnc ?? null;

    if (existing) {
      await db
        .update(supabaseIntegrations)
        .set({
          supabaseUrl: urlCheck.normalized,
          anonKeyEnc: nextAnonEnc,
          serviceKeyEnc: nextServiceEnc,
          storageBucket: d.storageBucket,
          isEnabled: d.isEnabled,
          updatedAt: new Date(),
        })
        .where(eq(supabaseIntegrations.id, existing.id));
    } else {
      await db.insert(supabaseIntegrations).values({
        supabaseUrl: urlCheck.normalized,
        anonKeyEnc: nextAnonEnc,
        serviceKeyEnc: nextServiceEnc,
        storageBucket: d.storageBucket,
        isEnabled: d.isEnabled,
      });
    }

    const resolved = await resolveSupabaseEffectiveCredentials();
    return res.json({
      saved: true,
      config: {
        supabaseUrl: resolved.supabaseUrl,
        storageBucket: resolved.storageBucket,
        isEnabled: resolved.isEnabled,
        envOverrideActive: resolved.envOverrideActive,
        hasAnonKey: Boolean(resolved.anonKey),
        hasServiceKey: Boolean(resolved.serviceRoleKey),
        anonKeyPreview: maskSecret(resolved.anonKey),
        serviceKeyPreview: maskSecret(resolved.serviceRoleKey),
        lastTestStatus: resolved.row?.lastTestStatus ?? null,
        lastTestedAt: resolved.row?.lastTestedAt
          ? resolved.row.lastTestedAt.toISOString()
          : null,
      },
    });
  } catch (error) {
    console.error('Save Supabase config error:', error);
    return res.status(500).json({ error: 'Gagal menyimpan konfigurasi Supabase.' });
  }
});

app.post('/api/admin/supabase/test', requireAdminAuth, async (_req, res) => {
  try {
    const resolved = await resolveSupabaseEffectiveCredentials();
    const effectiveKey = resolved.serviceRoleKey || resolved.anonKey;
    const result = await testSupabaseRestConnection(
      resolved.supabaseUrl,
      effectiveKey
    );

    if (resolved.row) {
      await db
        .update(supabaseIntegrations)
        .set({
          isEnabled: result.ok ? true : resolved.row.isEnabled,
          lastTestStatus: result.ok ? 'Terhubung' : 'Gagal',
          lastTestedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(supabaseIntegrations.id, resolved.row.id));
    }

    return res.json(result);
  } catch (error) {
    console.error('Test Supabase connection error:', error);
    return res.status(500).json({
      ok: false,
      latencyMs: 0,
      message: 'Terjadi kesalahan server saat menguji koneksi Supabase.',
      tables: [],
    });
  }
});

app.post('/api/admin/supabase/sync', requireAdminAuth, async (_req, res) => {
  try {
    const resolved = await resolveSupabaseEffectiveCredentials();
    if (!resolved.supabaseUrl) {
      return res.status(400).json({ error: 'Supabase Project URL belum dikonfigurasi.' });
    }
    if (!resolved.serviceRoleKey) {
      return res.status(400).json({
        error:
          'Service Role Key wajib diisi untuk menyinkronkan data dari server ke Supabase (melewati RLS).',
      });
    }

    const [instRows, partRows, examRows, resultRows] =
      await Promise.all([
        db.select().from(institutionSettings),
        db.select().from(participants),
        db.select().from(exams),
        db.select().from(examResults),
      ]);

    const steps: Array<{
      table: string;
      onConflict: string;
      rows: Array<Record<string, unknown>>;
    }> = [
      {
        table: 'institution_settings',
        onConflict: 'id',
        rows: instRows.map((r) => ({
          id: r.id,
          school_name: r.schoolName,
          logo_url: r.logoUrl,
          academic_year: r.academicYear,
          exam_event_name: r.examEventName,
          passing_score: r.passingScore,
        })),
      },
      {
        table: 'participants',
        onConflict: 'id',
        rows: partRows.map((p) => ({
          id: p.id,
          exam_number: p.examNumber,
          full_name: p.fullName,
          nisn: p.nisn,
          class_name: p.className,
          is_active: p.isActive,
        })),
      },
      {
        table: 'exams',
        onConflict: 'id',
        rows: examRows.map((ex) => ({
          id: ex.id,
          title: ex.title,
          subject_name: ex.subjectName,
          exam_url: ex.examUrl,
          duration_minutes: ex.durationMinutes,
          exam_date: ex.examDate,
          passing_score: ex.passingScore,
          is_active: ex.isActive,
          randomize_questions: ex.randomizeQuestions,
        })),
      },
      {
        table: 'exam_results',
        onConflict: 'id',
        rows: resultRows.map((resRow) => ({
          id: resRow.id,
          exam_id: resRow.examId,
          participant_id: resRow.participantId,
          total_correct: resRow.totalCorrect,
          total_wrong: resRow.totalWrong,
          total_empty: resRow.totalEmpty,
          final_score: resRow.finalScore,
          passing_status: resRow.passingStatus,
          integrity_status: resRow.integrityStatus,
          completed_at: resRow.completedAt.toISOString(),
        })),
      },
    ];

    let totalSynced = 0;
    for (const step of steps) {
      const outcome = await upsertSupabaseRows(
        resolved.supabaseUrl,
        resolved.serviceRoleKey,
        step.table,
        step.onConflict,
        step.rows
      );
      if (!outcome.ok) {
        return res.status(400).json({ error: outcome.error });
      }
      totalSynced += step.rows.length;
    }

    return res.json({
      synced: true,
      totalSynced,
      counts: {
        institution: instRows.length,
        participants: partRows.length,
        exams: examRows.length,
        questions: 0,
        results: resultRows.length,
      },
    });
  } catch (error) {
    console.error('Sync to Supabase error:', error);
    return res.status(500).json({ error: 'Gagal menyinkronkan data ke Supabase.' });
  }
});

// ==========================================
// VITE / STATIC FRONTEND SERVING
// ==========================================
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output tidak ditemukan.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BOGACBT server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import crypto from 'crypto';

const CIPHER_ALGO = 'aes-256-gcm';

function getEncryptionKey(): Buffer {
  const seed =
    process.env.SESSION_SECRET ||
    process.env.SQL_PASSWORD ||
    `${process.env.SQL_HOST || 'local'}:${process.env.SQL_DB_NAME || 'db'}:${process.cwd()}`;
  return crypto.createHash('sha256').update(seed).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(CIPHER_ALGO, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      CIPHER_ALGO,
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export function validateSupabaseUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Format Supabase Project URL tidak valid.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: '',
      error: 'Supabase Project URL wajib menggunakan protokol HTTPS.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.startsWith('127.') ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return {
      valid: false,
      normalized: '',
      error: 'Alamat host lokal atau jaringan privat tidak diizinkan.',
    };
  }

  if (!host.endsWith('.supabase.co') && !host.endsWith('.supabase.in')) {
    return {
      valid: false,
      normalized: '',
      error: 'Gunakan domain resmi proyek Supabase (*.supabase.co atau *.supabase.in).',
    };
  }

  return { valid: true, normalized: `${parsed.protocol}//${parsed.host}` };
}

export const CBT_SUPABASE_TABLES = [
  'institution_settings',
  'exams',
  'questions',
  'participants',
  'exam_results',
] as const;

export async function testSupabaseRestConnection(
  supabaseUrl: string,
  apiKey: string
) {
  const started = Date.now();
  const urlCheck = validateSupabaseUrl(supabaseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: urlCheck.error || 'Supabase Project URL belum diisi.',
      tables: [],
    };
  }
  if (!apiKey.trim()) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: 'API Key Supabase (Anon atau Service Role Key) belum diisi.',
      tables: [],
    };
  }

  const baseUrl = urlCheck.normalized;
  try {
    const rootResp = await fetch(`${baseUrl}/rest/v1/`, {
      method: 'GET',
      redirect: 'error',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!rootResp.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `Koneksi ditolak oleh Supabase (HTTP ${rootResp.status}). Periksa kembali URL & API Key Anda.`,
        tables: [],
      };
    }

    const tables = await Promise.all(
      CBT_SUPABASE_TABLES.map(async (table) => {
        try {
          const resp = await fetch(`${baseUrl}/rest/v1/${table}?select=id&limit=1`, {
            method: 'GET',
            redirect: 'error',
            headers: {
              apikey: apiKey,
              Authorization: `Bearer ${apiKey}`,
            },
            signal: AbortSignal.timeout(6000),
          });
          return {
            table,
            exists: resp.ok,
            status: resp.status,
          };
        } catch {
          return {
            table,
            exists: false,
            status: 0,
          };
        }
      })
    );

    const missingCount = tables.filter((t) => !t.exists).length;
    return {
      ok: true,
      latencyMs: Date.now() - started,
      message:
        missingCount === 0
          ? 'Terhubung ke Supabase REST API! Seluruh 5 tabel utama CBT siap digunakan.'
          : `Terhubung ke Supabase REST API, namun ${missingCount} tabel belum ditemukan. Jalankan Skema SQL di SQL Editor Supabase.`,
      tables,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message:
        err instanceof Error
          ? `Gagal menghubungi Supabase: ${err.message}`
          : 'Gagal menghubungi endpoint Supabase.',
      tables: [],
    };
  }
}

export async function upsertSupabaseRows(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  onConflict: string,
  rows: Array<Record<string, unknown>>
): Promise<{ ok: boolean; error?: string }> {
  if (rows.length === 0) return { ok: true };

  const urlCheck = validateSupabaseUrl(supabaseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.error || 'URL Supabase tidak valid.' };
  }

  try {
    const resp = await fetch(
      `${urlCheck.normalized}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!resp.ok) {
      const bodyText = await resp.text().catch(() => '');
      return {
        ok: false,
        error: `Tabel ${table} gagal disinkronkan (HTTP ${resp.status}): ${bodyText.slice(0, 160)}`,
      };
    }

    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Gagal mengirim ke ${table}: ${err.message}`
          : `Gagal sinkronisasi tabel ${table}.`,
    };
  }
}

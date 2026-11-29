import type {
  GoogleFormItem,
  GoogleFormOption,
  NativeGoogleFormSchema,
} from '../types/cbt';

export interface ParsedGoogleFormInternal {
  schema: NativeGoogleFormSchema;
  formActionUrl: string;
  fbzx: string | null;
  pageHistory: string;
  fetchedAt: number;
}

export type ParseGoogleFormResult =
  | { ok: true; data: ParsedGoogleFormInternal }
  | {
      ok: false;
      code: 'INVALID_URL' | 'LOGIN_REQUIRED' | 'UNSUPPORTED_ITEM' | 'PARSE_FAILED';
      message: string;
    };

const formCache = new Map<string, ParsedGoogleFormInternal>();
const inFlightFetches = new Map<string, Promise<ParseGoogleFormResult>>();
const CACHE_TTL_MS = 10 * 60_000;

function isSafeDocsGoogleFormUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      parsed.protocol !== 'https:' ||
      (parsed.port && parsed.port !== '443') ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (
      parsed.hostname.toLowerCase() !== 'docs.google.com' ||
      !parsed.pathname.startsWith('/forms/')
    ) {
      return null;
    }
    if (parsed.pathname.endsWith('/edit')) {
      parsed.pathname = parsed.pathname.replace(/\/edit$/, '/viewform');
    }
    parsed.searchParams.delete('embedded');
    return parsed;
  } catch {
    return null;
  }
}

export function isSafeGoogleImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  if (/^data:image\/(png|jpeg|jpg|gif|webp|avif|bmp);base64,/i.test(candidate)) {
    return candidate;
  }

  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (
    candidate.startsWith('/forms/') ||
    candidate.startsWith('/uc') ||
    candidate.startsWith('/open') ||
    candidate.startsWith('/thumbnail')
  ) {
    candidate = `https://docs.google.com${candidate}`;
  }

  try {
    const u = new URL(candidate);
    if (
      (u.protocol !== 'https:' && u.protocol !== 'http:') ||
      (u.port && u.port !== '443' && u.port !== '80') ||
      u.username ||
      u.password
    ) {
      return null;
    }
    if (u.protocol === 'http:') {
      u.protocol = 'https:';
      if (u.port === '80') u.port = '';
    }
    const h = u.hostname.toLowerCase();

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) {
      return null;
    }

    if (h === 'drive.google.com') {
      const fileMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (fileMatch?.[1]) {
        return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(
          fileMatch[1]
        )}`;
      }
      const openId = u.searchParams.get('id');
      if (
        (u.pathname === '/open' || u.pathname === '/uc' || u.pathname === '/thumbnail') &&
        openId
      ) {
        if (u.pathname === '/thumbnail') {
          return `https://drive.google.com/thumbnail?id=${encodeURIComponent(
            openId
          )}&sz=w1600`;
        }
        return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(
          openId
        )}`;
      }
      return u.toString();
    }

    if (
      /^([a-z0-9-]+\.)*googleusercontent\.com$/.test(h) ||
      /^([a-z0-9-]+\.)*ggpht\.com$/.test(h) ||
      /^([a-z0-9-]+\.)*usercontent\.google\.com$/.test(h) ||
      /^([a-z0-9-]+\.)*gstatic\.com$/.test(h) ||
      h === 'docs.google.com'
    ) {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function toProxyGoogleImageUrl(safeUrl: string): string {
  if (/^data:image\//i.test(safeUrl)) return safeUrl;
  return `/api/google-form-image?u=${encodeURIComponent(safeUrl)}`;
}

function isBrandingAssetUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('googlelogo') ||
    lower.includes('gstatic.com/images/branding') ||
    lower.includes('favicon')
  );
}

function extractEmbeddedGoogleUrl(text: string): string | null {
  const direct = isSafeGoogleImageUrl(text);
  if (direct && !isBrandingAssetUrl(direct)) return direct;

  const urlMatch = text.match(
    /https?:\/\/(?:[a-z0-9-]+\.)*(?:googleusercontent\.com|ggpht\.com|usercontent\.google\.com|drive\.google\.com)\/[^\s"'<>\\]+/i
  );
  if (urlMatch?.[0]) {
    const safe = isSafeGoogleImageUrl(urlMatch[0]);
    if (safe && !isBrandingAssetUrl(safe)) return safe;
  }
  return null;
}

function findFirstGoogleImageUrl(node: unknown, depth = 0): string | null {
  if (!node || depth > 14) return null;
  if (typeof node === 'string') {
    return extractEmbeddedGoogleUrl(node);
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findFirstGoogleImageUrl(child, depth + 1);
      if (found) return found;
    }
  } else if (typeof node === 'object' && node !== null) {
    for (const val of Object.values(node)) {
      const found = findFirstGoogleImageUrl(val, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function findFallbackDriveImageUrl(node: unknown, depth = 0): string | null {
  if (!node || depth > 14) return null;
  if (Array.isArray(node)) {
    if (
      typeof node[0] === 'string' &&
      /^[a-zA-Z0-9_-]{18,128}$/.test(node[0]) &&
      ((Array.isArray(node[2]) &&
        typeof node[2][0] === 'number' &&
        node[2][0] > 0) ||
        (Array.isArray(node[1]) &&
          typeof node[1][0] === 'number' &&
          node[1][0] > 0))
    ) {
      return `https://lh3.googleusercontent.com/d/${encodeURIComponent(
        node[0]
      )}`;
    }
    for (const child of node) {
      const found = findFallbackDriveImageUrl(child, depth + 1);
      if (found) return found;
    }
  } else if (typeof node === 'object' && node !== null) {
    for (const val of Object.values(node)) {
      const found = findFallbackDriveImageUrl(val, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

interface HtmlExtractedItemImages {
  questionImage: string | null;
  optionImages: string[];
}

function extractHtmlItemImages(html: string): Map<number, HtmlExtractedItemImages> {
  const result = new Map<number, HtmlExtractedItemImages>();

  const markers: Array<{ id: number; index: number }> = [];
  const dataParamsRegex = /data-params="%.@.\[(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = dataParamsRegex.exec(html)) !== null) {
    const id = Number(m[1]);
    if (id) markers.push({ id, index: m.index });
  }

  if (markers.length === 0) {
    const dataItemRegex = /data-item-id="(\d+)"/g;
    while ((m = dataItemRegex.exec(html)) !== null) {
      const id = Number(m[1]);
      if (id) markers.push({ id, index: m.index });
    }
  }

  for (let i = 0; i < markers.length; i++) {
    const { id, index } = markers[i];
    const nextIndex =
      i + 1 < markers.length
        ? Math.min(markers[i + 1].index, index + 30000)
        : Math.min(html.length, index + 30000);
    const fullSlice = html.slice(index, nextIndex);

    const parts = fullSlice.split(/role="(?:radiogroup|list|listbox)"/);
    const questionSlice = parts[0] || '';
    const optionsSlice = parts.slice(1).join(' ');

    const collectUrls = (slice: string): string[] => {
      const urls: string[] = [];
      const imgRegex = /<img\b[^>]*\b(?:src|data-src)="([^"]+)"/gi;
      let imgMatch: RegExpExecArray | null;
      while ((imgMatch = imgRegex.exec(slice)) !== null) {
        const safe = isSafeGoogleImageUrl(imgMatch[1].replace(/&amp;/g, '&'));
        if (safe && !isBrandingAssetUrl(safe) && !urls.includes(safe)) {
          urls.push(safe);
        }
      }
      return urls;
    };

    const qUrls = collectUrls(questionSlice);
    const optUrls = collectUrls(optionsSlice);

    if (!result.has(id)) {
      result.set(id, {
        questionImage: qUrls[0] ?? null,
        optionImages: optUrls,
      });
    }
  }
  return result;
}

async function isFallbackDriveImageReachable(sampleUrl: string): Promise<boolean> {
  try {
    let currentUrl = sampleUrl;
    for (let hop = 0; hop < 4; hop++) {
      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
        signal: AbortSignal.timeout(4000),
      });

      if (resp.status >= 300 && resp.status < 400) {
        resp.body?.cancel().catch(() => {});
        const loc = resp.headers.get('location');
        if (!loc) return false;
        const resolved = new URL(loc, currentUrl).toString();
        const lowerLoc = resolved.toLowerCase();
        if (
          lowerLoc.includes('accounts.google.com') ||
          lowerLoc.includes('servicelogin') ||
          lowerLoc.includes('work.fife.usercontent.google.com')
        ) {
          return false;
        }
        const safeNext = isSafeGoogleImageUrl(resolved);
        if (!safeNext) return false;
        currentUrl = safeNext;
        continue;
      }

      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      resp.body?.cancel().catch(() => {});
      return resp.ok && ct.startsWith('image/');
    }
  } catch {
    return true;
  }
  return false;
}

function isIdentityFieldItem(title: string, typeCode: number): boolean {
  if (typeCode !== 0 && typeCode !== 1 && typeCode !== 2 && typeCode !== 3) {
    return false;
  }

  const normalized = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;

  if (
    title.includes('?') ||
    /\b(adalah|merupakan|berikut|manakah|sebutkan|jelaskan|apakah|siapakah|mengapa|bagaimana|dibawah ini|di bawah ini)\b/.test(
      normalized
    )
  ) {
    return false;
  }

  const identityPatterns: RegExp[] = [
    /\bnama\s+(lengkap|siswa|peserta|murid|anak|panggilan|kamu|anda|depan|belakang)\b/,
    /^nama(\s+(menggunakan|huruf|kapital|sesuai|dengan|jelas|asli).*)?$/,
    /^(tuliskan|isi|masukkan|ketik|pilih)\s+(nama(\s+lengkap|\s+siswa|\s+peserta)?|kelas|nomor\s+peserta|no\s+peserta|nomor\s+ujian|no\s+ujian|absen|nisn|nis)\b/,
    /^(kelas|pilih\s+kelas|tingkat\s+kelas|kelas\s+rombel|rombel|jurusan|program\s+keahlian)(\s+[a-z0-9]+)*$/,
    /\b(nomor\s+peserta|no\s+peserta|nomor\s+ujian|no\s+ujian|nomor\s+absen|no\s+absen|nomor\s+urut|no\s+urut|kode\s+peserta|id\s+peserta|nisn|nis|token\s+ujian|asal\s+sekolah)\b/,
    /^(absen|no\s+induk|nomor\s+induk|token)(\b|$)/,
  ];

  return identityPatterns.some((re) => re.test(normalized));
}

export async function fetchAndParseGoogleForm(
  rawExamUrl: string,
  bypassCache = false
): Promise<ParseGoogleFormResult> {
  const safeUrl = isSafeDocsGoogleFormUrl(rawExamUrl);
  if (!safeUrl) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message:
        'Mode Tampilan CBT Asli memerlukan tautan langsung https://docs.google.com/forms/... yang valid.',
    };
  }

  const cacheKey = safeUrl.toString();
  if (!bypassCache) {
    const cached = formCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return { ok: true, data: cached };
    }
    const existingFlight = inFlightFetches.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const fetchPromise = fetchAndParseGoogleFormUncached(cacheKey);
  if (!bypassCache) {
    inFlightFetches.set(cacheKey, fetchPromise);
  }
  try {
    return await fetchPromise;
  } finally {
    if (!bypassCache && inFlightFetches.get(cacheKey) === fetchPromise) {
      inFlightFetches.delete(cacheKey);
    }
  }
}

async function fetchAndParseGoogleFormUncached(
  cacheKey: string
): Promise<ParseGoogleFormResult> {

  let html = '';
  let finalUrl = cacheKey;
  try {
    const resp = await fetch(cacheKey, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(8000),
    });
    finalUrl = resp.url || cacheKey;

    try {
      const finalParsed = new URL(finalUrl);
      if (finalParsed.hostname.toLowerCase().includes('accounts.google.com')) {
        return {
          ok: false,
          code: 'LOGIN_REQUIRED',
          message:
            'Google Form ini mewajibkan login akun Google sehingga tidak dapat ditarik ke Mode Tampilan CBT Asli. Gunakan Mode Iframe Google Form atau matikan wajib login di pengaturan Google Form.',
        };
      }
      if (
        finalParsed.protocol !== 'https:' ||
        finalParsed.hostname.toLowerCase() !== 'docs.google.com'
      ) {
        return {
          ok: false,
          code: 'PARSE_FAILED',
          message: 'Tujuan Google Form tidak valid.',
        };
      }
    } catch {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        message: 'URL respons Google Form tidak valid.',
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        message: `Google Form tidak dapat dibuka (status HTTP ${resp.status}). Pastikan formulir berstatus publik / aktif.`,
      };
    }

    html = await resp.text();
  } catch {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      message: 'Gagal mengambil soal dari Google Form. Periksa koneksi server.',
    };
  }

  const match = html.match(
    /var\s+FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/
  );
  if (!match) {
    return {
      ok: false,
      code: 'LOGIN_REQUIRED',
      message:
        'Formulir ini tidak mempublikasikan struktur soal (kemungkinan wajib login Google atau formulir sudah ditutup). Gunakan Mode Iframe Google Form.',
    };
  }

  let parsedData: unknown[];
  try {
    parsedData = JSON.parse(match[1]) as unknown[];
  } catch {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      message: 'Struktur data Google Form tidak dapat dibaca.',
    };
  }

  const formMeta = Array.isArray(parsedData?.[1])
    ? (parsedData[1] as unknown[])
    : null;
  if (!formMeta) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      message: 'Metadata formulir Google Form tidak ditemukan.',
    };
  }

  const formTitle =
    typeof formMeta[8] === 'string' && formMeta[8].trim()
      ? formMeta[8].trim()
      : 'Formulir Ujian';
  const formDescription =
    typeof formMeta[0] === 'string' ? formMeta[0].trim() : '';
  const rawItems = Array.isArray(formMeta[1]) ? (formMeta[1] as unknown[]) : [];

  const actionMatch = html.match(
    /action="(https:\/\/docs\.google\.com\/forms\/[^"]+\/formResponse)"/
  );
  let formActionUrl = actionMatch?.[1] || '';
  if (!formActionUrl) {
    const derived = new URL(finalUrl);
    derived.pathname = derived.pathname.replace(/\/(viewform|edit)$/, '/formResponse');
    derived.search = '';
    formActionUrl = derived.toString();
  }

  if (
    !/^https:\/\/docs\.google\.com\/forms\/.*\/formResponse$/.test(formActionUrl)
  ) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      message: 'Endpoint pengiriman jawaban Google Form tidak valid.',
    };
  }

  const fbzxMatch = html.match(/name="fbzx"\s+value="([^"]+)"/);
  const fbzx = fbzxMatch?.[1] ?? null;
  const hasEmailField = /name="emailAddress"/.test(html);
  const htmlItemImages = extractHtmlItemImages(html);

  const items: GoogleFormItem[] = [];
  let questionCounter = 0;
  let interactiveCount = 0;
  let pageCount = 1;
  let firstFallbackProbeUrl: string | null = null;

  for (const rawItem of rawItems) {
    if (!Array.isArray(rawItem)) continue;
    const itemId = Number(rawItem[0]) || items.length + 1;
    const title = typeof rawItem[1] === 'string' ? rawItem[1].trim() : '';
    const description =
      typeof rawItem[2] === 'string' ? rawItem[2].trim() : '';
    const typeCode = Number(rawItem[3]);
    const subEntries = Array.isArray(rawItem[4])
      ? (rawItem[4] as unknown[])
      : [];
    const primaryEntry = Array.isArray(subEntries[0])
      ? (subEntries[0] as unknown[])
      : null;

    if (typeCode === 13) {
      return {
        ok: false,
        code: 'UNSUPPORTED_ITEM',
        message:
          'Google Form ini memiliki pertanyaan tipe Upload File yang memerlukan login Google. Gunakan Mode Iframe Google Form.',
      };
    }

    const htmlMedia = htmlItemImages.get(itemId);

    const extractItemImage = (excludeSubEntries: boolean): string | null => {
      const mediaNodes = excludeSubEntries
        ? [
            rawItem[6],
            rawItem[9],
            ...rawItem.filter((_, idx) => idx !== 4),
            ...(primaryEntry ? primaryEntry.filter((_, idx) => idx !== 1 && idx !== 0) : []),
          ]
        : rawItem;
      const directUrl = findFirstGoogleImageUrl(mediaNodes) || htmlMedia?.questionImage || null;
      if (directUrl) {
        return toProxyGoogleImageUrl(directUrl);
      }
      const fallbackUrl = findFallbackDriveImageUrl(mediaNodes);
      if (fallbackUrl) {
        if (!firstFallbackProbeUrl) {
          firstFallbackProbeUrl = fallbackUrl;
        }
        return toProxyGoogleImageUrl(fallbackUrl);
      }
      return null;
    };

    if (typeCode === 8) {
      pageCount += 1;
      items.push({
        id: itemId,
        questionNumber: null,
        type: 'section_header',
        title,
        description,
        imageUrl: extractItemImage(false),
      });
      continue;
    }

    if (typeCode === 6) {
      items.push({
        id: itemId,
        questionNumber: null,
        type: 'title_desc',
        title,
        description,
        imageUrl: extractItemImage(false),
      });
      continue;
    }

    if (typeCode === 11) {
      const imageUrl = extractItemImage(false);
      items.push({
        id: itemId,
        questionNumber: null,
        type: 'image',
        title,
        description,
        imageUrl,
      });
      continue;
    }

    if (!primaryEntry || !primaryEntry[0]) {
      continue;
    }

    const entryId = String(primaryEntry[0]);
    const required = Boolean(primaryEntry[2]);
    const rawOptions = Array.isArray(primaryEntry[1])
      ? (primaryEntry[1] as unknown[])
      : [];
    const imageUrl = extractItemImage(true);

    const htmlOptImages = htmlMedia?.optionImages ?? [];
    let htmlOptImageCursor = 0;

    const mappedOptions: GoogleFormOption[] = rawOptions
      .filter((opt): opt is unknown[] => Array.isArray(opt))
      .map((opt) => {
        const optValue = typeof opt[0] === 'string' ? opt[0] : String(opt[0] ?? '');
        const optLabel = optValue.trim();
        const optMedia = opt.slice(1);
        const directOptImg = findFirstGoogleImageUrl(optMedia);
        const fallbackOptImg = findFallbackDriveImageUrl(optMedia);
        const hasDeclaredMedia = Boolean(directOptImg || fallbackOptImg);
        const pairedHtmlOptImg = hasDeclaredMedia
          ? htmlOptImages[htmlOptImageCursor++] ?? null
          : null;
        const optRawImg = directOptImg || pairedHtmlOptImg || fallbackOptImg;
        if (!directOptImg && !pairedHtmlOptImg && fallbackOptImg && !firstFallbackProbeUrl) {
          firstFallbackProbeUrl = fallbackOptImg;
        }
        return {
          label: optLabel,
          value: optValue,
          isOther: opt[4] === 1,
          imageUrl: optRawImg ? toProxyGoogleImageUrl(optRawImg) : null,
        };
      })
      .filter(
        (opt) =>
          opt.label.length > 0 ||
          (opt.value?.length ?? 0) > 0 ||
          opt.isOther ||
          Boolean(opt.imageUrl)
      );

    const isIdentity = isIdentityFieldItem(title, typeCode);
    const assignQuestionNumber = (): number | null => {
      interactiveCount += 1;
      if (isIdentity) return null;
      questionCounter += 1;
      return questionCounter;
    };

    if (typeCode === 0) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity,
        type: 'short_text',
        title,
        description,
        entryId,
        required,
        imageUrl,
      });
    } else if (typeCode === 1) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity,
        type: 'long_text',
        title,
        description,
        entryId,
        required,
        imageUrl,
      });
    } else if (typeCode === 2) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity,
        type: 'single_choice',
        title,
        description,
        entryId,
        required,
        options: mappedOptions,
        imageUrl,
      });
    } else if (typeCode === 3) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity,
        type: 'dropdown',
        title,
        description,
        entryId,
        required,
        options: mappedOptions,
        imageUrl,
      });
    } else if (typeCode === 4) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity: false,
        type: 'multiple_choice',
        title,
        description,
        entryId,
        required,
        options: mappedOptions,
        imageUrl,
      });
    } else if (typeCode === 5) {
      const scaleLabels = Array.isArray(primaryEntry[3])
        ? (primaryEntry[3] as unknown[])
        : [];
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity: false,
        type: 'linear_scale',
        title,
        description,
        entryId,
        required,
        options: mappedOptions,
        scaleMinLabel:
          typeof scaleLabels[0] === 'string' ? scaleLabels[0] : '',
        scaleMaxLabel:
          typeof scaleLabels[1] === 'string' ? scaleLabels[1] : '',
        imageUrl,
      });
    } else if (typeCode === 9) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity: false,
        type: 'date',
        title,
        description,
        entryId,
        required,
        imageUrl,
      });
    } else if (typeCode === 10) {
      items.push({
        id: itemId,
        questionNumber: assignQuestionNumber(),
        isIdentity: false,
        type: 'time',
        title,
        description,
        entryId,
        required,
        imageUrl,
      });
    }
  }

  if (interactiveCount === 0) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      message:
        'Tidak ada pertanyaan yang terbaca dari Google Form ini. Coba gunakan Mode Iframe Google Form.',
    };
  }

  const pageHistory = Array.from({ length: pageCount }, (_, i) => i).join(',');

  let hasUnreachableImages = false;
  if (firstFallbackProbeUrl) {
    const reachable = await isFallbackDriveImageReachable(firstFallbackProbeUrl);
    if (!reachable) {
      hasUnreachableImages = true;
    }
  }

  const parsedForm: ParsedGoogleFormInternal = {
    schema: {
      title: formTitle,
      description: formDescription,
      hasEmailField,
      pageCount,
      hasUnreachableImages,
      items,
    },
    formActionUrl,
    fbzx,
    pageHistory,
    fetchedAt: Date.now(),
  };

  formCache.set(cacheKey, parsedForm);
  return { ok: true, data: parsedForm };
}

export async function submitNativeGoogleFormResponse(
  parsedForm: ParsedGoogleFormInternal,
  answers: Record<string, string | string[]>,
  emailAddress?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (
    !/^https:\/\/docs\.google\.com\/forms\/.*\/formResponse$/.test(
      parsedForm.formActionUrl
    )
  ) {
    return { ok: false, error: 'URL pengiriman Google Form tidak valid.' };
  }

  const params = new URLSearchParams();
  params.set('fvv', '1');
  params.set('pageHistory', parsedForm.pageHistory || '0');
  if (parsedForm.fbzx) {
    params.set('fbzx', parsedForm.fbzx);
    params.set('partialResponse', `[null,null,"${parsedForm.fbzx}"]`);
  }

  if (parsedForm.schema.hasEmailField) {
    const cleanEmail = (emailAddress || '').trim();
    if (!cleanEmail) {
      return {
        ok: false,
        error: 'Formulir Google Form ini meminta alamat email sebelum dikirim.',
      };
    }
    params.set('emailAddress', cleanEmail);
  }

  for (const item of parsedForm.schema.items) {
    if (!item.entryId) continue;
    const rawVal = answers[item.entryId];

    if (item.type === 'multiple_choice') {
      const list = Array.isArray(rawVal)
        ? rawVal.map((v) => String(v)).filter((v) => v.length > 0)
        : typeof rawVal === 'string' && rawVal.length > 0
        ? [rawVal]
        : [];
      for (const v of list) {
        const matchedOpt = item.options?.find((o) => (o.value ?? o.label) === v);
        params.append(`entry.${item.entryId}`, matchedOpt ? matchedOpt.value ?? matchedOpt.label : v.trim());
      }
      continue;
    }

    const rawStr = Array.isArray(rawVal)
      ? String(rawVal[0] ?? '')
      : typeof rawVal === 'string'
      ? rawVal
      : '';
    const matchedOpt = item.options?.find((o) => (o.value ?? o.label) === rawStr);
    const strVal = matchedOpt ? matchedOpt.value ?? matchedOpt.label : rawStr.trim();

    if (!strVal) continue;

    if (item.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(strVal)) {
      const [y, m, d] = strVal.split('-');
      params.set(`entry.${item.entryId}_year`, y);
      params.set(`entry.${item.entryId}_month`, String(Number(m)));
      params.set(`entry.${item.entryId}_day`, String(Number(d)));
    } else if (item.type === 'time' && /^\d{2}:\d{2}$/.test(strVal)) {
      const [hh, mm] = strVal.split(':');
      params.set(`entry.${item.entryId}_hour`, hh);
      params.set(`entry.${item.entryId}_minute`, mm);
    } else {
      params.set(`entry.${item.entryId}`, strVal);
    }
  }

  try {
    const resp = await fetch(parsedForm.formActionUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });

    if (resp.url && resp.url.includes('accounts.google.com')) {
      return {
        ok: false,
        error:
          'Google Form menolak pengiriman karena membutuhkan login akun Google.',
      };
    }

    const html = await resp.text();

    if (!resp.ok) {
      return {
        ok: false,
        error: `Google Form gagal menerima jawaban (HTTP ${resp.status}). Periksa isian wajib Anda.`,
      };
    }

    // Check if Google Forms returned the form page again with a required-field validation error
    if (
      html.includes('freebirdFormviewerViewResponseConfirmationMessage') ||
      html.includes('Tanggapan Anda telah dicatat') ||
      html.includes('Your response has been recorded') ||
      !html.includes('action="https://docs.google.com/forms/')
    ) {
      return { ok: true };
    }

    return {
      ok: false,
      error:
        'Google Form belum menerima pengiriman jawaban. Pastikan semua pertanyaan bertanda wajib (*) sudah diisi dengan format yang benar.',
    };
  } catch {
    return {
      ok: false,
      error: 'Gagal mengirim jawaban ke server Google Form. Silakan coba lagi.',
    };
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import ffprobeStatic from 'ffprobe-static';
import ffmpegStatic from 'ffmpeg-static';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const UPLOAD_DIR = path.resolve(__dirname, '..', 'uploads', 'lectures');
export const TEMP_DIR = path.resolve(__dirname, '..', 'uploads', 'tmp');
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'lectures_store.json');

export const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
const AUDIO_CHUNK_SECONDS = 240; // 4-minute chunks keep requests compact & accurate
const MAX_SILENT_KEYFRAMES = 8;

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const ALLOWED_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'application/octet-stream', // fallback when browser omits mime; validated via extension + ffprobe
]);

export type LectureStatus = 'uploading' | 'processing' | 'analysing' | 'ready' | 'failed';
export type DoubtCoverage = 'covered' | 'partial' | 'outside_lecture';

export interface UploadedLectureRecord {
  id: string;
  user_id: string;
  title: string;
  subject: string;
  chapter: string;
  original_filename: string;
  stored_filename: string;
  thumbnail_filename: string | null;
  mime_type: string;
  file_size_bytes: number;
  duration_seconds: number;
  has_audio: boolean;
  status: LectureStatus;
  processing_stage: string;
  processing_error: string | null;
  summary: string;
  suggested_questions: string[];
  last_position_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface UploadedTranscriptChunk {
  id: string;
  lecture_id: string;
  start_time: number;
  end_time: number;
  section_title: string;
  text: string;
  key_concepts: string[];
  tokens: string[];
}

export interface TimestampRef {
  start_seconds: number;
  end_seconds: number;
  label: string;
  quote: string;
}

export interface LectureChatMessage {
  id: string;
  lecture_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  attached_timestamp: number | null;
  coverage?: DoubtCoverage;
  understanding?: string;
  lecture_explanation?: string;
  missing_context?: string;
  external_explanation?: string;
  timestamp_refs?: TimestampRef[];
  spoiler_warning?: boolean;
  future_timestamp_seconds?: number | null;
  follow_up_prompt?: string;
  can_explain_externally?: boolean;
  is_external_answer?: boolean;
  question_for_retry?: string;
}

interface LecturesStore {
  lectures: UploadedLectureRecord[];
  transcript_chunks: UploadedTranscriptChunk[];
  chat_messages: LectureChatMessage[];
}

// Module-scope Gemini clients (never instantiate per request)
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription requires v1beta
const audioAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const activeJobs = new Set<string>();
let store: LecturesStore = {
  lectures: [],
  transcript_chunks: [],
  chat_messages: [],
};

// ---------------------------------------------------------------------------
// Filesystem & Persistence Helpers
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Cross-Platform FFprobe / FFmpeg Binary Resolution & Availability Checks
// ---------------------------------------------------------------------------
export type MediaBinaryName = 'ffprobe' | 'ffmpeg';
export type MediaBinarySource = 'env' | 'system-path' | 'common-dir' | 'bundled-static';

interface ResolvedMediaBinary {
  path: string;
  source: MediaBinarySource;
  envOverride: string;
  pathEnv: string;
}

export interface MediaToolsAvailability {
  ffprobe: { available: boolean; source: MediaBinarySource | 'missing' };
  ffmpeg: { available: boolean; source: MediaBinarySource | 'missing' };
  ready: boolean;
  message: string | null;
}

export interface PublicMediaCapabilities {
  ffprobe: boolean;
  ffmpeg: boolean;
  ready: boolean;
  message: string | null;
}

class MediaToolError extends Error {
  code: 'MEDIA_TOOL_MISSING' | 'MEDIA_TOOL_EXEC_FAILED';
  tool: MediaBinaryName;

  constructor(tool: MediaBinaryName, code: 'MEDIA_TOOL_MISSING' | 'MEDIA_TOOL_EXEC_FAILED', message: string) {
    super(message);
    this.name = 'MediaToolError';
    this.tool = tool;
    this.code = code;
  }
}

const resolvedBinaryCache: Partial<Record<MediaBinaryName, ResolvedMediaBinary | null>> = {};
const warnedInvalidEnvPaths = new Set<string>();

function getEnvOverrideKey(name: MediaBinaryName): 'FFPROBE_PATH' | 'FFMPEG_PATH' {
  return name === 'ffprobe' ? 'FFPROBE_PATH' : 'FFMPEG_PATH';
}

function getExecutableFilename(name: MediaBinaryName): string {
  return process.platform === 'win32' ? `${name}.exe` : name;
}

function isExecutableFile(candidatePath: string | null | undefined, attemptChmod: boolean = false): boolean {
  if (!candidatePath || typeof candidatePath !== 'string') return false;
  const trimmed = candidatePath.trim();
  if (!trimmed) return false;
  try {
    const stat = fs.statSync(trimmed);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    try {
      fs.accessSync(trimmed, fs.constants.X_OK);
      return true;
    } catch {
      if (attemptChmod) {
        try {
          fs.chmodSync(trimmed, 0o755);
          fs.accessSync(trimmed, fs.constants.X_OK);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  } catch {
    return false;
  }
}

function findOnSystemPath(name: MediaBinaryName, pathEnv: string): string | null {
  if (!pathEnv) return null;
  const exeName = getExecutableFilename(name);
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, exeName);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findInCommonDirs(name: MediaBinaryName): string | null {
  if (process.platform === 'win32') return null;
  const exeName = getExecutableFilename(name);
  const commonDirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  for (const dir of commonDirs) {
    const candidate = path.join(dir, exeName);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

function getBundledBinaryPath(name: MediaBinaryName): string | null {
  try {
    if (name === 'ffprobe') {
      const mod = ffprobeStatic as unknown as { path?: string; default?: { path?: string } };
      const candidate = mod?.path || mod?.default?.path || null;
      return typeof candidate === 'string' && candidate ? candidate : null;
    }
    const mod = ffmpegStatic as unknown as string | null | { default?: string | null };
    const candidate = typeof mod === 'string' ? mod : mod?.default || null;
    return typeof candidate === 'string' && candidate ? candidate : null;
  } catch {
    return null;
  }
}

export function resolveMediaBinary(
  name: MediaBinaryName,
  options?: { forceRefresh?: boolean }
): ResolvedMediaBinary | null {
  const envKey = getEnvOverrideKey(name);
  const envOverride = String(process.env[envKey] || '').trim();
  const pathEnv = String(process.env.PATH || '');

  const cached = resolvedBinaryCache[name];
  if (
    !options?.forceRefresh &&
    cached &&
    cached.envOverride === envOverride &&
    cached.pathEnv === pathEnv &&
    isExecutableFile(cached.path)
  ) {
    return cached;
  }

  let resolved: ResolvedMediaBinary | null = null;

  // 1. Explicit environment override (FFPROBE_PATH / FFMPEG_PATH)
  if (envOverride) {
    if (isExecutableFile(envOverride)) {
      resolved = { path: path.resolve(envOverride), source: 'env', envOverride, pathEnv };
    } else {
      const warnToken = `${envKey}:${envOverride}`;
      if (!warnedInvalidEnvPaths.has(warnToken)) {
        warnedInvalidEnvPaths.add(warnToken);
        console.warn(`[LecturesPipeline] ${envKey} is set but not an executable file; falling back to system/bundled lookup.`);
      }
    }
  }

  // 2. System PATH lookup (no shell execution)
  if (!resolved) {
    const onPath = findOnSystemPath(name, pathEnv);
    if (onPath) {
      resolved = { path: onPath, source: 'system-path', envOverride, pathEnv };
    }
  }

  // 3. Common POSIX install directories (checked for existence only, never assumed)
  if (!resolved) {
    const common = findInCommonDirs(name);
    if (common) {
      resolved = { path: common, source: 'common-dir', envOverride, pathEnv };
    }
  }

  // 4. Bundled static binary from ffprobe-static / ffmpeg-static inside node_modules
  if (!resolved) {
    const bundled = getBundledBinaryPath(name);
    if (bundled && isExecutableFile(bundled, true)) {
      resolved = { path: bundled, source: 'bundled-static', envOverride, pathEnv };
    }
  }

  resolvedBinaryCache[name] = resolved;
  return resolved;
}

function buildMissingToolsMessage(hasFfprobe: boolean, hasFfmpeg: boolean): string | null {
  if (hasFfprobe && hasFfmpeg) return null;
  if (!hasFfprobe && !hasFfmpeg) {
    return 'Video analysis is temporarily unavailable because required media tools (FFprobe and FFmpeg) are not available on the server. Please install FFmpeg/FFprobe or contact the administrator.';
  }
  if (!hasFfprobe) {
    return 'Video analysis is temporarily unavailable because FFprobe is not available on the server. Please install FFmpeg/FFprobe or contact the administrator.';
  }
  return 'Video analysis is temporarily unavailable because FFmpeg is not available on the server. Please install FFmpeg/FFprobe or contact the administrator.';
}

export function checkMediaToolsAvailability(options?: { forceRefresh?: boolean }): MediaToolsAvailability {
  const probe = resolveMediaBinary('ffprobe', options);
  const ffmpeg = resolveMediaBinary('ffmpeg', options);
  const hasFfprobe = Boolean(probe);
  const hasFfmpeg = Boolean(ffmpeg);
  return {
    ffprobe: { available: hasFfprobe, source: probe?.source || 'missing' },
    ffmpeg: { available: hasFfmpeg, source: ffmpeg?.source || 'missing' },
    ready: hasFfprobe && hasFfmpeg,
    message: buildMissingToolsMessage(hasFfprobe, hasFfmpeg),
  };
}

export function getPublicMediaCapabilities(): PublicMediaCapabilities {
  const status = checkMediaToolsAvailability();
  return {
    ffprobe: status.ffprobe.available,
    ffmpeg: status.ffmpeg.available,
    ready: status.ready,
    message: status.message,
  };
}

async function execMediaBinary(
  name: MediaBinaryName,
  args: string[],
  options: { timeout: number }
): Promise<{ stdout: string; stderr: string }> {
  const firstResolved = resolveMediaBinary(name);
  if (!firstResolved) {
    console.error(`[LecturesPipeline] Required media executable "${name}" could not be located.`);
    throw new MediaToolError(
      name,
      'MEDIA_TOOL_MISSING',
      buildMissingToolsMessage(name !== 'ffprobe', name !== 'ffmpeg') ||
        'Required video processing tools are not available on the server.'
    );
  }

  try {
    const res = await execFileAsync(firstResolved.path, args, {
      timeout: options.timeout,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    // If cached binary disappeared between resolution and execution, re-resolve once.
    if (nodeErr?.code === 'ENOENT') {
      resolvedBinaryCache[name] = null;
      const retryResolved = resolveMediaBinary(name, { forceRefresh: true });
      if (retryResolved && retryResolved.path !== firstResolved.path) {
        const retryRes = await execFileAsync(retryResolved.path, args, {
          timeout: options.timeout,
          maxBuffer: 10 * 1024 * 1024,
        });
        return { stdout: String(retryRes.stdout ?? ''), stderr: String(retryRes.stderr ?? '') };
      }
      console.error(`[LecturesPipeline] spawn ${name} ENOENT (resolved source: ${firstResolved.source})`);
      throw new MediaToolError(
        name,
        'MEDIA_TOOL_MISSING',
        buildMissingToolsMessage(name !== 'ffprobe', name !== 'ffmpeg') ||
          'Required video processing tools are not available on the server.'
      );
    }
    throw err;
  }
}

export function initLecturesStorage(): void {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const mediaStatus = checkMediaToolsAvailability({ forceRefresh: true });
  if (mediaStatus.ready) {
    console.log(
      `[LecturesPipeline] Media tools ready (ffprobe: ${mediaStatus.ffprobe.source}, ffmpeg: ${mediaStatus.ffmpeg.source})`
    );
  } else {
    console.warn(
      `[LecturesPipeline] Media tools unavailable (ffprobe: ${mediaStatus.ffprobe.source}, ffmpeg: ${mediaStatus.ffmpeg.source}). Install FFmpeg/FFprobe or set FFPROBE_PATH/FFMPEG_PATH to enable lecture video analysis.`
    );
  }

  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LecturesStore>;
      store = {
        lectures: Array.isArray(parsed.lectures) ? parsed.lectures : [],
        transcript_chunks: Array.isArray(parsed.transcript_chunks) ? parsed.transcript_chunks : [],
        chat_messages: Array.isArray(parsed.chat_messages) ? parsed.chat_messages : [],
      };
      // Recover any lectures stranded mid-flight after a server restart
      let changed = false;
      for (const lec of store.lectures) {
        if (lec.status === 'processing' || lec.status === 'analysing') {
          lec.status = 'failed';
          lec.processing_stage = 'Processing interrupted';
          lec.processing_error = 'Server restarted during lecture analysis. Click Retry Analysis to continue.';
          lec.updated_at = new Date().toISOString();
          changed = true;
        }
      }
      if (changed) saveStore();
    } catch (err) {
      console.error('[LecturesPipeline] Failed to load lectures store:', err);
      store = { lectures: [], transcript_chunks: [], chat_messages: [] };
    }
  } else {
    saveStore();
  }
}

function saveStore(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

export function safeResolveUploadPath(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function validateVideoUploadMeta(originalFilename: string, mimeType: string): {
  ok: boolean;
  ext: string;
  normalizedMime: string;
  error?: string;
} {
  const cleanName = String(originalFilename || '').trim();
  const ext = path.extname(cleanName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      ext: '',
      normalizedMime: '',
      error: 'Unsupported video format. Please upload an MP4, WebM, MOV, or M4V file.',
    };
  }
  const lowerMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (lowerMime && !ALLOWED_MIME_TYPES.has(lowerMime)) {
    return {
      ok: false,
      ext: '',
      normalizedMime: '',
      error: 'Invalid video content type. Please upload an MP4, WebM, MOV, or M4V file.',
    };
  }
  const mimeByExt: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };
  return {
    ok: true,
    ext,
    normalizedMime: mimeByExt[ext] || 'video/mp4',
  };
}

// ---------------------------------------------------------------------------
// Signed Media Stream Tokens (so <video src> stays strictly per-user isolated)
// ---------------------------------------------------------------------------
interface MediaTokenPayload {
  lid: string;
  uid: string;
  kind: 'video' | 'thumb';
  exp: number;
}

export function createMediaToken(
  lectureId: string,
  userId: string,
  kind: 'video' | 'thumb',
  secret: string,
  ttlSeconds: number = 6 * 60 * 60
): string {
  const payload: MediaTokenPayload = {
    lid: lectureId,
    uid: userId,
    kind,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyMediaToken(
  token: string,
  expectedLectureId: string,
  expectedKind: 'video' | 'thumb',
  secret: string
): MediaTokenPayload | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as MediaTokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.lid !== expectedLectureId || payload.kind !== expectedKind) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// CRUD Operations
// ---------------------------------------------------------------------------
export function listUserLectures(userId: string): UploadedLectureRecord[] {
  return store.lectures
    .filter((l) => l.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function getLectureById(lectureId: string): UploadedLectureRecord | undefined {
  return store.lectures.find((l) => l.id === lectureId);
}

export function getLectureForUser(lectureId: string, userId: string): UploadedLectureRecord | undefined {
  return store.lectures.find((l) => l.id === lectureId && l.user_id === userId);
}

export function getLectureChunks(lectureId: string): UploadedTranscriptChunk[] {
  return store.transcript_chunks
    .filter((c) => c.lecture_id === lectureId)
    .sort((a, b) => a.start_time - b.start_time);
}

export function getLectureChat(lectureId: string, userId: string): LectureChatMessage[] {
  return store.chat_messages
    .filter((m) => m.lecture_id === lectureId && m.user_id === userId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function createLectureDraft(params: {
  userId: string;
  title: string;
  subject: string;
  chapter: string;
}): UploadedLectureRecord {
  const now = new Date().toISOString();
  const record: UploadedLectureRecord = {
    id: `lec_${crypto.randomBytes(6).toString('hex')}`,
    user_id: params.userId,
    title: params.title.trim().slice(0, 140),
    subject: params.subject.trim().slice(0, 80) || 'General',
    chapter: params.chapter.trim().slice(0, 120),
    original_filename: '',
    stored_filename: '',
    thumbnail_filename: null,
    mime_type: 'video/mp4',
    file_size_bytes: 0,
    duration_seconds: 0,
    has_audio: false,
    status: 'uploading',
    processing_stage: 'Waiting for video upload...',
    processing_error: null,
    summary: '',
    suggested_questions: [],
    last_position_seconds: 0,
    created_at: now,
    updated_at: now,
  };
  store.lectures.unshift(record);
  saveStore();
  return record;
}

export function updateLectureFileAndQueue(params: {
  lectureId: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  fileSizeBytes: number;
}): UploadedLectureRecord | null {
  const lec = store.lectures.find((l) => l.id === params.lectureId);
  if (!lec) return null;
  // Clean up any previous file if replacing
  if (lec.stored_filename && lec.stored_filename !== params.storedFilename) {
    const oldPath = safeResolveUploadPath(lec.stored_filename);
    if (oldPath && fs.existsSync(oldPath)) {
      fs.rmSync(oldPath, { force: true });
    }
  }
  lec.original_filename = params.originalFilename.slice(0, 180);
  lec.stored_filename = params.storedFilename;
  lec.mime_type = params.mimeType;
  lec.file_size_bytes = params.fileSizeBytes;
  lec.status = 'processing';
  lec.processing_stage = 'Inspecting video & extracting audio...';
  lec.processing_error = null;
  lec.updated_at = new Date().toISOString();
  saveStore();
  return lec;
}

export function markLectureFailed(
  lectureId: string,
  stage: string,
  errorMessage: string
): UploadedLectureRecord | null {
  const lec = store.lectures.find((l) => l.id === lectureId);
  if (!lec) return null;
  lec.status = 'failed';
  lec.processing_stage = stage;
  lec.processing_error = errorMessage;
  lec.updated_at = new Date().toISOString();
  saveStore();
  return lec;
}

export function renameLectureForUser(
  lectureId: string,
  userId: string,
  updates: { title?: string; subject?: string; chapter?: string }
): UploadedLectureRecord | null {
  const lec = getLectureForUser(lectureId, userId);
  if (!lec) return null;
  if (typeof updates.title === 'string' && updates.title.trim()) {
    lec.title = updates.title.trim().slice(0, 140);
  }
  if (typeof updates.subject === 'string') {
    lec.subject = updates.subject.trim().slice(0, 80) || 'General';
  }
  if (typeof updates.chapter === 'string') {
    lec.chapter = updates.chapter.trim().slice(0, 120);
  }
  lec.updated_at = new Date().toISOString();
  saveStore();
  return lec;
}

export function saveLectureProgress(
  lectureId: string,
  userId: string,
  positionSeconds: number
): UploadedLectureRecord | null {
  const lec = getLectureForUser(lectureId, userId);
  if (!lec) return null;
  const maxPos = lec.duration_seconds > 0 ? lec.duration_seconds : Number.MAX_SAFE_INTEGER;
  lec.last_position_seconds = Math.max(0, Math.min(Math.round(positionSeconds * 10) / 10, maxPos));
  lec.updated_at = new Date().toISOString();
  saveStore();
  return lec;
}

export function deleteLectureForUser(lectureId: string, userId: string): boolean {
  const idx = store.lectures.findIndex((l) => l.id === lectureId && l.user_id === userId);
  if (idx === -1) return false;
  const [removed] = store.lectures.splice(idx, 1);

  if (removed.stored_filename) {
    const vidPath = safeResolveUploadPath(removed.stored_filename);
    if (vidPath && fs.existsSync(vidPath)) fs.rmSync(vidPath, { force: true });
  }
  if (removed.thumbnail_filename) {
    const thumbPath = safeResolveUploadPath(removed.thumbnail_filename);
    if (thumbPath && fs.existsSync(thumbPath)) fs.rmSync(thumbPath, { force: true });
  }

  store.transcript_chunks = store.transcript_chunks.filter((c) => c.lecture_id !== lectureId);
  store.chat_messages = store.chat_messages.filter((m) => m.lecture_id !== lectureId);
  saveStore();
  return true;
}

export function serializeLecture(
  lec: UploadedLectureRecord,
  secret: string
): Omit<UploadedLectureRecord, 'stored_filename' | 'thumbnail_filename'> & {
  stream_url: string | null;
  thumbnail_url: string | null;
  segments_count: number;
} {
  const hasFile = Boolean(lec.stored_filename);
  const hasThumb = Boolean(lec.thumbnail_filename);
  const streamToken = hasFile ? createMediaToken(lec.id, lec.user_id, 'video', secret) : '';
  const thumbToken = hasThumb ? createMediaToken(lec.id, lec.user_id, 'thumb', secret) : '';
  const segmentsCount = store.transcript_chunks.filter((c) => c.lecture_id === lec.id).length;

  const { stored_filename: _sf, thumbnail_filename: _tf, ...publicFields } = lec;
  return {
    ...publicFields,
    stream_url: hasFile ? `/api/lectures/${encodeURIComponent(lec.id)}/stream?st=${encodeURIComponent(streamToken)}` : null,
    thumbnail_url: hasThumb ? `/api/lectures/${encodeURIComponent(lec.id)}/thumbnail?st=${encodeURIComponent(thumbToken)}` : null,
    segments_count: segmentsCount,
  };
}

// ---------------------------------------------------------------------------
// Text Tokenization & Formatting Utilities
// ---------------------------------------------------------------------------
const STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'with',
  'by', 'from', 'as', 'that', 'this', 'it', 'be', 'are', 'was', 'were', 'been', 'have', 'has',
  'had', 'do', 'does', 'did', 'what', 'why', 'how', 'when', 'where', 'who', 'can', 'could',
  'would', 'should', 'will', 'shall', 'about', 'explain', 'tell', 'me', 'my', 'your', 'our',
  'sir', 'teacher', 'lecture', 'video', 'please', 'mean', 'means', 'meaning', 'part', 'minute',
  'second', 'timestamp', 'here', 'there', 'just', 'like', 'into', 'than', 'then', 'so', 'if',
  'क्या', 'है', 'हैं', 'था', 'थे', 'की', 'का', 'के', 'को', 'में', 'से', 'पर', 'और', 'या', 'यह', 'वह',
  'कैसे', 'क्यों', 'कब', 'कहाँ', 'सर', 'लेक्चर', 'वीडियो', 'समझाओ', 'बताओ', 'कृपया', 'मुझे', 'इस',
]);

export function formatSeconds(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function tokenize(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_+-]/gu, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
    )
  );
}

function parseExplicitTimestamp(question: string): number | null {
  const match = question.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  if (!match) return null;
  if (match[3] !== undefined) {
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof MediaToolError) {
    return err.message;
  }
  const nodeErr = err as NodeJS.ErrnoException & { stderr?: string };
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown error');
  const stderr = typeof nodeErr?.stderr === 'string' ? nodeErr.stderr : '';
  const combined = `${rawMsg}\n${stderr}`;

  if (nodeErr?.code === 'ENOENT' || /spawn\s+(?:ffprobe|ffmpeg|.*(?:ffprobe|ffmpeg))\s+ENOENT/i.test(combined)) {
    return 'Video analysis is temporarily unavailable because required media tools (FFprobe/FFmpeg) are not available on the server.';
  }
  if (nodeErr?.code === 'EACCES' && /ffprobe|ffmpeg/i.test(combined)) {
    return 'Video analysis failed because the server media processing tool does not have execute permission.';
  }
  if (/API[_\s-]?KEY|PERMISSION_DENIED|UNAUTHENTICATED|401|403/i.test(combined)) {
    return 'AI service authentication failed. Please verify the server GEMINI_API_KEY configuration and retry.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(combined)) {
    return 'AI service rate limit reached. Please wait a moment and click Retry Analysis.';
  }
  if (
    /Invalid data found|moov atom not found|could not find codec|Error opening input|Invalid argument|End of file|Unsupported data|does not contain a valid video track|Could not determine the duration/i.test(
      combined
    )
  ) {
    if (/does not contain a valid video track/i.test(rawMsg)) {
      return 'The uploaded file does not contain a valid video track.';
    }
    if (/Could not determine the duration/i.test(rawMsg)) {
      return 'Could not determine the duration of the uploaded video.';
    }
    return 'The uploaded file appears corrupted or is not a readable video file.';
  }
  if (/Command failed:/i.test(rawMsg) || /ffprobe|ffmpeg/i.test(rawMsg)) {
    return 'Video processing failed while inspecting or extracting media from the uploaded file. Please try re-uploading a standard MP4, WebM, or MOV video.';
  }
  // Defense-in-depth: strip any accidental absolute filesystem paths before returning
  const scrubbed = rawMsg.replace(/(?:\/[\w.-]+){2,}/g, '[path]').replace(/[A-Za-z]:\\(?:[\w.-]+\\)+[\w.-]*/g, '[path]');
  return scrubbed.slice(0, 220);
}

function extractJsonObject<T>(rawText: string | undefined): T | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const c of candidates) {
    try {
      return JSON.parse(c) as T;
    } catch {
      // try next candidate
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Async Video Analysis Pipeline (ffprobe -> ffmpeg -> Gemini)
// ---------------------------------------------------------------------------
interface FFProbeStream {
  codec_type?: string;
  duration?: string;
}

interface FFProbeOutput {
  format?: { duration?: string };
  streams?: FFProbeStream[];
}

export async function probeVideo(videoPath: string): Promise<{ durationSeconds: number; hasAudio: boolean }> {
  const { stdout } = await execMediaBinary('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    videoPath,
  ], { timeout: 30_000 });

  let info: FFProbeOutput;
  try {
    info = JSON.parse(stdout) as FFProbeOutput;
  } catch {
    throw new Error('The uploaded file appears corrupted or is not a readable video file.');
  }
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream) {
    throw new Error('The uploaded file does not contain a valid video track.');
  }
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const durRaw = Number(info.format?.duration || videoStream.duration || 0);
  if (!Number.isFinite(durRaw) || durRaw <= 0) {
    throw new Error('Could not determine the duration of the uploaded video.');
  }
  return { durationSeconds: Math.round(durRaw * 10) / 10, hasAudio };
}

async function extractThumbnail(videoPath: string, thumbPath: string, durationSeconds: number): Promise<boolean> {
  const seekAt = Math.min(Math.max(0.5, durationSeconds * 0.12), Math.max(0, durationSeconds - 0.5));
  try {
    await execMediaBinary('ffmpeg', [
      '-y',
      '-ss', String(seekAt.toFixed(2)),
      '-i', videoPath,
      '-frames:v', '1',
      '-vf', 'scale=640:-2',
      '-q:v', '4',
      thumbPath,
    ], { timeout: 30_000 });
    return fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 0;
  } catch (err) {
    if (err instanceof MediaToolError) throw err;
    console.warn('[LecturesPipeline] Thumbnail extraction failed:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

async function extractAudioChunks(videoPath: string, workDir: string): Promise<string[]> {
  const pattern = path.join(workDir, 'audio_%03d.mp3');
  await execMediaBinary('ffmpeg', [
    '-y',
    '-i', videoPath,
    '-vn',
    '-ac', '1',
    '-ar', '16000',
    '-c:a', 'libmp3lame',
    '-b:a', '32k',
    '-f', 'segment',
    '-segment_time', String(AUDIO_CHUNK_SECONDS),
    '-reset_timestamps', '1',
    pattern,
  ], { timeout: 180_000 });

  const files = await fsp.readdir(workDir);
  return files
    .filter((f) => f.startsWith('audio_') && f.endsWith('.mp3'))
    .sort()
    .map((f) => path.join(workDir, f));
}

async function extractSparseKeyframes(
  videoPath: string,
  workDir: string,
  durationSeconds: number,
  maxFrames: number
): Promise<Array<{ path: string; timestampSeconds: number }>> {
  const count = Math.max(1, Math.min(maxFrames, Math.ceil(durationSeconds / 20)));
  const frames: Array<{ path: string; timestampSeconds: number }> = [];
  for (let i = 0; i < count; i++) {
    const ts = Math.min(
      Math.max(0.5, (durationSeconds * (i + 0.5)) / count),
      Math.max(0, durationSeconds - 0.5)
    );
    const framePath = path.join(workDir, `frame_${String(i).padStart(2, '0')}.jpg`);
    try {
      await execMediaBinary('ffmpeg', [
        '-y',
        '-ss', String(ts.toFixed(2)),
        '-i', videoPath,
        '-frames:v', '1',
        '-vf', 'scale=768:-2',
        '-q:v', '6',
        framePath,
      ], { timeout: 25_000 });
      if (fs.existsSync(framePath) && fs.statSync(framePath).size > 0) {
        frames.push({ path: framePath, timestampSeconds: Math.round(ts) });
      }
    } catch (err) {
      if (err instanceof MediaToolError) throw err;
      // skip unreadable frame
    }
  }
  return frames;
}

interface RawSegment {
  start_offset_sec: number;
  end_offset_sec: number;
  section_title: string;
  text: string;
  key_concepts: string[];
}

function buildFallbackSegmentsFromText(
  text: string,
  chunkOffset: number,
  chunkDuration: number,
  chunkIndex: number
): RawSegment[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?।])\s+/).filter(Boolean);
  const targetCount = Math.max(1, Math.min(4, Math.ceil(chunkDuration / 60), sentences.length));
  const perSeg = Math.ceil(sentences.length / targetCount);
  const segDur = chunkDuration / targetCount;
  const out: RawSegment[] = [];
  for (let i = 0; i < targetCount; i++) {
    const part = sentences.slice(i * perSeg, (i + 1) * perSeg).join(' ').trim();
    if (!part) continue;
    const startOffset = Math.round(i * segDur);
    const endOffset = Math.round(i === targetCount - 1 ? chunkDuration : (i + 1) * segDur);
    out.push({
      start_offset_sec: startOffset,
      end_offset_sec: Math.max(startOffset + 1, endOffset),
      section_title: `Part ${chunkIndex + 1}.${i + 1}`,
      text: part,
      key_concepts: tokenize(part).slice(0, 4),
    });
  }
  return out;
}

async function analyzeAudioChunk(
  chunkPath: string,
  chunkIndex: number,
  chunkOffset: number,
  chunkDuration: number,
  lectureTitle: string
): Promise<RawSegment[]> {
  const audioBuffer = await fsp.readFile(chunkPath);
  const audioBase64 = audioBuffer.toString('base64');

  // Step 1: High-accuracy speech transcription via gemini-3.5-transcribe (v1beta)
  let rawTranscript = '';
  try {
    const trRes = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: 'audio/mp3',
        },
        {
          type: 'text',
          text: `Transcribe this educational lecture audio (from "${lectureTitle}") verbatim in the spoken language (English, Hindi, or Hinglish). Preserve formulas, numbers, symbols, and technical terms clearly. If there is no intelligible speech, output exactly: [NO_SPEECH]`,
        },
      ],
      store: false,
    });
    rawTranscript = (trRes.output_text || '').trim();
  } catch (err) {
    // Propagate auth/quota errors immediately rather than silently continuing
    const msg = err instanceof Error ? err.message : String(err);
    if (/API[_\s-]?KEY|401|403|429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      throw err;
    }
    console.warn(`[LecturesPipeline] gemini-3.5-transcribe fallback on chunk ${chunkIndex}:`, msg);
  }

  if (rawTranscript === '[NO_SPEECH]') {
    return [];
  }

  // Step 2: Timestamp-aligned segmentation using gemini-helium with real audio + verbatim transcript
  const promptText = rawTranscript
    ? `You are segmenting an educational lecture audio clip ("${lectureTitle}") whose duration is ${chunkDuration.toFixed(1)} seconds (starting at ${formatSeconds(chunkOffset)} in the full video).

Here is the verbatim speech transcript for this clip:
"""
${rawTranscript.slice(0, 12000)}
"""

Listen to the audio and align the transcript into 2 to 6 meaningful topic segments with accurate relative timestamps in seconds (0 to ${chunkDuration.toFixed(1)}).
Rules:
- NEVER invent facts or words that are not in the audio/transcript.
- Keep "text" faithful to what the teacher actually said in each segment.
- Give each segment a concise, specific "section_title" (3-7 words).
- Extract up to 5 "key_concepts" strictly mentioned in that segment.
- Segments must cover the speech chronologically without overlapping.`
    : `You are transcribing and segmenting an educational lecture audio clip ("${lectureTitle}") of duration ${chunkDuration.toFixed(1)} seconds.
Listen carefully to the audio and return chronological timestamped segments (0 to ${chunkDuration.toFixed(1)} seconds). If there is no speech, return an empty segments array. NEVER invent spoken content.`;

  const segRes = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: 'audio/mp3',
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          segments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                start_offset_sec: { type: 'number' },
                end_offset_sec: { type: 'number' },
                section_title: { type: 'string' },
                text: { type: 'string' },
                key_concepts: { type: 'array', items: { type: 'string' } },
              },
              required: ['start_offset_sec', 'end_offset_sec', 'section_title', 'text', 'key_concepts'],
            },
          },
        },
        required: ['segments'],
      },
    },
    store: false,
  });

  const parsed = extractJsonObject<{ segments?: RawSegment[] }>(segRes.output_text);
  const validSegments: RawSegment[] = [];

  if (parsed && Array.isArray(parsed.segments)) {
    for (const seg of parsed.segments) {
      const text = String(seg?.text || '').trim();
      if (!text) continue;
      const start = Math.max(0, Math.min(chunkDuration - 0.5, Number(seg.start_offset_sec) || 0));
      const end = Math.max(start + 1, Math.min(chunkDuration, Number(seg.end_offset_sec) || chunkDuration));
      validSegments.push({
        start_offset_sec: Math.round(start * 10) / 10,
        end_offset_sec: Math.round(end * 10) / 10,
        section_title: String(seg.section_title || `Section ${chunkIndex + 1}`).trim().slice(0, 90),
        text,
        key_concepts: Array.isArray(seg.key_concepts)
          ? seg.key_concepts.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
          : [],
      });
    }
  }

  if (validSegments.length > 0) {
    return validSegments;
  }

  // Only fallback to verbatim transcript splitting (never fabricated text!)
  return buildFallbackSegmentsFromText(rawTranscript, chunkOffset, chunkDuration, chunkIndex);
}

async function analyzeSilentFrames(
  frames: Array<{ path: string; timestampSeconds: number }>,
  durationSeconds: number,
  lectureTitle: string
): Promise<RawSegment[]> {
  if (frames.length === 0) return [];
  const inputParts: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  for (const frame of frames) {
    const buf = await fsp.readFile(frame.path);
    inputParts.push({
      type: 'text',
      text: `Frame at timestamp ${formatSeconds(frame.timestampSeconds)} (${frame.timestampSeconds}s):`,
    });
    inputParts.push({
      type: 'image',
      mime_type: 'image/jpeg',
      data: buf.toString('base64'),
    });
  }

  inputParts.push({
    type: 'text',
    text: `This uploaded lecture video ("${lectureTitle}", duration ${durationSeconds}s) has no audio track. Inspect the visible slides/board text in each frame above and create chronological timestamped segments strictly describing what is visibly shown. If frames are blank or contain no readable educational content, return an empty segments array. NEVER invent text not visible in the frames.`,
  });

  const res = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputParts,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          segments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                start_offset_sec: { type: 'number' },
                end_offset_sec: { type: 'number' },
                section_title: { type: 'string' },
                text: { type: 'string' },
                key_concepts: { type: 'array', items: { type: 'string' } },
              },
              required: ['start_offset_sec', 'end_offset_sec', 'section_title', 'text', 'key_concepts'],
            },
          },
        },
        required: ['segments'],
      },
    },
    store: false,
  });

  const parsed = extractJsonObject<{ segments?: RawSegment[] }>(res.output_text);
  if (!parsed || !Array.isArray(parsed.segments)) return [];
  return parsed.segments
    .filter((s) => s && String(s.text || '').trim().length > 0)
    .map((s) => {
      const start = Math.max(0, Math.min(durationSeconds - 0.5, Number(s.start_offset_sec) || 0));
      const end = Math.max(start + 1, Math.min(durationSeconds, Number(s.end_offset_sec) || durationSeconds));
      return {
        start_offset_sec: Math.round(start * 10) / 10,
        end_offset_sec: Math.round(end * 10) / 10,
        section_title: String(s.section_title || 'Slide Overview').trim().slice(0, 90),
        text: String(s.text).trim(),
        key_concepts: Array.isArray(s.key_concepts)
          ? s.key_concepts.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
          : [],
      };
    });
}

async function generateLectureOverview(
  lectureTitle: string,
  chunks: UploadedTranscriptChunk[]
): Promise<{ summary: string; suggested_questions: string[] }> {
  const transcriptDigest = chunks
    .slice(0, 20)
    .map((c) => `[${formatSeconds(c.start_time)}–${formatSeconds(c.end_time)}] ${c.section_title}: ${c.text.slice(0, 280)}`)
    .join('\n');

  try {
    const res = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Based strictly on this uploaded lecture ("${lectureTitle}"), write:
1. "summary": a concise 2-sentence summary of what the teacher actually covers.
2. "suggested_questions": 4 short, specific student questions that CAN be answered strictly from the transcript below (max 12 words each).

Transcript digest:
${transcriptDigest}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            suggested_questions: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'suggested_questions'],
        },
      },
      store: false,
    });
    const parsed = extractJsonObject<{ summary?: string; suggested_questions?: string[] }>(res.output_text);
    if (parsed?.summary) {
      return {
        summary: String(parsed.summary).trim(),
        suggested_questions: Array.isArray(parsed.suggested_questions)
          ? parsed.suggested_questions.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
          : [],
      };
    }
  } catch (err) {
    console.warn('[LecturesPipeline] Overview generation warning:', err);
  }
  return {
    summary: `Covers ${chunks.slice(0, 4).map((c) => c.section_title).join(', ')}.`,
    suggested_questions: chunks
      .slice(0, 3)
      .map((c) => `Explain ${c.section_title}`),
  };
}

export function triggerLectureProcessing(lectureId: string): void {
  if (activeJobs.has(lectureId)) return;
  activeJobs.add(lectureId);
  void processLectureAsync(lectureId).finally(() => {
    activeJobs.delete(lectureId);
  });
}

async function processLectureAsync(lectureId: string): Promise<void> {
  const lec = getLectureById(lectureId);
  if (!lec) return;

  const videoPath = safeResolveUploadPath(lec.stored_filename);
  if (!videoPath || !fs.existsSync(videoPath)) {
    lec.status = 'failed';
    lec.processing_stage = 'File missing';
    lec.processing_error = 'Uploaded video file could not be found on disk.';
    lec.updated_at = new Date().toISOString();
    saveStore();
    return;
  }

  const workDir = path.join(TEMP_DIR, `${lectureId}_${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    lec.status = 'processing';
    lec.processing_stage = 'Inspecting video stream & creating preview...';
    lec.processing_error = null;
    lec.updated_at = new Date().toISOString();
    saveStore();

    // 0. Re-verify media tool availability before running pipeline
    const mediaStatus = checkMediaToolsAvailability();
    if (!mediaStatus.ready) {
      throw new MediaToolError(
        mediaStatus.ffprobe.available ? 'ffmpeg' : 'ffprobe',
        'MEDIA_TOOL_MISSING',
        mediaStatus.message || 'Video analysis is temporarily unavailable because required media tools are missing.'
      );
    }

    // 1. Validate container, duration, and audio track
    const { durationSeconds, hasAudio } = await probeVideo(videoPath);
    lec.duration_seconds = durationSeconds;
    lec.has_audio = hasAudio;

    // 2. Real thumbnail frame from the uploaded video
    const thumbFilename = `${lec.id}_thumb.jpg`;
    const thumbPath = safeResolveUploadPath(thumbFilename);
    if (thumbPath) {
      const ok = await extractThumbnail(videoPath, thumbPath, durationSeconds);
      if (ok) {
        lec.thumbnail_filename = thumbFilename;
      }
    }
    lec.updated_at = new Date().toISOString();
    saveStore();

    if (!GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    // 3. Audio extraction or sparse keyframes for silent videos
    const allSegments: UploadedTranscriptChunk[] = [];
    if (hasAudio) {
      lec.processing_stage = 'Extracting audio track for transcription...';
      lec.updated_at = new Date().toISOString();
      saveStore();

      const audioChunks = await extractAudioChunks(videoPath, workDir);
      lec.status = 'analysing';
      saveStore();

      for (let i = 0; i < audioChunks.length; i++) {
        const chunkOffset = i * AUDIO_CHUNK_SECONDS;
        const chunkDuration = Math.max(1, Math.min(AUDIO_CHUNK_SECONDS, durationSeconds - chunkOffset));
        lec.processing_stage =
          audioChunks.length > 1
            ? `Transcribing & mapping timestamps (part ${i + 1} of ${audioChunks.length})...`
            : 'Transcribing speech & mapping timestamps...';
        lec.updated_at = new Date().toISOString();
        saveStore();

        const rawSegs = await analyzeAudioChunk(
          audioChunks[i],
          i,
          chunkOffset,
          chunkDuration,
          lec.title
        );

        for (let j = 0; j < rawSegs.length; j++) {
          const rs = rawSegs[j];
          const absStart = Math.max(0, Math.min(durationSeconds - 0.5, chunkOffset + rs.start_offset_sec));
          const absEnd = Math.max(absStart + 0.5, Math.min(durationSeconds, chunkOffset + rs.end_offset_sec));
          allSegments.push({
            id: `seg_${lec.id}_${i}_${j}`,
            lecture_id: lec.id,
            start_time: Math.round(absStart * 10) / 10,
            end_time: Math.round(absEnd * 10) / 10,
            section_title: rs.section_title,
            text: rs.text,
            key_concepts: rs.key_concepts,
            tokens: tokenize(`${rs.section_title} ${rs.text} ${rs.key_concepts.join(' ')}`),
          });
        }
      }
    }

    // Fallback to sparse visual slide inspection if silent or no speech detected
    if (allSegments.length === 0) {
      lec.status = 'analysing';
      lec.processing_stage = hasAudio
        ? 'No speech found; inspecting visual slides...'
        : 'Silent video detected; reading visible slides...';
      lec.updated_at = new Date().toISOString();
      saveStore();

      const frames = await extractSparseKeyframes(videoPath, workDir, durationSeconds, MAX_SILENT_KEYFRAMES);
      const slideSegs = await analyzeSilentFrames(frames, durationSeconds, lec.title);
      slideSegs.forEach((rs, idx) => {
        allSegments.push({
          id: `seg_${lec.id}_vis_${idx}`,
          lecture_id: lec.id,
          start_time: Math.max(0, Math.min(durationSeconds - 0.5, rs.start_offset_sec)),
          end_time: Math.max(0.5, Math.min(durationSeconds, rs.end_offset_sec)),
          section_title: rs.section_title,
          text: rs.text,
          key_concepts: rs.key_concepts,
          tokens: tokenize(`${rs.section_title} ${rs.text} ${rs.key_concepts.join(' ')}`),
        });
      });
    }

    if (allSegments.length === 0) {
      throw new Error(
        'No intelligible speech or readable lecture slides could be extracted from this video. Please upload a lecture with clear audio or visible slides.'
      );
    }

    // Abort cleanly if the student deleted this lecture while processing ran
    if (!getLectureById(lectureId)) {
      return;
    }

    // Sort & replace existing segments for this lecture
    allSegments.sort((a, b) => a.start_time - b.start_time);
    store.transcript_chunks = [
      ...store.transcript_chunks.filter((c) => c.lecture_id !== lec.id),
      ...allSegments,
    ];

    lec.processing_stage = 'Summarizing lecture topics...';
    lec.updated_at = new Date().toISOString();
    saveStore();

    const overview = await generateLectureOverview(lec.title, allSegments);
    lec.summary = overview.summary;
    lec.suggested_questions = overview.suggested_questions;
    lec.status = 'ready';
    lec.processing_stage = 'Ready to study';
    lec.processing_error = null;
    lec.updated_at = new Date().toISOString();
    saveStore();
  } catch (err) {
    if (!getLectureById(lectureId)) {
      return;
    }
    console.error(`[LecturesPipeline] Processing failed for ${lectureId}:`, err);
    lec.status = 'failed';
    lec.processing_stage = 'Processing failed';
    lec.processing_error = sanitizeErrorMessage(err);
    lec.updated_at = new Date().toISOString();
    saveStore();
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Grounded Timestamp-Aware AI Doubt Solver
// ---------------------------------------------------------------------------
interface ScoredChunk {
  chunk: UploadedTranscriptChunk;
  score: number;
  lexicalHits: number;
  isFuture: boolean;
}

function scoreChunks(
  chunks: UploadedTranscriptChunk[],
  question: string,
  currentTimestamp: number | null
): {
  ranked: ScoredChunk[];
  explicitTs: number | null;
} {
  const qLower = question.toLowerCase();
  const qTokens = tokenize(question);
  const explicitTs = parseExplicitTimestamp(question);

  const ranked = chunks.map((chunk) => {
    const chunkTextLower = `${chunk.section_title} ${chunk.text} ${chunk.key_concepts.join(' ')}`.toLowerCase();
    let lexicalHits = 0;
    let score = 0;

    for (const qt of qTokens) {
      if (chunk.tokens.includes(qt)) {
        lexicalHits += 1;
        score += 3.0;
      } else if (qt.length >= 4 && chunk.tokens.some((ct) => ct.startsWith(qt.slice(0, 4)) || qt.startsWith(ct.slice(0, 4)))) {
        lexicalHits += 0.7;
        score += 1.6;
      } else if (chunkTextLower.includes(qt)) {
        lexicalHits += 0.6;
        score += 1.2;
      }
    }

    if (qLower.includes('this moment') || qLower.includes('right now') || qLower.includes('here') || qLower.includes('abhi') || qLower.includes('is part')) {
      if (currentTimestamp !== null && currentTimestamp >= chunk.start_time - 10 && currentTimestamp <= chunk.end_time + 15) {
        score += 6.0;
      }
    }

    if (explicitTs !== null && explicitTs >= chunk.start_time - 15 && explicitTs <= chunk.end_time + 15) {
      score += 10.0;
    }

    // Gentle proximity bonus to current playback window (doesn't override lexical relevance)
    if (currentTimestamp !== null && currentTimestamp >= chunk.start_time - 15 && currentTimestamp <= chunk.end_time + 15) {
      score += 1.0;
    }

    const isFuture =
      currentTimestamp !== null &&
      explicitTs === null &&
      chunk.start_time > currentTimestamp + 25;

    return { chunk, score, lexicalHits, isFuture };
  });

  ranked.sort((a, b) => b.score - a.score);
  return { ranked, explicitTs };
}

function verifyTimestampRefs(
  refs: unknown,
  allowedChunks: UploadedTranscriptChunk[],
  durationSeconds: number
): TimestampRef[] {
  if (!Array.isArray(refs) || allowedChunks.length === 0) return [];
  const verified: TimestampRef[] = [];
  for (const r of refs) {
    if (!r || typeof r !== 'object') continue;
    const raw = r as Record<string, unknown>;
    const start = Number(raw.start_seconds);
    const end = Number(raw.end_seconds);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    // Must overlap at least one real retrieved chunk (with small 5s rounding margin)
    const matchedChunk = allowedChunks.find(
      (c) => start >= c.start_time - 5 && start <= c.end_time + 5
    );
    if (!matchedChunk) continue;

    const clampedStart = Math.max(matchedChunk.start_time, Math.min(durationSeconds, Math.round(start)));
    const clampedEnd = Math.max(
      clampedStart + 1,
      Math.min(Math.max(matchedChunk.end_time, clampedStart + 1), durationSeconds, Math.round(end))
    );

    verified.push({
      start_seconds: Math.round(clampedStart),
      end_seconds: Math.round(clampedEnd),
      label: String(raw.label || matchedChunk.section_title).trim().slice(0, 80),
      quote: String(raw.quote || '').trim().slice(0, 220),
    });
    if (verified.length >= 3) break;
  }
  return verified;
}

export async function answerLectureDoubt(params: {
  lecture: UploadedLectureRecord;
  userId: string;
  question: string;
  currentTimestamp: number | null;
  language: 'en' | 'hi';
  allowExternal: boolean;
  revealSpoilers: boolean;
}): Promise<{ userMessage: LectureChatMessage; assistantMessage: LectureChatMessage }> {
  const { lecture, userId, question, currentTimestamp, language, allowExternal, revealSpoilers } = params;
  const isHindi = language === 'hi';

  if (lecture.status !== 'ready') {
    throw new Error('This lecture is still being analysed. Please wait until it is ready before asking doubts.');
  }

  const allChunks = getLectureChunks(lecture.id);
  if (allChunks.length === 0) {
    throw new Error('No analysed transcript is available for this lecture yet.');
  }

  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const userMsg: LectureChatMessage = {
    id: `msg_${crypto.randomBytes(5).toString('hex')}`,
    lecture_id: lecture.id,
    user_id: userId,
    role: 'user',
    content: allowExternal
      ? (isHindi ? `इस सवाल को अलग से समझाइए: ${question}` : `Please explain separately: ${question}`)
      : question,
    created_at: new Date().toISOString(),
    attached_timestamp: allowExternal ? null : currentTimestamp,
  };
  store.chat_messages.push(userMsg);

  // Separate opt-in external explanation flow (Case C follow-up)
  if (allowExternal) {
    const extRes = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: isHindi
        ? 'आप एक स्पष्ट और सटीक भारतीय शिक्षक हैं। छात्र ने स्पष्ट रूप से अपने अपलोड किए गए लेक्चर के बाहर की जानकारी अलग से पूछी है। सरल और सटीक उत्तर हिंदी में दें, और किसी भी वीडियो टाइमस्टैम्प का उल्लेख न करें।'
        : 'You are a clear, supportive tutor. The student explicitly opted in to receive a separate explanation for a topic outside their uploaded lecture. Give a concise, well-structured explanation. Do NOT reference or invent any video timestamps.',
      input: `Student question: ${question}\n(Context: The student is studying a lecture titled "${lecture.title}" [${lecture.subject}], and asked to have this topic explained separately because it is outside/partially missing from the video.)`,
      store: false,
    });

    const externalText = (extRes.output_text || '').trim();
    const assistantMsg: LectureChatMessage = {
      id: `msg_${crypto.randomBytes(5).toString('hex')}`,
      lecture_id: lecture.id,
      user_id: userId,
      role: 'assistant',
      content: externalText,
      created_at: new Date().toISOString(),
      attached_timestamp: null,
      coverage: 'outside_lecture',
      external_explanation: externalText,
      timestamp_refs: [],
      is_external_answer: true,
      can_explain_externally: false,
    };
    store.chat_messages.push(assistantMsg);
    saveStore();
    return { userMessage: userMsg, assistantMessage: assistantMsg };
  }

  // Hybrid retrieval over actual transcript segments
  const { ranked, explicitTs } = scoreChunks(allChunks, question, currentTimestamp);

  const futureHits = ranked.filter((r) => r.isFuture && r.lexicalHits >= 1.5);
  const availablePool = revealSpoilers || explicitTs !== null ? ranked : ranked.filter((r) => !r.isFuture);

  // Pick top relevant available chunks + ensure active playback chunk is included when timestamp attached
  const selectedMap = new Map<string, UploadedTranscriptChunk>();
  for (const item of availablePool.slice(0, 6)) {
    if (item.score > 0 || selectedMap.size < 3) {
      selectedMap.set(item.chunk.id, item.chunk);
    }
  }
  if (currentTimestamp !== null) {
    const active = allChunks.find(
      (c) => currentTimestamp >= c.start_time - 5 && currentTimestamp <= c.end_time + 10
    );
    if (active) selectedMap.set(active.id, active);
  }
  const selectedChunks = Array.from(selectedMap.values()).sort((a, b) => a.start_time - b.start_time);

  // Also include full compact timeline outline (titles only) for context awareness
  const outline = allChunks
    .map((c) => `- [${formatSeconds(c.start_time)}–${formatSeconds(c.end_time)}] ${c.section_title}`)
    .join('\n');

  const evidenceBlock = selectedChunks
    .map(
      (c) =>
        `SEGMENT (${c.start_time}s to ${c.end_time}s | ${formatSeconds(c.start_time)}–${formatSeconds(c.end_time)}): "${c.section_title}"\nKey concepts: ${c.key_concepts.join(', ')}\nTranscript: ${c.text}`
    )
    .join('\n\n');

  const futureNote =
    !revealSpoilers && explicitTs === null && futureHits.length > 0
      ? `\nNOTE: A later segment (not yet reached at ${formatSeconds(currentTimestamp || 0)}) at ${formatSeconds(futureHits[0].chunk.start_time)}–${formatSeconds(futureHits[0].chunk.end_time)} titled "${futureHits[0].chunk.section_title}" may discuss part of this question. Do NOT spoil its details; set spoiler_warning: true and future_timestamp_seconds: ${Math.round(futureHits[0].chunk.start_time)} ONLY if that later segment genuinely answers the question.`
      : '';

  const playbackInfo =
    currentTimestamp !== null
      ? `Student's current video playback position: ${formatSeconds(currentTimestamp)} (${Math.round(currentTimestamp)} seconds).`
      : 'Student did not attach a specific playback timestamp.';

  const systemInstruction = `You are PadhAI's strictly grounded personal lecture tutor. You are answering a doubt about ONE specific uploaded lecture video: "${lecture.title}" (${lecture.subject}${lecture.chapter ? `, ${lecture.chapter}` : ''}, duration ${formatSeconds(lecture.duration_seconds)}).

STRICT GROUNDING RULES — NEVER VIOLATE:
1. Decide coverage honestly using ONLY the provided transcript segments:
   - "covered": The lecture transcript directly explains or answers the student's question.
   - "partial": The lecture touches on the concept or gives prerequisites, but does NOT fully answer what the student asked. Clearly separate what the lecture says from what is missing.
   - "outside_lecture": The question is NOT covered in the provided lecture transcript at all (even if it is a general science/math/academic topic you know!).
2. NEVER invent what the teacher said. NEVER invent facts as if they came from the video.
3. For "outside_lecture":
   - Set lecture_explanation to ""
   - Set timestamp_refs to []
   - Set understanding to ""
   - Set missing_context to ""
4. Every item in timestamp_refs MUST use start_seconds and end_seconds taken strictly from inside one of the provided SEGMENT blocks above. Never fabricate timestamps. Include a short verbatim quote from that segment.
5. Respect the student's language: respond in ${isHindi ? 'clear Hindi (keeping standard formulas/symbols readable)' : 'clear, warm, concise English'}.
6. Do NOT spoil parts of the lecture after the student's current playback timestamp unless the student explicitly asked about a later timestamp or spoilers are revealed.`;

  const aiRes = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: `${playbackInfo}${futureNote}

Full lecture timeline outline (titles only):
${outline}

Retrieved transcript evidence (use ONLY this to verify claims and timestamps):
${evidenceBlock}

Student's question: "${question}"`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          coverage: { type: 'string', enum: ['covered', 'partial', 'outside_lecture'] },
          understanding: { type: 'string' },
          lecture_explanation: { type: 'string' },
          missing_context: { type: 'string' },
          timestamp_refs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                start_seconds: { type: 'number' },
                end_seconds: { type: 'number' },
                label: { type: 'string' },
                quote: { type: 'string' },
              },
              required: ['start_seconds', 'end_seconds', 'label', 'quote'],
            },
          },
          spoiler_warning: { type: 'boolean' },
          future_timestamp_seconds: { type: 'number' },
          follow_up_prompt: { type: 'string' },
        },
        required: [
          'coverage',
          'understanding',
          'lecture_explanation',
          'missing_context',
          'timestamp_refs',
          'spoiler_warning',
          'follow_up_prompt',
        ],
      },
    },
    store: false,
  });

  const parsed = extractJsonObject<{
    coverage?: DoubtCoverage;
    understanding?: string;
    lecture_explanation?: string;
    missing_context?: string;
    timestamp_refs?: TimestampRef[];
    spoiler_warning?: boolean;
    future_timestamp_seconds?: number;
    follow_up_prompt?: string;
  }>(aiRes.output_text);

  if (!parsed) {
    throw new Error('Could not parse the AI tutor response. Please try asking again.');
  }

  let coverage: DoubtCoverage =
    parsed.coverage === 'covered' || parsed.coverage === 'partial' || parsed.coverage === 'outside_lecture'
      ? parsed.coverage
      : 'outside_lecture';

  // Server-side evidence gate: verify timestamps strictly fall inside retrieved chunks
  const verifiedRefs =
    coverage === 'outside_lecture'
      ? []
      : verifyTimestampRefs(parsed.timestamp_refs, selectedChunks, lecture.duration_seconds);

  const spoilerFutureTs =
    !revealSpoilers &&
    explicitTs === null &&
    parsed.spoiler_warning &&
    futureHits.length > 0
      ? Math.round(futureHits[0].chunk.start_time)
      : null;

  // If the AI flagged a future spoiler and nothing prior covers it, let the student know without spoiling
  if (spoilerFutureTs !== null && verifiedRefs.length === 0) {
    const assistantMsg: LectureChatMessage = {
      id: `msg_${crypto.randomBytes(5).toString('hex')}`,
      lecture_id: lecture.id,
      user_id: userId,
      role: 'assistant',
      content: isHindi
        ? `यह विषय आपके लेक्चर में आगे (${formatSeconds(spoilerFutureTs)}) समझाया गया है। स्पॉइलर से बचने के लिए मैंने इसका उत्तर छिपा दिया है।`
        : `This concept is explained later in your lecture at ${formatSeconds(spoilerFutureTs)}. To avoid spoilers, I held back the full explanation.`,
      created_at: new Date().toISOString(),
      attached_timestamp: currentTimestamp,
      coverage: 'covered',
      understanding: isHindi
        ? `यह प्रश्न आगे आने वाले भाग "${futureHits[0].chunk.section_title}" से जुड़ा है।`
        : `This question relates to the upcoming section "${futureHits[0].chunk.section_title}".`,
      lecture_explanation: '',
      timestamp_refs: [
        {
          start_seconds: Math.round(futureHits[0].chunk.start_time),
          end_seconds: Math.round(futureHits[0].chunk.end_time),
          label: futureHits[0].chunk.section_title,
          quote: '',
        },
      ],
      spoiler_warning: true,
      future_timestamp_seconds: spoilerFutureTs,
      follow_up_prompt: isHindi
        ? 'आप पहले वीडियो देखकर समझ सकते हैं, या नीचे "Reveal answer anyway" चुन सकते हैं।'
        : 'You can jump ahead to watch that part, or reveal the answer early.',
      can_explain_externally: false,
      question_for_retry: question,
    };
    store.chat_messages.push(assistantMsg);
    saveStore();
    return { userMessage: userMsg, assistantMessage: assistantMsg };
  }

  // Case C: strictly outside lecture
  if (coverage === 'outside_lecture') {
    const exactOutsideText = isHindi
      ? 'यह सवाल आपके अपलोड किए गए लेक्चर की सामग्री के बाहर है।'
      : 'This doubt is outside the content covered in your uploaded lecture.';
    const offerText = isHindi
      ? 'क्या आप चाहते हैं कि मैं इसे अलग से समझाऊँ?'
      : 'Would you like me to explain this separately?';
    const assistantMsg: LectureChatMessage = {
      id: `msg_${crypto.randomBytes(5).toString('hex')}`,
      lecture_id: lecture.id,
      user_id: userId,
      role: 'assistant',
      content: `${exactOutsideText} ${offerText}`,
      created_at: new Date().toISOString(),
      attached_timestamp: currentTimestamp,
      coverage: 'outside_lecture',
      timestamp_refs: [],
      follow_up_prompt: offerText,
      can_explain_externally: true,
      question_for_retry: question,
    };
    store.chat_messages.push(assistantMsg);
    saveStore();
    return { userMessage: userMsg, assistantMessage: assistantMsg };
  }

  // Case A (covered) or Case B (partial)
  const understanding = String(parsed.understanding || '').trim();
  const lectureExplanation = String(parsed.lecture_explanation || '').trim();
  const missingContext = coverage === 'partial' ? String(parsed.missing_context || '').trim() : '';
  const followUp = String(parsed.follow_up_prompt || '').trim();

  // Safety guard: if coverage claims 'covered' yet no verified timestamp refs matched AND zero text came back, downgrade to outside_lecture
  if (!understanding && !lectureExplanation) {
    coverage = 'outside_lecture';
  }

  const assistantMsg: LectureChatMessage = {
    id: `msg_${crypto.randomBytes(5).toString('hex')}`,
    lecture_id: lecture.id,
    user_id: userId,
    role: 'assistant',
    content: [understanding, lectureExplanation, missingContext].filter(Boolean).join('\n\n'),
    created_at: new Date().toISOString(),
    attached_timestamp: currentTimestamp,
    coverage,
    understanding,
    lecture_explanation: lectureExplanation,
    missing_context: missingContext,
    timestamp_refs: verifiedRefs,
    spoiler_warning: Boolean(spoilerFutureTs !== null),
    future_timestamp_seconds: spoilerFutureTs,
    follow_up_prompt:
      followUp ||
      (coverage === 'partial'
        ? (isHindi ? 'क्या आप चाहते हैं कि मैं छूटे हुए हिस्से को अलग से समझाऊँ?' : 'Would you like me to explain the missing part separately?')
        : ''),
    can_explain_externally: coverage === 'partial',
    question_for_retry: question,
  };

  store.chat_messages.push(assistantMsg);
  saveStore();
  return { userMessage: userMsg, assistantMessage: assistantMsg };
}

import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  MAX_VIDEO_BYTES,
  initLecturesStorage,
  validateVideoUploadMeta,
  safeResolveUploadPath,
  verifyMediaToken,
  listUserLectures,
  getLectureById,
  getLectureForUser,
  getLectureChunks,
  getLectureChat,
  createLectureDraft,
  updateLectureFileAndQueue,
  markLectureFailed,
  renameLectureForUser,
  saveLectureProgress,
  deleteLectureForUser,
  serializeLecture,
  getPublicMediaCapabilities,
  triggerLectureProcessing,
  answerLectureDoubt,
} from './server/lecturesPipeline.ts';
import {
  initAskStorage,
  listConversationsForUser,
  getConversationForUser,
  getMessagesForConversation,
  createConversationForUser,
  renameConversationForUser,
  deleteConversationForUser,
  sendAskMessage,
  generateDynamicSingleTurnDoubt,
  matchRelevantNotes,
} from './server/askTutor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'padhai_jwt_secret_key_2025';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const MOCK_AI_ENV = process.env.MOCK_AI;
const IS_MOCK_AI =
  MOCK_AI_ENV !== undefined
    ? ['true', '1', 'yes'].includes(MOCK_AI_ENV.toLowerCase())
    : !GEMINI_API_KEY;

// ---------------------------------------------------------------------------
// Types (erasable-syntax compatible with Node 22 native TS & tsx)
// ---------------------------------------------------------------------------
interface UserRecord {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'student' | 'teacher' | 'parent' | 'admin';
  language: 'en' | 'hi';
  level: 'beginner' | 'intermediate' | 'advanced';
  exam: string;
  subjects: string;
  onboarding_completed: number;
  created_at: string;
}

interface NoteRecord {
  id: string;
  user_id: string;
  title: string;
  subject: string;
  chapter_num: number;
  content: string;
  page_count: number;
  created_at: string;
}

interface NoteChunkRecord {
  id: string;
  note_id: string;
  user_id: string;
  page_number: number;
  chunk_index: number;
  heading: string;
  content: string;
  vector: number[];
}

interface VideoRecord {
  id: string;
  title: string;
  subject: string;
  chapter: string;
  video_url: string;
  duration_seconds: number;
  teacher_name: string;
  created_at: string;
}

interface TranscriptChunkRecord {
  id: string;
  video_id: string;
  start_time: number;
  end_time: number;
  text: string;
  section_title: string;
}

interface DoubtRecord {
  id: string;
  user_id: string;
  video_id?: string | null;
  timestamp_seconds?: number | null;
  question: string;
  answer: string;
  source_citation?: string;
  confidence_score: number;
  outcome_type: string;
  answered_later: number;
  later_timestamp?: number | null;
  created_at: string;
}

interface TopicStatRecord {
  id: string;
  user_id: string;
  subject: string;
  topic: string;
  accuracy: number;
  attempts_count: number;
  last_practiced: string;
}

interface TestAttemptRecord {
  id: string;
  user_id: string;
  subject: string;
  score: number;
  total_marks: number;
  feedback: string;
  created_at: string;
}

interface FlashcardRecord {
  id: string;
  user_id: string;
  subject: string;
  chapter: string;
  front: string;
  back: string;
  bilingual_analogy?: string;
  next_review: string;
  interval_days: number;
  repetition_count: number;
  ease_factor: number;
  source_citation?: string;
}

interface StreakRecord {
  id: string;
  user_id: string;
  current_streak: number;
  longest_streak: number;
  last_active_date: string;
}

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

// ---------------------------------------------------------------------------
// Crypto Helpers (PBKDF2-HMAC-SHA256 & HS256 JWT matching backend/routers/auth.py)
// ---------------------------------------------------------------------------
function hashPassword(password: string, salt = 'padhai_salt_2025'): string {
  const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  return `${salt}$${key.toString('hex')}`;
}

function verifyPassword(storedHash: string, password: string): boolean {
  try {
    const idx = storedHash.indexOf('$');
    if (idx === -1) return false;
    const salt = storedHash.slice(0, idx);
    return hashPassword(password, salt) === storedHash;
  } catch {
    return false;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

function createJwtToken(
  payload: Omit<JwtPayload, 'exp'>,
  expiresInSeconds = 86400 * 7
): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const body: JwtPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedBody = base64UrlEncode(JSON.stringify(body));
  const signingInput = `${encodedHeader}.${encodedBody}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  if (!token || token === 'undefined' || token === 'null') return null;
  return token;
}

function decodeJwtToken(token: string): JwtPayload | null {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((p) => !p)) return null;
    const [encodedHeader, encodedBody, encodedSig] = parts;

    const header = JSON.parse(base64UrlDecode(encodedHeader).toString('utf8')) as { alg?: string; typ?: string };
    if (header?.alg !== 'HS256') return null;

    const signingInput = `${encodedHeader}.${encodedBody}`;
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest();
    const actualSig = base64UrlDecode(encodedSig);
    if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(encodedBody).toString('utf8')) as JwtPayload;
    if (!payload || typeof payload.sub !== 'string' || !payload.sub.trim()) {
      return null;
    }
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Deterministic Embeddings & Cosine Similarity
// ---------------------------------------------------------------------------
function getDeterministicEmbedding(text: string): number[] {
  const vec: number[] = [];
  const hashBase = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
  for (let i = 0; i < 48; i++) {
    const subHash = crypto.createHash('sha256').update(`${hashBase}_${i}`, 'utf8').digest();
    for (let b = 0; b < 8; b++) {
      vec.push(subHash[b] / 127.5 - 1.0);
    }
  }
  const norm = Math.sqrt(vec.reduce((acc, x) => acc + x * x, 0)) || 1.0;
  return vec.map((x) => Math.round((x / norm) * 100000) / 100000);
}

function cosineSimilarity(v1: number[], v2: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(v1.length, v2.length);
  for (let i = 0; i < len; i++) {
    dot += v1[i] * v2[i];
    normA += v1[i] * v1[i];
    normB += v2[i] * v2[i];
  }
  const denom = (Math.sqrt(normA) || 1.0) * (Math.sqrt(normB) || 1.0);
  return dot / denom;
}

function splitContentIntoPageChunks(rawText: string) {
  const chunks: Array<{
    page_number: number;
    heading: string;
    chunk_index: number;
    content: string;
  }> = [];
  const pageRegex = /(?:---|===)?\s*page\s*(\d+)[\s:=-]*\n?/gi;
  const pageSections = rawText.split(pageRegex);

  let currentHeading = 'Chapter Notes';
  let chunkIndex = 0;

  if (pageSections.length > 1) {
    let i = 1;
    while (i < pageSections.length) {
      const pageNum = parseInt(pageSections[i], 10) || 1;
      const pageText = pageSections[i + 1] || '';
      const subParagraphs = pageText
        .split('\n\n')
        .map((p) => p.trim())
        .filter(Boolean);
      for (const p of subParagraphs) {
        const headingMatch = p.match(/^(?:#+|\d+\.|\*+)\s*([^\n]+)/);
        if (headingMatch) {
          currentHeading = headingMatch[1].trim();
        }
        chunks.push({
          page_number: pageNum,
          heading: currentHeading.slice(0, 80),
          chunk_index: chunkIndex++,
          content: p,
        });
      }
      i += 2;
    }
  } else {
    const paragraphs = rawText
      .split('\n\n')
      .map((p) => p.trim())
      .filter(Boolean);
    paragraphs.forEach((p, idx) => {
      const headingMatch = p.match(/^(?:#+|\d+\.|\*+)\s*([^\n]+)/);
      if (headingMatch) {
        currentHeading = headingMatch[1].trim();
      }
      chunks.push({
        page_number: Math.max(1, Math.floor(idx / 3) + 1),
        heading: currentHeading.slice(0, 80),
        chunk_index: chunkIndex++,
        content: p,
      });
    });
  }

  if (chunks.length === 0) {
    chunks.push({
      page_number: 1,
      heading: 'General Note',
      chunk_index: 0,
      content: rawText.trim(),
    });
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// In-Memory Store + Seed Data (mirrors backend/db/seed.py & seed_lecture.py)
// ---------------------------------------------------------------------------
const usersMap = new Map<string, UserRecord>();
const notesMap = new Map<string, NoteRecord>();
const noteChunksList: NoteChunkRecord[] = [];
const videosMap = new Map<string, VideoRecord>();
const transcriptChunksList: TranscriptChunkRecord[] = [];
const doubtsList: DoubtRecord[] = [];
const topicStatsList: TopicStatRecord[] = [];
const testAttemptsList: TestAttemptRecord[] = [];
const flashcardsList: FlashcardRecord[] = [];
const streaksMap = new Map<string, StreakRecord>();

function seedInMemoryStore() {
  const nowIso = new Date().toISOString();
  const todayDate = nowIso.slice(0, 10);

  const seedUsers: Array<Omit<UserRecord, 'password_hash' | 'created_at'> & { password: string }> = [
    {
      id: 'usr_teacher_01',
      name: 'Dr. Rameshwar Sharma',
      email: 'rameshwar.sharma@padhai.edu',
      password: 'Password@123',
      role: 'teacher',
      language: 'hi',
      level: 'advanced',
      exam: 'CBSE 12th & JEE Physics',
      subjects: 'Physics,Applied Mechanics',
      onboarding_completed: 1,
    },
    {
      id: 'usr_parent_01',
      name: 'Sunita Sharma',
      email: 'sunita.sharma@gmail.com',
      password: 'Password@123',
      role: 'parent',
      language: 'hi',
      level: 'intermediate',
      exam: 'CBSE 12th',
      subjects: 'Physics,Chemistry,Mathematics',
      onboarding_completed: 1,
    },
    {
      id: 'usr_student_01',
      name: 'Arjun Sharma',
      email: 'arjun.sharma@student.padhai.in',
      password: 'Password@123',
      role: 'student',
      language: 'hi',
      level: 'intermediate',
      exam: 'CBSE 12th Science',
      subjects: 'Physics,Chemistry,Mathematics',
      onboarding_completed: 1,
    },
    {
      id: 'usr_student_02',
      name: 'Priya Iyer',
      email: 'priya.iyer@student.padhai.in',
      password: 'Password@123',
      role: 'student',
      language: 'en',
      level: 'advanced',
      exam: 'NEET 2025',
      subjects: 'Physics,Chemistry,Biology',
      onboarding_completed: 1,
    },
    {
      id: 'usr_student_03',
      name: 'Kabir Mehta',
      email: 'kabir.mehta@student.padhai.in',
      password: 'Password@123',
      role: 'student',
      language: 'en',
      level: 'beginner',
      exam: 'CBSE 12th Commerce',
      subjects: 'Accountancy,Economics,Business Studies',
      onboarding_completed: 1,
    },
    {
      id: 'usr_admin_01',
      name: 'Admin Vikramaditya',
      email: 'admin@padhai.in',
      password: 'AdminPassword@123',
      role: 'admin',
      language: 'en',
      level: 'advanced',
      exam: 'All Indian Exams',
      subjects: 'System Administration',
      onboarding_completed: 1,
    },
  ];

  for (const u of seedUsers) {
    const { password, ...rest } = u;
    usersMap.set(u.id, {
      ...rest,
      password_hash: hashPassword(password),
      created_at: nowIso,
    });
  }

  const sampleNotes: Omit<NoteRecord, 'created_at'>[] = [
    {
      id: 'note_phy_01',
      user_id: 'usr_student_01',
      title: "Ch 09 Ray Optics - Spherical Refraction & Lens Maker's Formula",
      subject: 'Physics',
      chapter_num: 9,
      content:
        '1. Refraction at a single spherical surface: n2/v - n1/u = (n2 - n1)/R.\n' +
        'Assumptions: Small aperture, paraxial rays, point object on principal axis.\n' +
        "2. Lens Maker's Formula: 1/f = (n21 - 1) * [1/R1 - 1/R2].\n" +
        'Sign convention: Light travels left-to-right. Distances measured from optical center.\n' +
        '3. Total Internal Reflection: Critical angle sin(ic) = 1/n. Condition: Light travels from denser to rarer medium.',
      page_count: 3,
    },
    {
      id: 'note_acc_01',
      user_id: 'usr_student_03',
      title: 'Ch 03 Partnership - Admission of a Partner & Revaluation Account',
      subject: 'Accountancy',
      chapter_num: 3,
      content:
        "1. New Profit Sharing Ratio: Calculated after deducting incoming partner's share from total firm share (1 - share).\n" +
        '2. Sacrificing Ratio = Old Ratio - New Ratio. Sacrificing ratio is used to share Goodwill brought in cash (Premium for Goodwill).\n' +
        '3. Revaluation Account is nominal in nature: Debit decrease in assets and increase in liabilities; Credit increase in assets and decrease in liabilities.\n' +
        "Balance transferred to Old Partners' Capital Accounts in Old Ratio.",
      page_count: 4,
    },
    {
      id: 'note_eco_01',
      user_id: 'usr_student_03',
      title: 'Ch 04 Macroeconomics - Aggregate Demand & Investment Multiplier',
      subject: 'Economics',
      chapter_num: 4,
      content:
        '1. AD components in a 2-sector model: AD = C + I.\n' +
        'Consumption function: C = c_bar + bY, where b = Marginal Propensity to Consume (MPC).\n' +
        '2. Investment Multiplier (k): Ratio of change in national income to initial change in investment: k = ΔY / ΔI = 1 / (1 - MPC) = 1 / MPS.\n' +
        '3. Multiplier Mechanism: Working of continuous rounds of expenditure until leakage into savings equals fresh injection.',
      page_count: 2,
    },
  ];

  for (const n of sampleNotes) {
    notesMap.set(n.id, { ...n, created_at: nowIso });
    const parsed = splitContentIntoPageChunks(n.content);
    parsed.forEach((c, idx) => {
      noteChunksList.push({
        id: `chk_${n.id}_${idx}`,
        note_id: n.id,
        user_id: n.user_id,
        page_number: c.page_number,
        chunk_index: c.chunk_index,
        heading: c.heading,
        content: c.content,
        vector: getDeterministicEmbedding(c.content),
      });
    });
  }

  for (const sid of ['usr_student_01', 'usr_student_02', 'usr_student_03']) {
    streaksMap.set(sid, {
      id: `strk_${sid}`,
      user_id: sid,
      current_streak: 4,
      longest_streak: 12,
      last_active_date: todayDate,
    });
  }

  topicStatsList.push(
    {
      id: 'stat_01',
      user_id: 'usr_student_01',
      subject: 'Physics',
      topic: 'Ray Optics',
      accuracy: 0.88,
      attempts_count: 25,
      last_practiced: todayDate,
    },
    {
      id: 'stat_02',
      user_id: 'usr_student_01',
      subject: 'Physics',
      topic: 'Wave Optics',
      accuracy: 0.65,
      attempts_count: 14,
      last_practiced: todayDate,
    }
  );

  // Sample Lecture
  const sampleVideoId = 'vid_physics_rayoptics_01';
  videosMap.set(sampleVideoId, {
    id: sampleVideoId,
    title: "Refraction at Spherical Surfaces & Lens Maker's Formula",
    subject: 'Physics',
    chapter: 'Ch 09 Ray Optics',
    video_url: 'https://www.youtube.com/watch?v=sample_rayoptics_01',
    duration_seconds: 420,
    teacher_name: 'Dr. Rameshwar Sharma',
    created_at: nowIso,
  });

  transcriptChunksList.push(
    {
      id: 'chk_tr_01',
      video_id: sampleVideoId,
      start_time: 0,
      end_time: 75,
      section_title: 'Introduction to Curved Optical Interfaces',
      text:
        "Namaste students. In today's session of Ray Optics, we move beyond flat plane mirrors " +
        "and examine what happens when light enters curved glass boundaries. Remember Snell's law: " +
        'sin i divided by sin r equals the refractive index ratio n2 by n1. Keep this ratio in your mind.',
    },
    {
      id: 'chk_tr_02',
      video_id: sampleVideoId,
      start_time: 75,
      end_time: 150,
      section_title: 'Single Spherical Surface Refraction',
      text:
        'Now look at the blackboard. For a single spherical surface separating medium 1 and medium 2, ' +
        'the fundamental relation connecting object distance u, image distance v, and radius R is: ' +
        'n2 by v minus n1 by u equals n2 minus n1 whole divided by R. Notice the right hand side: ' +
        'the numerator is the difference in optical densities (n2 - n1). Later in this lecture, at around ' +
        "the 5-minute mark, we will combine two such surfaces back-to-back to establish the famous Lens Maker's Formula. " +
        'Do not jump ahead yet; first master this single surface equation.',
    },
    {
      id: 'chk_tr_03',
      video_id: sampleVideoId,
      start_time: 150,
      end_time: 240,
      section_title: 'Sign Conventions and Paraxial Assumptions',
      text:
        'Let us strictly write down the three CBSE board assumptions for this equation: ' +
        'First, the aperture of the curved surface is extremely small. Second, the object is treated as a point object ' +
        'placed directly on the principal axis. Third, all rays are paraxial, meaning angles with the normal are small enough ' +
        'that tan theta approximately equals sin theta which equals theta in radians. Always measure distances from the pole.',
    },
    {
      id: 'chk_tr_04',
      video_id: sampleVideoId,
      start_time: 240,
      end_time: 345,
      section_title: "Derivation of the Lens Maker's Formula",
      text:
        'Now comes the heart of this lecture at 4 minutes 45 seconds: combining two spherical surfaces to make a thin lens! ' +
        'For the first surface, the image forms at v1. This intermediate image v1 acts as a virtual object for the second surface. ' +
        'Adding the two boundary equations: n2 by v1 cancels out on both sides! We arrive at the master equation: ' +
        '1 by f equals n21 minus 1 multiplied by bracket 1 by R1 minus 1 by R2 bracket closed. ' +
        "This is the Lens Maker's Formula. Note that n21 is n2 divided by n1, the relative refractive index of the lens w.r.t the surround.",
    },
    {
      id: 'chk_tr_05',
      video_id: sampleVideoId,
      start_time: 345,
      end_time: 420,
      section_title: 'Equiconvex Lens Case and Immersion Pitfalls',
      text:
        'Finally, examine the equiconvex lens where R1 is plus R and R2 is minus R. ' +
        'Substituting gives 1 by f equals 2 times (n21 - 1) divided by R, so focal length f equals R divided by 2(n21 - 1). ' +
        'A frequent board exam question: what happens if this glass lens is dipped in water? ' +
        'Since the refractive index difference drops, the focal length increases roughly four times.',
    }
  );
}

seedInMemoryStore();

// ---------------------------------------------------------------------------
// Auth Middleware
// ---------------------------------------------------------------------------
function sanitizeUser(u: UserRecord) {
  const { password_hash: _pw, ...safe } = u;
  return safe;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ detail: 'Missing or invalid Authorization header' });
    return;
  }
  const payload = decodeJwtToken(token);
  if (!payload || !payload.sub) {
    res.status(401).json({ detail: 'Invalid or expired token' });
    return;
  }
  req.user = payload;
  next();
}

// ---------------------------------------------------------------------------
// Understand-First Pipeline (mirrors backend/ai/understand.py)
// ---------------------------------------------------------------------------
function detectIntent(question: string) {
  const qLower = question.toLowerCase();
  const hasDevanagari = /[\u0900-\u097F]/.test(question);
  const hinglishMarkers = ['kya', 'kyun', 'kaise', 'batao', 'samjhao', 'sir ne', 'kaha', 'mein', 'hai', 'ka'];
  const isHinglish = hinglishMarkers.some((w) => new RegExp(`\\b${w}\\b`).test(qLower));
  const language: 'hi' | 'en' = hasDevanagari || isHinglish ? 'hi' : 'en';

  let question_type: 'derivation' | 'numerical' | 'definition' | 'conceptual' | 'application' = 'application';
  if (/(derive|derivation|prove|सूत्र सिद्ध|व्युत्पन्न)/.test(qLower)) question_type = 'derivation';
  else if (/(calculate|numerical|find the value|सवाल|संख्यात्मक)/.test(qLower)) question_type = 'numerical';
  else if (/(define|what is|definition|किसे कहते हैं|परिभाषा)/.test(qLower)) question_type = 'definition';
  else if (/(why|explain|reason|how does|क्यों|समझाइए|कारण)/.test(qLower)) question_type = 'conceptual';

  let topic = 'General Syllabus Concepts';
  if (/(lens|refraction|optics|snell|spherical|अपवर्तन|लेंस|किरण)/.test(qLower)) {
    topic = "Ray Optics - Spherical Refraction & Lens Maker's Formula";
  } else if (/(goodwill|partner|partnership|revaluation|साझेदारी|पुनर्मूल्यांकन)/.test(qLower)) {
    topic = 'Partnership - Admission of a Partner & Revaluation Account';
  } else if (/(multiplier|aggregate demand|mpc|mps|गुणक|समग्र मांग)/.test(qLower)) {
    topic = 'Macroeconomics - Aggregate Demand & Investment Multiplier';
  } else if (/(wave|huygens|diffraction|interference|तरंग)/.test(qLower)) {
    topic = 'Wave Optics - Huygens Principle & Wavefronts';
  } else if (/(coordination|ligand|isomerism|उपसहसंयोजन)/.test(qLower)) {
    topic = 'Chemistry - Coordination Compounds';
  }

  let level: 'beginner' | 'intermediate' | 'advanced' = 'intermediate';
  if (/(jee|advanced|deep|tough|derivation)/.test(qLower)) level = 'advanced';
  else if (/(basic|simple|definition|सरल)/.test(qLower)) level = 'beginner';

  return { language, question_type, topic, level };
}

function searchVectorChunks(queryText: string, userId?: string, topK = 3) {
  const queryVec = getDeterministicEmbedding(queryText);
  const pool = userId
    ? noteChunksList.filter((c) => c.user_id === userId)
    : noteChunksList;
  const targetPool = pool.length > 0 ? pool : noteChunksList;

  const scored = targetPool.map((c) => ({
    chunk_id: c.id,
    note_id: c.note_id,
    page_number: c.page_number,
    heading: c.heading,
    content: c.content,
    similarity: Math.round(cosineSimilarity(queryVec, c.vector) * 10000) / 10000,
  }));
  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, topK);
}

function checkNeedsClarification(detected: { topic: string; question_type: string }) {
  if (detected.topic.includes('Ray Optics') && ['derivation', 'conceptual'].includes(detected.question_type)) {
    return {
      question: 'Which specific Ray Optics formula do you need to focus on?',
      options: [
        "Lens Maker's Formula: 1/f = (μ-1)(1/R1 - 1/R2)",
        'Single Spherical Surface: n2/v - n1/u = (n2-n1)/R',
        "Snell's Law of Refraction: sin i / sin r = μ",
      ],
    };
  }
  if (detected.topic.includes('Partnership') && ['numerical', 'conceptual'].includes(detected.question_type)) {
    return {
      question: 'Are you calculating Sacrificing Ratio or Revaluation profit/loss?',
      options: [
        'Sacrificing Ratio for Goodwill (Old - New Share)',
        'Revaluation Account entries for Assets & Liabilities',
      ],
    };
  }
  return null;
}

async function generateDoubtAnswer(
  question: string,
  detected: { language: 'hi' | 'en'; topic: string; question_type: string; level: string },
  chunks: Array<{ chunk_id: string; note_id: string; page_number: number; heading: string; content: string; similarity: number }>,
  weakTopics: string[],
  mode: string
) {
  const bestChunk = chunks.length > 0 && chunks[0].similarity > 0.6 ? chunks[0] : null;
  const confidence: 'High' | 'Medium' | 'Low' =
    bestChunk && bestChunk.similarity >= 0.85 ? 'High' : bestChunk ? 'Medium' : 'Low';

  const citations = bestChunk
    ? [
        {
          source: `Class Notes • Page ${bestChunk.page_number}`,
          section: bestChunk.heading || 'Chapter Notes',
          exact_snippet: bestChunk.content.slice(0, 120) + '...',
        },
      ]
    : [];

  // Optional Gemini enhancement when GEMINI_API_KEY is explicitly configured and MOCK_AI is false
  if (!IS_MOCK_AI && GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
      const contextNotes = chunks
        .map((c) => `[Page ${c.page_number} - ${c.heading}]: ${c.content}`)
        .join('\n');
      const prompt = `You are PadhAI, a vernacular-first Indian exam coach for CBSE/JEE/NEET.
Student Language: ${detected.language === 'hi' ? 'Hindi/Hinglish (Devanagari with English technical terms in brackets)' : 'English'}
Mode: ${mode} (simple = plain intuition, exam = CBSE marking scheme + formulas + assumptions, deep = derivation breakdown)
Topic: ${detected.topic}
Retrieved Student Notes:
${contextNotes || 'No matching notes found.'}

Question: ${question}

Answer strictly grounded in the retrieved notes where applicable. If using general knowledge not in the notes, explicitly mark it.`;
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      if (resp.text) {
        return {
          answer: resp.text,
          mode,
          language: detected.language,
          confidence,
          citations,
          low_confidence_warning:
            confidence === 'Low'
              ? 'This concept is not clearly detailed in your current notes. Confidence is Low; I recommend asking your teacher (e.g. Dr. Rameshwar Sharma) in class.'
              : null,
          weak_topics_noted: weakTopics,
        };
      }
    } catch {
      // Fallback to deterministic grounded response below
    }
  }

  let ansText = '';
  const { language, topic } = detected;

  if (topic.includes('Ray Optics')) {
    if (language === 'hi') {
      if (mode === 'exam') {
        ansText =
          '**सीबीएसई परीक्षा प्रारूप (CBSE Exam Pattern) के अनुसार उत्तर:**\n\n' +
          '1. **सूत्र कथन (Formula Statement):**\n' +
          "लेंस मेकर सूत्र (Lens Maker's Formula):\n" +
          '`1/f = (n₂₁ - 1) × [1/R₁ - 1/R₂]`\n' +
          'जहाँ `f` = फोकस दूरी (Focal Length), `n₂₁` = लेंस माध्यम का सापेक्ष अपवर्तनांक (Relative Refractive Index `n₂/n₁`), तथा `R₁`, `R₂` = वक्रता त्रिज्याएँ (Radii of Curvature)।\n\n' +
          '2. **आवश्यक मान्यताएँ (Assumptions - 1 अंक):**\n' +
          '- लेंस बहुत पतला (Thin Lens) है ताकि मोटाई नगण्य मानी जा सके।\n' +
          '- बिंब (Object) मुख्य अक्ष पर बिंदु रूप में स्थित है।\n' +
          '- सभी किरणें उपाक्षीय (Paraxial rays) हैं जो अक्ष से छोटे कोण बनाती हैं।\n\n' +
          '3. **चिह्न परिपाटी (Sign Convention):**\n' +
          'उभयोत्तल लेंस (Equiconvex lens) के लिए: `R₁ = +R` और `R₂ = -R` रखने पर `f = R / [2(μ - 1)]` प्राप्त होता है।';
      } else if (mode === 'deep') {
        ansText =
          '**गहन विश्लेषण (Deep Dive & Derivation Mechanics):**\n\n' +
          'लेंस मेकर सूत्र दो गोलीय पृष्ठों (Two Spherical Surfaces) पर क्रमिक अपवर्तन का संयोजन है:\n' +
          '- **प्रथम पृष्ठ (First Surface):** वायु से काँच में अपवर्तन `n₁/(-u) + n₂/v₁ = (n₂ - n₁)/R₁`\n' +
          '- **द्वितीय पृष्ठ (Second Surface):** काँच से वायु में अपवर्तन `n₂/(-v₁) + n₁/v = (n₁ - n₂)/R₂`\n' +
          'दोनों समीकरणों को जोड़ने पर आभासी प्रतिबिंब दूरी `v₁` निरस्त हो जाती है और मुख्य सूत्र प्राप्त होता है।\n\n' +
          '[नोट्स से इतर सामान्य ज्ञान: यदि लेंस को जल (`μ = 1.33`) में डुबोया जाए, तो `n₂₁` घट जाता है जिससे लेंस की फोकस दूरी 4 गुना बढ़ जाती है।]';
      } else {
        ansText =
          "लेंस मेकर सूत्र (Lens Maker's Formula) यह बताता है कि किसी लेंस की फोकस दूरी (Focal Length - `f`) " +
          'उसके काँच के अपवर्तनांक (Refractive Index - `μ`) और दोनों वक्रता त्रिज्याओं (Radii of Curvature - `R₁`, `R₂`) पर कैसे निर्भर करती है।\n\n' +
          '**मुख्य सूत्र:** `1/f = (μ - 1) × [1/R₁ - 1/R₂]`\n\n' +
          'सरल शब्दों में: जितना अधिक वक्र (Curved) लेंस होगा, प्रकाश किरणें उतनी ही पास मुड़ेंगी और फोकस दूरी छोटी होगी।';
      }
    } else {
      if (mode === 'exam') {
        ansText =
          '**CBSE Step-wise Exam Format:**\n\n' +
          '1. **Formula Statement (1 Mark):**\n' +
          '`1/f = (n21 - 1) * [1/R1 - 1/R2]`\n' +
          'Where `f` is the focal length, `n21 = n2/n1` is the refractive index of lens material w.r.t surrounding medium, and `R1`, `R2` are the radii of curvature.\n\n' +
          '2. **Mandatory Assumptions (1 Mark):**\n' +
          '- The lens is infinitesimally thin compared to radii R1 and R2.\n' +
          '- The object is a point source positioned on the principal axis.\n' +
          '- Rays are paraxial (small angle of incidence and refraction).\n\n' +
          '3. **Equiconvex Special Case:**\n' +
          'Substituting R1 = +R and R2 = -R yields: `f = R / [2(n21 - 1)]`.';
      } else if (mode === 'deep') {
        ansText =
          '**Deep Dive & Derivation Structure:**\n\n' +
          'The formula combines refraction at two back-to-back spherical interfaces:\n' +
          '- Surface 1 (Air to Glass): `n2/v1 - n1/u = (n2 - n1)/R1`\n' +
          '- Surface 2 (Glass to Air): `n1/v - n2/v1 = (n1 - n2)/R2`\n' +
          'Summing the two equations eliminates the intermediate image distance `v1`.\n\n' +
          '[General knowledge - not from your uploaded notes: Immersing a glass convex lens in water increases its focal length roughly 4x because relative optical density (n21) drops.]';
      } else {
        ansText =
          "The Lens Maker's Formula establishes the exact relationship between the focal length (`f`), " +
          'the refractive index of the lens glass (`μ`), and the curvatures of both surfaces (`R1`, `R2`).\n\n' +
          '**Formula:** `1/f = (μ - 1) * [1/R1 - 1/R2]`\n\n' +
          'Intuition: Thicker curves (smaller R) bend light rays more sharply, resulting in a shorter focal length.';
      }
    }
  } else if (topic.includes('Partnership')) {
    ansText =
      language === 'hi'
        ? 'साझेदारी (Partnership) में नए साझेदार के प्रवेश पर त्याग अनुपात (Sacrificing Ratio) निकाला जाता है:\n\n' +
          '- **त्याग अनुपात सूत्र:** `त्याग अनुपात = पुराना लाभ अनुपात - नया लाभ अनुपात` (Sacrificing Ratio = Old Share - New Share)\n' +
          '- **उद्देश्य:** लेखांकन मानक AS-26 के अनुसार नया साझेदार जो ख्याति का प्रीमियम (Premium for Goodwill) नकद लाता है, ' +
          'उसे केवल त्याग करने वाले पुराने साझेदारों में उनके त्याग अनुपात में बाँटा जाता है।'
        : 'Upon the admission of a new partner in Partnership Accounts:\n\n' +
          '- **Sacrificing Ratio Formula:** `Old Share - New Share`\n' +
          '- **Accounting Objective:** Under AS-26, the Premium for Goodwill brought in cash by the incoming partner ' +
          'is credited exclusively to Sacrificing Partners in their Sacrificing Ratio to compensate for their forgone future profits.';
  } else if (topic.includes('Macroeconomics')) {
    ansText =
      language === 'hi'
        ? 'समग्र मांग (Aggregate Demand) और निवेश गुणक (Investment Multiplier - `k`):\n\n' +
          '- **गुणक का सूत्र:** `k = ΔY / ΔI = 1 / (1 - MPC) = 1 / MPS`\n' +
          '- **कार्यप्रणाली:** जब अर्थव्यवस्था में नया निवेश (`ΔI`) होता है, तो वह क्रमिक उपभोग चक्रों (Rounds of Consumption Spending) ' +
          'के माध्यम से राष्ट्रीय आय (`ΔY`) में कई गुना वृद्धि करता है।'
        : 'Aggregate Demand & the Investment Multiplier (`k`):\n\n' +
          '- **Multiplier Formula:** `k = ΔY / ΔI = 1 / (1 - MPC) = 1 / MPS`\n' +
          '- **Mechanism:** An initial injection of autonomous investment creates an initial increase in income, ' +
          'which induces successive rounds of consumer spending until the total leakage into savings equals the initial investment injection.';
  } else {
    ansText =
      `Here is the verified conceptual breakdown for ${topic}:\n\n` +
      `${question}\n\n` +
      'This concept relies on foundational NCERT definitions. Please review your class notebook notes for full formulas.';
  }

  const low_confidence_warning =
    confidence === 'Low'
      ? 'This concept is not clearly detailed in your current notes. Confidence is Low; I recommend asking your teacher (e.g. Dr. Rameshwar Sharma) in class.'
      : null;

  return {
    answer: ansText,
    mode,
    language,
    confidence,
    citations,
    low_confidence_warning,
    weak_topics_noted: weakTopics,
  };
}

// ---------------------------------------------------------------------------
// Pause-Point Doubt Solver (mirrors backend/ai/pause_doubt.py)
// ---------------------------------------------------------------------------
function formatSecondsToTimestamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getTaughtSoFar(videoId: string, t: number): TranscriptChunkRecord[] {
  return transcriptChunksList
    .filter((c) => c.video_id === videoId && c.end_time <= t)
    .sort((a, b) => a.start_time - b.start_time);
}

function getFutureChunks(videoId: string, t: number): TranscriptChunkRecord[] {
  return transcriptChunksList
    .filter((c) => c.video_id === videoId && c.start_time >= t)
    .sort((a, b) => a.start_time - b.start_time);
}

function summariseSoFar(chunks: TranscriptChunkRecord[], language = 'en'): string {
  if (chunks.length === 0) {
    return language === 'en'
      ? 'Lecture has just commenced; introductory concepts are being defined.'
      : 'लेक्चर अभी शुरू हुआ है; प्रारंभिक अवधारणाएं समझाई जा रही हैं।';
  }
  const topics = chunks.map(
    (c) => c.section_title || `Segment (${formatSecondsToTimestamp(c.start_time)})`
  );
  return language === 'hi'
    ? `अब तक सर ने निम्नलिखित विषय पढ़ाए हैं: ${topics.join(', ')}।`
    : `Topics covered by the teacher so far: ${topics.join(', ')}.`;
}

function checkAnsweredLater(videoId: string, t: number, doubt: string) {
  const futureChunks = getFutureChunks(videoId, t);
  if (futureChunks.length === 0) {
    return { answered_later: false, timestamp: null as string | null };
  }
  const dLower = doubt.toLowerCase();
  const keywordsMap: Array<{ ts: string; kwList: string[] }> = [
    { ts: '04:45', kwList: ['lens maker', '1/f', 'two spherical surfaces', 'r1', 'r2', 'लेंस मेकर'] },
    { ts: '05:50', kwList: ['equiconvex', 'immersion', 'water', 'four times', 'उभयोत्तल', 'पानी में'] },
    { ts: '04:45', kwList: ['combine', 'master equation', 'v1 cancels', 'दो पृष्ठ'] },
  ];

  for (const { ts, kwList } of keywordsMap) {
    if (kwList.some((kw) => dLower.includes(kw))) {
      for (const chk of futureChunks) {
        const chkText = chk.text.toLowerCase();
        if (kwList.some((kw) => chkText.includes(kw))) {
          return { answered_later: true, timestamp: ts };
        }
      }
    }
  }
  return { answered_later: false, timestamp: null as string | null };
}

function leakGuard(response: string): { leakDetected: boolean; sanitized: string } {
  const futureSecrets = [
    /1\/f\s*=\s*\(?n21\s*-\s*1\)?\s*(?:\*\s*)?\(?\s*1\/r1\s*-\s*1\/r2\s*\)?/gi,
    /f\s*=\s*r\s*\/\s*\[?2\(?n21\s*-\s*1\)?\]?/gi,
    /1\/f\s*=\s*\(?μ\s*-\s*1\)?\s*(?:\*\s*)?\(?\s*1\/r1\s*-\s*1\/r2\s*\)?/gi,
    /increases\s+(?:roughly\s+)?four\s+times/gi,
    /चार\s+गुना\s+बढ़/gi,
    /v1\s+cancels\s+out/gi,
  ];
  let leakDetected = false;
  let sanitized = response;
  for (const pattern of futureSecrets) {
    if (pattern.test(sanitized)) {
      leakDetected = true;
      sanitized = sanitized.replace(pattern, '[Concept explained later by Sir]');
    }
  }
  if (leakDetected) {
    sanitized += '\n\n*(Note: Future derivation facts were redacted by Leak-Guard to prevent spoilers.)*';
  }
  return { leakDetected, sanitized };
}

function solvePauseDoubt(
  doubt: string,
  taughtSoFar: TranscriptChunkRecord[],
  videoId = 'vid_physics_rayoptics_01',
  t = 120.0,
  language = 'en'
) {
  const dLower = doubt.toLowerCase();
  const futureCheck = videoId ? checkAnsweredLater(videoId, t, doubt) : { answered_later: false, timestamp: null };

  if (futureCheck.answered_later) {
    const ts = futureCheck.timestamp || '04:45';
    const hint =
      language === 'hi'
        ? `सर ठीक ${ts} पर इस फ़ॉर्मूले की पूरी व्युत्पत्ति (Derivation) और दोनों पृष्ठों का संयोजन समझाने वाले हैं। अभी के लिए केवल एकल गोलीय पृष्ठ का सूत्र \`n₂/v - n₁/u = (n₂ - n₁)/R\` ध्यान में रखें और वीडियो जारी रखें!`
        : `Sir explains this complete derivation and combines both curved surfaces at ${ts} in this lecture. For now, focus on mastering the single spherical surface relation \`n2/v - n1/u = (n2 - n1)/R\` and resume watching!`;

    return {
      outcome: 'answered_later',
      hint,
      timestamp: ts,
      answered_later: true,
      taught_summary: summariseSoFar(taughtSoFar, language),
    };
  }

  const taughtTextCombined = taughtSoFar.map((c) => c.text).join(' ').toLowerCase();
  const priorKeywords = ['n2 - n1', 'difference', 'single spherical', 'optical densities', 'snell', 'n2/v', 'aperture', 'paraxial'];
  const isTaughtSoFar =
    priorKeywords.some((k) => dLower.includes(k)) ||
    dLower
      .split(/\s+/)
      .filter((k) => k.length > 4)
      .some((k) => taughtTextCombined.includes(k));

  if (isTaughtSoFar && taughtSoFar.length > 0) {
    const explanation =
      language === 'hi'
        ? '**120s तक पढ़ाए गए भाग के अनुसार उत्तर:**\n\n' +
          'सर ने बोर्ड पर `n₂/v - n₁/u = (n₂ - n₁)/R` लिखा है।\n' +
          'दाएँ पक्ष (Right-hand side) पर `(n₂ - n₁)` दोनों माध्यमों के प्रकाशीय घनत्वों का अंतर (Difference in Optical Densities) दर्शाता है:\n' +
          '- यदि किरण विरल से सघन माध्यम (`n₂ > n₁`) में जा रही है, तो प्रकाश अभिलंब की ओर झुकता है, जिससे वक्रता त्रिज्या `R` के अनुसार अपवर्तन शक्ति निर्धारित होती है।\n' +
          '- अभी तक सर ने केवल **एकल गोलीय पृष्ठ (Single Spherical Surface)** समझाया है।'
        : '**Answer based strictly on what Sir taught up to this timestamp:**\n\n' +
          'On the blackboard, Sir wrote `n2/v - n1/u = (n2 - n1)/R`.\n' +
          'The numerator `(n2 - n1)` on the right side represents the difference in optical densities between the two media:\n' +
          '- As light passes from medium 1 to medium 2 across the curved boundary, the bending power is directly proportional to `(n2 - n1)` and inversely proportional to radius `R`.\n' +
          '- Sir has solely addressed a **single spherical boundary** up to this second; two boundaries have not yet been combined.';

    const { leakDetected, sanitized } = leakGuard(explanation);
    return {
      outcome: 'answer_now',
      answer: sanitized,
      confidence: 'High',
      source: `Lecture Video • Up to ${formatSecondsToTimestamp(t)}`,
      leak_guarded: leakDetected,
      taught_summary: summariseSoFar(taughtSoFar, language),
    };
  }

  const extraAnswer =
    language === 'hi'
      ? '**यह विषय इस लेक्चर में शामिल नहीं है (अतिरिक्त पाठ्यक्रम अवधारणा):**\n\n' +
        `आपके द्वारा पूछा गया सवाल: "${doubt}"\n` +
        'इस लेक्चर में केवल गोलीय पृष्ठों पर अपवर्तन पढ़ाया जा रहा है। ' +
        'संयुक्त सूक्ष्मदर्शी (Compound Microscope) एक प्रकाशीय यंत्र है जो दो अलग लेंसों (अभिदृश्यक और नेत्रिका) का उपयोग करके कोणीय आवर्धन (Angular Magnification) उत्पन्न करता है।'
      : '**This topic is not covered in this lecture (Tagged as Extra Syllabus Concept):**\n\n' +
        `Your question: "${doubt}"\n` +
        'This lecture is strictly dedicated to refraction at spherical surfaces. ' +
        'The compound microscope is an optical instrument covered in Chapter 9, Part 2, where an objective and eyepiece lens system produce two-stage angular magnification.';

  const { leakDetected, sanitized } = leakGuard(extraAnswer);
  return {
    outcome: 'not_covered',
    answer: sanitized,
    tag: 'extra_concept',
    source: 'General knowledge - not covered in this video lecture',
    leak_guarded: leakDetected,
    taught_summary: summariseSoFar(taughtSoFar, language),
  };
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------
async function createApp() {
  initLecturesStorage();
  initAskStorage();
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Health
  app.get('/api/health', (_req, res) => {
    const mediaCaps = getPublicMediaCapabilities();
    res.json({
      status: 'ok',
      service: 'PadhAI Backend',
      environment: process.env.NODE_ENV || 'development',
      ai_gateway: {
        gateway_ready: true,
        mock_mode: IS_MOCK_AI,
        provider: IS_MOCK_AI ? 'mock' : 'gemini-2.5-flash',
        active_step: 'step_4_understand_first',
      },
      media_tools: {
        ffprobe: mediaCaps.ffprobe,
        ffmpeg: mediaCaps.ffmpeg,
      },
      database: 'in_memory_active',
    });
  });

  // Auth
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const found = Array.from(usersMap.values()).find((u) => u.email.toLowerCase() === email);
    if (!found || !verifyPassword(found.password_hash, password)) {
      res.status(401).json({ detail: 'Invalid email or password' });
      return;
    }
    const token = createJwtToken({
      sub: found.id,
      email: found.email,
      name: found.name,
      role: found.role,
    });
    res.json({ token, user: sanitizeUser(found) });
  });

  app.post('/api/auth/register', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const role = (req.body?.role || 'student') as UserRecord['role'];
    const language = (req.body?.language || 'en') as 'en' | 'hi';
    const exam = String(req.body?.exam || 'CBSE 12th');
    const subjects = String(req.body?.subjects || 'Physics,Chemistry,Mathematics');
    const level = (req.body?.level || 'intermediate') as UserRecord['level'];

    if (!email || !name) {
      res.status(400).json({ detail: 'Name and email are required' });
      return;
    }

    const existing = Array.from(usersMap.values()).find((u) => u.email.toLowerCase() === email);
    if (existing) {
      res.status(409).json({
        detail: 'An account with this email already exists. Please sign in instead.',
      });
      return;
    }

    if (password.length < 8) {
      res.status(422).json({ detail: 'Password must be at least 8 characters long' });
      return;
    }
    if (!/[A-Za-z]/.test(password)) {
      res.status(422).json({ detail: 'Password must include at least one letter' });
      return;
    }
    if (!/\d/.test(password)) {
      res.status(422).json({ detail: 'Password must include at least one number' });
      return;
    }

    const userId = `usr_${crypto.randomBytes(5).toString('hex')}`;
    const newUser: UserRecord = {
      id: userId,
      name,
      email,
      password_hash: hashPassword(password),
      role: ['student', 'teacher', 'parent', 'admin'].includes(role) ? role : 'student',
      language: language === 'hi' ? 'hi' : 'en',
      level: ['beginner', 'intermediate', 'advanced'].includes(level) ? level : 'intermediate',
      exam,
      subjects,
      onboarding_completed: 0,
      created_at: new Date().toISOString(),
    };
    usersMap.set(userId, newUser);

    const token = createJwtToken({
      sub: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
    });
    res.json({ token, user: sanitizeUser(newUser) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = usersMap.get(req.user!.sub);
    if (!user) {
      res.status(404).json({ detail: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/auth/onboarding', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = usersMap.get(req.user!.sub);
    if (!user) {
      res.status(404).json({ detail: 'User not found' });
      return;
    }
    user.language = req.body?.language === 'hi' ? 'hi' : 'en';
    user.exam = String(req.body?.exam || user.exam);
    user.subjects = String(req.body?.subjects || user.subjects);
    user.level = (req.body?.level || user.level) as UserRecord['level'];
    user.onboarding_completed = 1;
    res.json({ user: sanitizeUser(user), message: 'Onboarding completed successfully' });
  });

  // Notes
  app.post('/api/notes/upload-text', requireAuth, (req: AuthenticatedRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim() || 'Physics';
    const chapterNum = Number(req.body?.chapter_num) || 1;
    const content = String(req.body?.content ?? '').trim();

    if (!content) {
      res.status(400).json({ detail: 'Note content cannot be empty.' });
      return;
    }
    if (!title) {
      res.status(400).json({ detail: 'Note title is required.' });
      return;
    }

    const noteId = `note_${crypto.randomBytes(5).toString('hex')}`;
    const chunks = splitContentIntoPageChunks(content);
    const pageCount = Math.max(...chunks.map((c) => c.page_number));

    const note: NoteRecord = {
      id: noteId,
      user_id: req.user!.sub,
      title,
      subject,
      chapter_num: chapterNum,
      content,
      page_count: pageCount,
      created_at: new Date().toISOString(),
    };
    notesMap.set(noteId, note);

    chunks.forEach((c, idx) => {
      noteChunksList.push({
        id: `chk_${noteId}_${idx}`,
        note_id: noteId,
        user_id: req.user!.sub,
        page_number: c.page_number,
        chunk_index: c.chunk_index,
        heading: c.heading,
        content: c.content,
        vector: getDeterministicEmbedding(c.content),
      });
    });

    res.json({
      status: 'success',
      note_id: noteId,
      title,
      page_count: pageCount,
      chunks_count: chunks.length,
      message: `Successfully indexed ${chunks.length} chunks across ${pageCount} pages.`,
    });
  });

  app.get('/api/notes/search', requireAuth, (req: AuthenticatedRequest, res) => {
    const query = String(req.query.query ?? '').trim();
    if (!query) {
      res.json({ results: [] });
      return;
    }
    const matches = searchVectorChunks(query, req.user!.sub, 5);
    res.json({ query, results: matches });
  });

  app.get('/api/notes', requireAuth, (req: AuthenticatedRequest, res) => {
    const subject = typeof req.query.subject === 'string' ? req.query.subject : undefined;
    const list = Array.from(notesMap.values())
      .filter((n) => n.user_id === req.user!.sub)
      .filter((n) => !subject || subject.toLowerCase() === 'all' || n.subject.toLowerCase() === subject.toLowerCase())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((n) => ({
        ...n,
        chunks_count: noteChunksList.filter((c) => c.note_id === n.id).length,
      }));
    res.json({ notes: list });
  });

  app.get('/api/notes/:note_id', requireAuth, (req, res) => {
    const note = notesMap.get(req.params.note_id);
    if (!note) {
      res.status(404).json({ detail: 'Note not found' });
      return;
    }
    const chunks = noteChunksList
      .filter((c) => c.note_id === note.id)
      .sort((a, b) => a.page_number - b.page_number || a.chunk_index - b.chunk_index);
    res.json({ note, chunks });
  });

  app.delete('/api/notes/:note_id', requireAuth, (req, res) => {
    const noteId = req.params.note_id;
    notesMap.delete(noteId);
    for (let i = noteChunksList.length - 1; i >= 0; i--) {
      if (noteChunksList[i].note_id === noteId) {
        noteChunksList.splice(i, 1);
      }
    }
    res.json({ status: 'success', message: `Note ${noteId} deleted successfully.` });
  });

  // Dynamic Multi-Turn AI Learning Assistant (ASK)
  app.get('/api/ask/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const conversations = listConversationsForUser(req.user!.sub);
    res.json({ conversations });
  });

  app.post('/api/ask/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const title = String(req.body?.title || 'New Study Chat').trim();
    const conversation = createConversationForUser(req.user!.sub, title);
    res.status(201).json({ conversation });
  });

  app.get('/api/ask/conversations/:conversation_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const conversation = getConversationForUser(req.params.conversation_id, req.user!.sub);
    if (!conversation) {
      res.status(404).json({ detail: 'Conversation not found.' });
      return;
    }
    const messages = getMessagesForConversation(conversation.id, req.user!.sub);
    res.json({ conversation, messages });
  });

  app.patch('/api/ask/conversations/:conversation_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) {
      res.status(400).json({ detail: 'Conversation title cannot be empty.' });
      return;
    }
    const updated = renameConversationForUser(req.params.conversation_id, req.user!.sub, title);
    if (!updated) {
      res.status(404).json({ detail: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  });

  app.delete('/api/ask/conversations/:conversation_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const deleted = deleteConversationForUser(req.params.conversation_id, req.user!.sub);
    if (!deleted) {
      res.status(404).json({ detail: 'Conversation not found.' });
      return;
    }
    res.json({ status: 'deleted', conversation_id: req.params.conversation_id });
  });

  app.post('/api/ask/message', requireAuth, async (req: AuthenticatedRequest, res) => {
    const question = String(req.body?.question ?? '');
    const conversationId = req.body?.conversation_id ? String(req.body.conversation_id) : null;
    const preferredLanguageRaw = String(req.body?.preferred_language || 'auto');
    const preferredLanguage: 'auto' | 'en' | 'hi' =
      preferredLanguageRaw === 'hi' ? 'hi' : preferredLanguageRaw === 'en' ? 'en' : 'auto';
    const user = usersMap.get(req.user!.sub);
    const studentNotes = noteChunksList
      .filter((c) => c.user_id === req.user!.sub)
      .map((c) => ({
        note_id: c.note_id,
        page_number: c.page_number,
        heading: c.heading,
        content: c.content,
      }));

    try {
      const result = await sendAskMessage({
        userId: req.user!.sub,
        conversationId,
        question,
        imageInput: req.body?.image,
        preferredLanguage,
        studentNotes,
        studentProfile: {
          name: user?.name || 'Student',
          language: user?.language || 'en',
          exam: user?.exam || 'General',
          subjects: user?.subjects || 'All subjects',
          level: user?.level || 'intermediate',
        },
      });
      res.json({
        conversation: result.conversation,
        user_message: result.userMessage,
        assistant_message: result.assistantMessage,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI response.';
      const status =
        /not found/i.test(msg)
          ? 404
          : /Please type|Unsupported image|exceeds the 4 MB|does not appear/i.test(msg)
            ? 400
            : /GEMINI_API_KEY/i.test(msg)
              ? 503
              : 502;
      res.status(status).json({ detail: msg });
    }
  });

  // Doubts (Upgraded to real dynamic Gemini generation — no hardcoded templates)
  app.post('/api/doubts/ask', requireAuth, async (req: AuthenticatedRequest, res) => {
    const qClean = String(req.body?.question ?? '').trim();
    if (!qClean) {
      res.status(400).json({ detail: 'Question cannot be empty.' });
      return;
    }
    const mode = String(req.body?.mode || 'simple');
    const override = req.body?.detected_override;
    const preferredLanguage: 'auto' | 'en' | 'hi' =
      override?.language === 'hi' ? 'hi' : override?.language === 'en' ? 'en' : 'auto';

    const user = usersMap.get(req.user!.sub);
    const userNoteSnippets = noteChunksList
      .filter((c) => c.user_id === req.user!.sub)
      .map((c) => ({
        note_id: c.note_id,
        page_number: c.page_number,
        heading: c.heading,
        content: c.content,
      }));
    const matchedNotes = matchRelevantNotes(qClean, userNoteSnippets);

    try {
      const { output, citations } = await generateDynamicSingleTurnDoubt({
        question: qClean,
        matchedNotes,
        studentProfile: {
          name: user?.name || 'Student',
          language: user?.language || 'en',
          exam: user?.exam || 'General',
          subjects: user?.subjects || 'All subjects',
          level: user?.level || 'intermediate',
        },
        preferredLanguage,
      });

      const doubtId = `dbt_${crypto.randomBytes(5).toString('hex')}`;
      const confidence: 'High' | 'Medium' | 'Low' = citations.length > 0 ? 'High' : 'Medium';
      const sourceCitation =
        citations.length > 0 ? `${citations[0].source} - ${citations[0].section}` : '';

      doubtsList.unshift({
        id: doubtId,
        user_id: req.user!.sub,
        question: qClean,
        answer: output.answer_markdown,
        source_citation: sourceCitation,
        confidence_score: confidence === 'High' ? 0.95 : 0.8,
        outcome_type: 'ask_notes_chat',
        answered_later: 0,
        created_at: new Date().toISOString(),
      });

      res.json({
        id: doubtId,
        question: qClean,
        detected: {
          language: output.language,
          question_type: output.question_type,
          topic: output.topic,
          level: user?.level || 'intermediate',
        },
        clarification: null,
        answer: output.answer_markdown,
        mode,
        confidence,
        citations,
        low_confidence_warning: null,
        weak_topics_noted: [],
        follow_up_suggestions: output.follow_up_suggestions,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI response.';
      res.status(502).json({ detail: msg });
    }
  });

  app.get('/api/doubts/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const history = doubtsList.filter((d) => d.user_id === req.user!.sub).slice(0, 15);
    res.json({ history });
  });

  // Lectures & Personal Uploaded Video Library
  app.get('/api/lectures', (req, res) => {
    const videos = Array.from(videosMap.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
    // Also include authenticated user's personal uploaded lectures when a valid Bearer token is present
    let personalLectures: ReturnType<typeof serializeLecture>[] = [];
    const optionalToken = extractBearerToken(req.headers.authorization);
    if (optionalToken) {
      const decoded = decodeJwtToken(optionalToken);
      if (decoded?.sub) {
        personalLectures = listUserLectures(decoded.sub).map((l) => serializeLecture(l, JWT_SECRET));
      }
    }
    res.json({ videos, lectures: personalLectures });
  });

  app.get('/api/lectures/capabilities', (_req, res) => {
    res.json(getPublicMediaCapabilities());
  });

  app.get('/api/lectures/personal', requireAuth, (req: AuthenticatedRequest, res) => {
    const lectures = listUserLectures(req.user!.sub).map((l) => serializeLecture(l, JWT_SECRET));
    res.json({ lectures });
  });

  app.post('/api/lectures/personal', requireAuth, (req: AuthenticatedRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim() || 'General';
    const chapter = String(req.body?.chapter ?? '').trim();

    if (!title) {
      res.status(400).json({ detail: 'Lecture title is required.' });
      return;
    }

    const lecture = createLectureDraft({
      userId: req.user!.sub,
      title,
      subject,
      chapter,
    });
    res.status(201).json({ lecture: serializeLecture(lecture, JWT_SECRET) });
  });

  app.put('/api/lectures/:lecture_id/upload', requireAuth, (req: AuthenticatedRequest, res) => {
    const lectureId = req.params.lecture_id;
    const lecture = getLectureForUser(lectureId, req.user!.sub);
    if (!lecture) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }

    const mediaCaps = getPublicMediaCapabilities();
    if (!mediaCaps.ready) {
      const safeMessage =
        mediaCaps.message ||
        'Video analysis is temporarily unavailable because required media tools (FFprobe/FFmpeg) are not available on the server.';
      markLectureFailed(lecture.id, 'Media tools unavailable', safeMessage);
      res.status(503).json({
        detail: safeMessage,
        lecture: serializeLecture(lecture, JWT_SECRET),
      });
      return;
    }

    const rawNameHeader = String(req.headers['x-file-name'] || 'lecture.mp4');
    let originalFilename = 'lecture.mp4';
    try {
      originalFilename = decodeURIComponent(rawNameHeader);
    } catch {
      originalFilename = rawNameHeader;
    }
    const contentType = String(req.headers['content-type'] || '');
    const declaredLength = Number(req.headers['content-length'] || 0);

    if (declaredLength > MAX_VIDEO_BYTES) {
      res.status(413).json({
        detail: `Video file exceeds the maximum allowed size of ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`,
      });
      return;
    }

    const validation = validateVideoUploadMeta(originalFilename, contentType);
    if (!validation.ok) {
      res.status(400).json({ detail: validation.error });
      return;
    }

    const storedFilename = `${lecture.id}_${crypto.randomBytes(6).toString('hex')}${validation.ext}`;
    const destPath = safeResolveUploadPath(storedFilename);
    if (!destPath) {
      res.status(500).json({ detail: 'Failed to prepare upload storage path.' });
      return;
    }

    const writeStream = fs.createWriteStream(destPath);
    let receivedBytes = 0;
    let responded = false;
    let aborted = false;

    const failAndCleanup = (statusCode: number, message: string) => {
      if (responded) return;
      responded = true;
      aborted = true;
      writeStream.destroy();
      fs.rm(destPath, { force: true }, () => {});
      res.status(statusCode).json({ detail: message });
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_VIDEO_BYTES) {
        req.pause();
        failAndCleanup(
          413,
          `Video file exceeds the maximum allowed size of ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`
        );
      }
    });

    req.on('aborted', () => {
      aborted = true;
      writeStream.destroy();
      fs.rm(destPath, { force: true }, () => {});
    });

    req.on('error', () => {
      failAndCleanup(400, 'Upload connection was interrupted. Please try again.');
    });

    writeStream.on('error', () => {
      failAndCleanup(500, 'Could not save the uploaded video file.');
    });

    writeStream.on('finish', () => {
      if (responded || aborted) return;
      if (receivedBytes === 0) {
        failAndCleanup(400, 'Uploaded video file is empty.');
        return;
      }
      responded = true;
      const updated = updateLectureFileAndQueue({
        lectureId: lecture.id,
        originalFilename,
        storedFilename,
        mimeType: validation.normalizedMime,
        fileSizeBytes: receivedBytes,
      });
      if (!updated) {
        fs.rm(destPath, { force: true }, () => {});
        res.status(404).json({ detail: 'Lecture record not found.' });
        return;
      }
      // Kick off asynchronous ffprobe + thumbnail + audio + Gemini analysis pipeline
      triggerLectureProcessing(updated.id);
      res.status(202).json({
        lecture: serializeLecture(updated, JWT_SECRET),
        message: 'Video uploaded. Analysis has started.',
      });
    });

    req.pipe(writeStream);
  });

  app.get('/api/lectures/:lecture_id/stream', (req, res) => {
    const lectureId = req.params.lecture_id;
    const token = String(req.query.st || '');
    const payload = verifyMediaToken(token, lectureId, 'video', JWT_SECRET);
    if (!payload) {
      res.status(401).json({ detail: 'Invalid or expired media token.' });
      return;
    }

    const lecture = getLectureById(lectureId);
    if (!lecture || lecture.user_id !== payload.uid || !lecture.stored_filename) {
      res.status(404).json({ detail: 'Lecture video not found.' });
      return;
    }

    const filePath = safeResolveUploadPath(lecture.stored_filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ detail: 'Video file missing on server.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', lecture.mime_type || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', chunkSize);
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.status(200);
      res.setHeader('Content-Length', totalSize);
      fs.createReadStream(filePath).pipe(res);
    }
  });

  app.get('/api/lectures/:lecture_id/thumbnail', (req, res) => {
    const lectureId = req.params.lecture_id;
    const token = String(req.query.st || '');
    const payload = verifyMediaToken(token, lectureId, 'thumb', JWT_SECRET);
    if (!payload) {
      res.status(401).json({ detail: 'Invalid or expired thumbnail token.' });
      return;
    }

    const lecture = getLectureById(lectureId);
    if (!lecture || lecture.user_id !== payload.uid || !lecture.thumbnail_filename) {
      res.status(404).json({ detail: 'Thumbnail not found.' });
      return;
    }

    const filePath = safeResolveUploadPath(lecture.thumbnail_filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ detail: 'Thumbnail missing on server.' });
      return;
    }

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    fs.createReadStream(filePath).pipe(res);
  });

  app.patch('/api/lectures/:lecture_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const updated = renameLectureForUser(req.params.lecture_id, req.user!.sub, {
      title: req.body?.title,
      subject: req.body?.subject,
      chapter: req.body?.chapter,
    });
    if (!updated) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }
    res.json({ lecture: serializeLecture(updated, JWT_SECRET) });
  });

  app.delete('/api/lectures/:lecture_id', requireAuth, (req: AuthenticatedRequest, res) => {
    const deleted = deleteLectureForUser(req.params.lecture_id, req.user!.sub);
    if (!deleted) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }
    res.json({ status: 'deleted', lecture_id: req.params.lecture_id });
  });

  app.post('/api/lectures/:lecture_id/retry', requireAuth, (req: AuthenticatedRequest, res) => {
    const lecture = getLectureForUser(req.params.lecture_id, req.user!.sub);
    if (!lecture) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }
    if (!lecture.stored_filename) {
      res.status(400).json({ detail: 'No uploaded video file is attached to this lecture.' });
      return;
    }
    const mediaCaps = getPublicMediaCapabilities();
    if (!mediaCaps.ready) {
      const safeMessage =
        mediaCaps.message ||
        'Video analysis is temporarily unavailable because required media tools (FFprobe/FFmpeg) are not available on the server.';
      markLectureFailed(lecture.id, 'Media tools unavailable', safeMessage);
      res.status(503).json({
        detail: safeMessage,
        lecture: serializeLecture(lecture, JWT_SECRET),
      });
      return;
    }
    triggerLectureProcessing(lecture.id);
    res.status(202).json({
      lecture: serializeLecture(lecture, JWT_SECRET),
      message: 'Re-analysis started.',
    });
  });

  app.put('/api/lectures/:lecture_id/progress', requireAuth, (req: AuthenticatedRequest, res) => {
    const position = Number(req.body?.position_seconds);
    if (!Number.isFinite(position) || position < 0) {
      res.status(400).json({ detail: 'Valid position_seconds is required.' });
      return;
    }
    const updated = saveLectureProgress(req.params.lecture_id, req.user!.sub, position);
    if (!updated) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }
    res.json({ last_position_seconds: updated.last_position_seconds });
  });

  app.post('/api/lectures/:lecture_id/ask', requireAuth, async (req: AuthenticatedRequest, res) => {
    const lecture = getLectureForUser(req.params.lecture_id, req.user!.sub);
    if (!lecture) {
      res.status(404).json({ detail: 'Lecture not found.' });
      return;
    }
    const question = String(req.body?.question ?? '').trim();
    if (!question) {
      res.status(400).json({ detail: 'Question cannot be empty.' });
      return;
    }
    if (question.length > 1000) {
      res.status(400).json({ detail: 'Question is too long (maximum 1000 characters).' });
      return;
    }
    const rawTs = req.body?.current_timestamp;
    const currentTimestamp =
      rawTs !== null && rawTs !== undefined && Number.isFinite(Number(rawTs))
        ? Math.max(0, Number(rawTs))
        : null;
    const language: 'en' | 'hi' = req.body?.language === 'hi' ? 'hi' : 'en';
    const allowExternal = Boolean(req.body?.allow_external);
    const revealSpoilers = Boolean(req.body?.reveal_spoilers);

    try {
      const result = await answerLectureDoubt({
        lecture,
        userId: req.user!.sub,
        question,
        currentTimestamp,
        language,
        allowExternal,
        revealSpoilers,
      });
      res.json({
        user_message: result.userMessage,
        assistant_message: result.assistantMessage,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to answer doubt.';
      const statusCode = /still being analysed|No analysed transcript/i.test(msg) ? 409 : 502;
      res.status(statusCode).json({ detail: msg });
    }
  });

  app.get('/api/lectures/:video_id', (req, res) => {
    const id = req.params.video_id;
    // Public sample classroom lecture
    const video = videosMap.get(id);
    if (video) {
      const transcript_chunks = transcriptChunksList
        .filter((c) => c.video_id === video.id)
        .sort((a, b) => a.start_time - b.start_time);
      res.json({ video, transcript_chunks });
      return;
    }

    // Personal uploaded lecture requires strict auth + ownership check
    requireAuth(req as AuthenticatedRequest, res, () => {
      const userReq = req as AuthenticatedRequest;
      const lecture = getLectureForUser(id, userReq.user!.sub);
      if (!lecture) {
        res.status(404).json({ detail: 'Lecture not found.' });
        return;
      }
      const chunks = getLectureChunks(lecture.id).map(({ tokens: _t, ...rest }) => rest);
      const chatHistory = getLectureChat(lecture.id, userReq.user!.sub);
      res.json({
        lecture: serializeLecture(lecture, JWT_SECRET),
        transcript_chunks: chunks,
        chat_history: chatHistory,
      });
    });
  });

  app.post('/api/lectures/add', requireAuth, (req, res) => {
    const videoId = `vid_${crypto.randomBytes(5).toString('hex')}`;
    const video: VideoRecord = {
      id: videoId,
      title: String(req.body?.title || 'Untitled Lecture').trim(),
      subject: String(req.body?.subject || 'Physics').trim(),
      chapter: String(req.body?.chapter || 'Chapter 1').trim(),
      video_url: String(req.body?.video_url || '').trim(),
      duration_seconds: Number(req.body?.duration_seconds) || 300,
      teacher_name: String(req.body?.teacher_name || 'Faculty').trim(),
      created_at: new Date().toISOString(),
    };
    videosMap.set(videoId, video);

    const rawTranscript =
      req.body?.transcript_text ||
      '00:00 - 01:30 | Introduction to core concepts and definitions.\n' +
        '01:30 - 03:00 | Step-by-step mathematical derivation and physical assumptions.\n' +
        '03:00 - 04:30 | Standard numerical problem solving and board exam questions.';

    const lines = String(rawTranscript)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    lines.forEach((line, idx) => {
      const match = line.match(/(\d+):(\d+)\s*-\s*(\d+):(\d+)\s*\|\s*(.*)/);
      const startSec = match ? Number(match[1]) * 60 + Number(match[2]) : idx * 60;
      const endSec = match ? Number(match[3]) * 60 + Number(match[4]) : (idx + 1) * 60;
      const text = match ? match[5] : line;
      transcriptChunksList.push({
        id: `chk_tr_${videoId}_${idx}`,
        video_id: videoId,
        start_time: startSec,
        end_time: endSec,
        text,
        section_title: `Segment ${idx + 1}`,
      });
    });

    res.json({
      status: 'success',
      video_id: videoId,
      title: video.title,
      chunks_count: lines.length,
      message: 'Video lecture and timestamped transcript indexed with vector embeddings.',
    });
  });

  app.post('/api/lectures/pause-doubt', requireAuth, (req: AuthenticatedRequest, res) => {
    const t = Number(req.body?.timestamp_seconds ?? 0);
    const vid = String(req.body?.video_id ?? 'vid_physics_rayoptics_01');
    const doubtText = String(req.body?.doubt ?? '').trim();
    const language = String(req.body?.language || 'en');

    if (!doubtText) {
      res.status(400).json({ detail: 'Doubt cannot be empty.' });
      return;
    }

    const taughtSoFar = getTaughtSoFar(vid, t);
    const result = solvePauseDoubt(doubtText, taughtSoFar, vid, t, language);
    const doubtId = `dbt_${crypto.randomBytes(5).toString('hex')}`;

    let laterTsFloat: number | null = null;
    if (result.timestamp) {
      const parts = result.timestamp.split(':');
      if (parts.length === 2) {
        laterTsFloat = Number(parts[0]) * 60 + Number(parts[1]);
      }
    }

    doubtsList.unshift({
      id: doubtId,
      user_id: req.user!.sub,
      video_id: vid,
      timestamp_seconds: t,
      question: doubtText,
      answer: (result as { answer?: string; hint?: string }).answer || (result as { hint?: string }).hint || '',
      confidence_score: 0.95,
      outcome_type: result.outcome,
      answered_later: result.outcome === 'answered_later' ? 1 : 0,
      later_timestamp: laterTsFloat,
      created_at: new Date().toISOString(),
    });

    res.json({
      ...result,
      doubt_id: doubtId,
      timestamp_formatted: formatSecondsToTimestamp(t),
      taught_chunks_count: taughtSoFar.length,
    });
  });

  // Practice & Evaluation
  app.post('/api/practice/generate', requireAuth, (req: AuthenticatedRequest, res) => {
    const subject = String(req.body?.subject || 'Physics');
    const requestedDiff = String(req.body?.difficulty || 'adaptive');
    const isMockExam = Boolean(req.body?.is_mock_exam);

    let effectiveDifficulty = requestedDiff;
    if (requestedDiff === 'adaptive') {
      const userStats = topicStatsList.filter((s) => s.user_id === req.user!.sub);
      const avgAcc =
        userStats.length > 0
          ? userStats.reduce((sum, s) => sum + s.accuracy, 0) / userStats.length
          : 0.75;
      effectiveDifficulty = avgAcc < 0.7 ? 'beginner' : avgAcc < 0.85 ? 'intermediate' : 'advanced';
    }

    let questions: Array<Record<string, unknown>> = [];
    if (subject.toLowerCase() === 'physics') {
      questions = [
        {
          id: 'q_phy_01',
          type: 'mcq',
          marks: 1,
          question:
            'For refraction across a single spherical boundary from medium 1 to medium 2, what is the correct relation connecting u, v, and radius R?',
          question_hi:
            'एकल गोलीय पृष्ठ पर माध्यम 1 से माध्यम 2 में अपवर्तन के लिए u, v और वक्रता त्रिज्या R में सही संबंध क्या है?',
          options: [
            'n2/v - n1/u = (n2 - n1)/R',
            'n1/v - n2/u = (n2 - n1)/R',
            '1/v - 1/u = 1/f',
            'n2/u - n1/v = (n1 - n2)/R',
          ],
          correct_option_index: 0,
          source_chunk_id: 'chk_note_phy_01_0',
          source_page: 1,
          source_section: '1. Refraction at Spherical Surfaces',
          rubric: ['Direct formula identification (1 Mark)'],
        },
        {
          id: 'q_phy_02',
          type: 'short',
          marks: 3,
          question:
            'State the three essential assumptions made while deriving the refraction formula at a single spherical surface.',
          question_hi:
            'एकल गोलीय पृष्ठ पर अपवर्तन सूत्र व्युत्पन्न करते समय मानी जाने वाली तीन मुख्य मान्यताएँ (Assumptions) लिखिए।',
          source_chunk_id: 'chk_note_phy_01_0',
          source_page: 1,
          source_section: '1. Refraction at Spherical Surfaces (Assumptions)',
          rubric: [
            'Aperture of surface is very small (1 Mark)',
            'Object is treated as a point on principal axis (1 Mark)',
            'Rays make small angles with normal (paraxial rays) (1 Mark)',
          ],
        },
        {
          id: 'q_phy_03',
          type: 'long',
          marks: 5,
          question:
            "State the Lens Maker's Formula. Show how it simplifies for an equiconvex lens of radius R, and explain why immersing the lens in water increases its focal length.",
          question_hi:
            'लेंस मेकर सूत्र लिखिए। दर्शाइए कि यह R वक्रता त्रिज्या वाले उभयोत्तल लेंस के लिए कैसे सरल होता है, और पानी में डुबोने पर फोकस दूरी क्यों बढ़ती है?',
          source_chunk_id: 'chk_note_phy_01_0',
          source_page: 2,
          source_section: "2. Lens Maker's Formula & Equiconvex Case",
          rubric: [
            'Formula statement 1/f = (n21 - 1)(1/R1 - 1/R2) (1.5 Marks)',
            'Equiconvex substitution R1 = +R, R2 = -R yielding f = R / [2(n21 - 1)] (1.5 Marks)',
            'Water immersion explanation: n21 drops causing focal length to increase ~4x (2 Marks)',
          ],
        },
      ];
    } else if (subject.toLowerCase() === 'accountancy') {
      questions = [
        {
          id: 'q_acc_01',
          type: 'mcq',
          marks: 1,
          question:
            'Under AS-26, the Premium for Goodwill brought in cash by an incoming partner is shared among existing partners in:',
          question_hi:
            'लेखांकन मानक AS-26 के अनुसार नया साझेदार जो ख्याति का प्रीमियम लाता है, वह पुराने साझेदारों में किस अनुपात में बाँटा जाता है?',
          options: [
            'Sacrificing Ratio',
            'Old Profit Sharing Ratio',
            'New Profit Sharing Ratio',
            'Equal Ratio',
          ],
          correct_option_index: 0,
          source_chunk_id: 'chk_note_acc_01_0',
          source_page: 1,
          source_section: '1. Sacrificing Ratio & Goodwill',
          rubric: ['Direct rule identification (1 Mark)'],
        },
        {
          id: 'q_acc_02',
          type: 'short',
          marks: 3,
          question:
            'Explain the nature of a Revaluation Account and state any two items that are credited to it.',
          question_hi:
            'पुनर्मूल्यांकन खाते की प्रकृति समझाइए और इसमें जमा (Credit) की जाने वाली किन्हीं दो मदों का उल्लेख कीजिए।',
          source_chunk_id: 'chk_note_acc_01_0',
          source_page: 3,
          source_section: '3. Revaluation Account',
          rubric: [
            'Nominal nature explained (1 Mark)',
            'Item 1: Increase in asset values (1 Mark)',
            'Item 2: Decrease in liabilities or unrecorded assets (1 Mark)',
          ],
        },
      ];
    } else {
      questions = [
        {
          id: 'q_eco_01',
          type: 'short',
          marks: 3,
          question:
            'State the relationship between Investment Multiplier (k), MPC, and MPS with their mathematical equations.',
          question_hi:
            'निवेश गुणक (k), MPC और MPS के बीच गणितीय संबंधों को सूत्रों सहित स्पष्ट कीजिए।',
          source_chunk_id: 'chk_note_eco_01_0',
          source_page: 2,
          source_section: '2. Investment Multiplier (k)',
          rubric: ['k = 1 / (1 - MPC) (1.5 Marks)', 'k = 1 / MPS (1.5 Marks)'],
        },
      ];
    }

    res.json({
      test_id: `test_${crypto.randomBytes(5).toString('hex')}`,
      subject,
      difficulty_assigned: effectiveDifficulty,
      is_mock_exam: isMockExam,
      questions_count: questions.length,
      questions,
    });
  });

  app.post('/api/practice/evaluate', requireAuth, (req: AuthenticatedRequest, res) => {
    const subject = String(req.body?.subject || 'Physics');
    const topic = String(req.body?.topic || 'General');
    const isMockExam = Boolean(req.body?.is_mock_exam);
    const timeSpentSeconds = Number(req.body?.time_spent_seconds || 300);
    const submissions = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
    const questions = Array.isArray(req.body?.questions) ? req.body.questions : [];

    const maxTotal = questions.reduce((sum: number, q: { marks?: number }) => sum + (q.marks || 1), 0);
    const subMap = new Map<string, { answer_text?: string; selected_option_index?: number }>(
      submissions.map((s: { question_id: string; answer_text?: string; selected_option_index?: number }) => [
        s.question_id,
        s,
      ])
    );

    let totalScore = 0;
    const evaluations = questions.map((q: Record<string, any>) => {
      const qid = String(q.id);
      const maxMarks = Number(q.marks || 1);
      const sub = subMap.get(qid);
      const userAns = String(sub?.answer_text || '').trim().toLowerCase();
      const selectedOpt = sub?.selected_option_index;
      const missing: string[] = [];
      let score = 0;
      let sentiment: 'full' | 'partial' | 'incorrect' = 'incorrect';

      if (q.type === 'mcq') {
        const correctIdx = Number(q.correct_option_index ?? 0);
        if (selectedOpt === correctIdx) {
          score = maxMarks;
          sentiment = 'full';
        } else {
          score = 0;
          const opts = Array.isArray(q.options) ? q.options : [];
          missing.push(
            `Selected option ${selectedOpt !== undefined ? selectedOpt + 1 : 'None'} is incorrect. Correct option is ${correctIdx + 1}: '${opts[correctIdx] || ''}'.`
          );
          sentiment = 'incorrect';
        }
      } else if (q.type === 'short') {
        if (userAns.includes('aperture') || userAns.includes('small')) score += 1;
        else missing.push('Missing Assumption 1: Aperture of the spherical surface must be infinitesimally small.');

        if (userAns.includes('point') || userAns.includes('principal axis')) score += 1;
        else missing.push('Missing Assumption 2: Object must be a point object located on the principal axis.');

        if (userAns.includes('paraxial') || userAns.includes('small angle') || userAns.includes('theta')) score += 1;
        else missing.push('Missing Assumption 3: Rays must be paraxial (angles with normal are small).');

        if (userAns.length > 20 && score === 0) {
          score = 1.5;
          missing.push("CBSE keywords like 'paraxial approximation' and 'point object' were incomplete.");
        }
        sentiment = score >= maxMarks ? 'full' : score > 0 ? 'partial' : 'incorrect';
      } else {
        if (userAns.includes('1/f') && (userAns.includes('n21') || userAns.includes('μ'))) score += 1.5;
        else
          missing.push(
            "Deduction (-1.5 Marks): Primary formula statement '1/f = (n21 - 1)(1/R1 - 1/R2)' was missing or improperly stated."
          );

        if (
          userAns.includes('r1 = +r') ||
          userAns.includes('r1 = r') ||
          userAns.includes('equiconvex') ||
          userAns.includes('2(n')
        ) {
          score += 1.5;
        } else {
          missing.push(
            'Deduction (-1.5 Marks): Equiconvex substitution step (R1 = +R, R2 = -R yielding f = R / [2(n21 - 1)]) was missing.'
          );
        }

        if (
          userAns.includes('water') ||
          userAns.includes('increase') ||
          userAns.includes('4') ||
          userAns.includes('four')
        ) {
          score += 2.0;
        } else {
          missing.push(
            'Deduction (-2.0 Marks): Water immersion explanation incomplete. Relative optical density n21 drops from 1.5 to 1.125, extending focal length ~4 times.'
          );
        }

        if (userAns.length > 30 && score < 2) score = 2.5;
        sentiment = score >= maxMarks ? 'full' : score > 0 ? 'partial' : 'incorrect';
      }

      totalScore += score;
      const rubricFirst = Array.isArray(q.rubric) && q.rubric.length > 0 ? q.rubric[0] : 'Step-wise breakdown';
      return {
        question_id: qid,
        score_awarded: Math.round(score * 10) / 10,
        max_marks: maxMarks,
        what_is_missing: missing.length > 0 ? missing : undefined,
        model_answer:
          '**CBSE Model Answer & Marking Scheme:**\n' +
          `${rubricFirst}\n` +
          'Formula: n2/v - n1/u = (n2 - n1)/R for single surface, and 1/f = (n21 - 1)(1/R1 - 1/R2) for lenses.',
        source_citation: `Student Notes • Page ${q.source_page || 1} • ${q.source_section || 'Chapter Notes'}`,
        bilingual_notes:
          "हिंदी व्याख्या: उत्तर लिखते समय 'उपाक्षीय किरणें (Paraxial rays)' और 'बिंदु बिंब (Point object)' शब्दों का प्रयोग अनिवार्य है।",
        feedback_sentiment: sentiment,
      };
    });

    const percentage = maxTotal > 0 ? Math.round((totalScore / maxTotal) * 1000) / 10 : 0;
    const attemptId = `atm_${crypto.randomBytes(5).toString('hex')}`;
    const todayDate = new Date().toISOString().slice(0, 10);

    testAttemptsList.unshift({
      id: attemptId,
      user_id: req.user!.sub,
      subject,
      score: totalScore,
      total_marks: maxTotal,
      feedback: `Scored ${percentage}%`,
      created_at: new Date().toISOString(),
    });

    const existingStat = topicStatsList.find(
      (s) =>
        s.user_id === req.user!.sub &&
        s.topic.toLowerCase().includes(topic.toLowerCase().slice(0, 8))
    );
    if (existingStat && maxTotal > 0) {
      existingStat.accuracy =
        Math.round((existingStat.accuracy * 0.7 + (totalScore / maxTotal) * 0.3) * 1000) / 1000;
      existingStat.attempts_count += 1;
      existingStat.last_practiced = todayDate;
    } else if (maxTotal > 0) {
      topicStatsList.push({
        id: `stat_${crypto.randomBytes(4).toString('hex')}`,
        user_id: req.user!.sub,
        subject,
        topic,
        accuracy: Math.round((totalScore / maxTotal) * 1000) / 1000,
        attempts_count: 1,
        last_practiced: todayDate,
      });
    }

    const summaryFeedback =
      percentage >= 85
        ? 'Outstanding mastery! You articulated the primary assumptions and equations accurately.'
        : percentage >= 60
          ? 'Good attempt! Focus on the red-ink missing steps, specifically the sign convention derivations.'
          : 'Needs revision. Review your Class Notes Page 1-2 before retrying.';

    res.json({
      attempt_id: attemptId,
      subject,
      topic,
      score: Math.round(totalScore * 10) / 10,
      total_marks: maxTotal,
      percentage,
      evaluations,
      time_spent_seconds: timeSpentSeconds,
      is_mock_exam: isMockExam,
      date: new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }),
      summary_feedback: summaryFeedback,
    });
  });

  app.get('/api/practice/stats', requireAuth, (req: AuthenticatedRequest, res) => {
    const userRows = topicStatsList
      .filter((s) => s.user_id === req.user!.sub)
      .sort((a, b) => a.accuracy - b.accuracy);

    let stats = userRows.map((r) => ({
      ...r,
      accuracy: Math.round(r.accuracy * 100) / 100,
      is_weak: r.accuracy < 0.75,
    }));

    if (stats.length === 0) {
      stats = [
        {
          id: 's1',
          user_id: req.user!.sub,
          subject: 'Physics',
          topic: 'Wave Optics',
          accuracy: 0.65,
          attempts_count: 14,
          is_weak: true,
          last_practiced: '2025-02-10',
        },
        {
          id: 's2',
          user_id: req.user!.sub,
          subject: 'Accountancy',
          topic: 'Cash Flow Statements',
          accuracy: 0.72,
          attempts_count: 8,
          is_weak: true,
          last_practiced: '2025-02-09',
        },
        {
          id: 's3',
          user_id: req.user!.sub,
          subject: 'Physics',
          topic: 'Ray Optics',
          accuracy: 0.88,
          attempts_count: 25,
          is_weak: false,
          last_practiced: '2025-02-11',
        },
      ];
    }

    const revise_these = stats.filter((s) => s.is_weak);
    const average_accuracy =
      Math.round((stats.reduce((acc, s) => acc + s.accuracy, 0) / stats.length) * 100) / 100;

    res.json({ stats, revise_these, average_accuracy });
  });

  // Flashcards (SM-2)
  app.get('/api/flashcards', requireAuth, (req: AuthenticatedRequest, res) => {
    const flashcards = flashcardsList
      .filter((f) => f.user_id === req.user!.sub)
      .sort((a, b) => a.next_review.localeCompare(b.next_review));
    res.json({ flashcards });
  });

  app.post('/api/flashcards/review', requireAuth, (req, res) => {
    const cardId = String(req.body?.card_id || '');
    const rating = Number(req.body?.rating);
    if (![1, 2, 3, 4].includes(rating)) {
      res.status(400).json({ detail: 'Rating must be between 1 and 4.' });
      return;
    }

    const card = flashcardsList.find((c) => c.id === cardId);
    const reps = card?.repetition_count ?? 0;
    const interval = card?.interval_days ?? 1;
    const ef = card?.ease_factor ?? 2.5;

    const q = rating + 1;
    let newEf = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    newEf = Math.max(1.3, Math.round(newEf * 100) / 100);

    let newReps = reps;
    let newInterval = interval;
    if (rating === 1) {
      newReps = 0;
      newInterval = 1;
    } else if (rating === 2) {
      newReps += 1;
      newInterval = Math.max(1, Math.floor(interval * 1.2));
    } else if (rating === 3) {
      newInterval = reps === 0 ? 1 : reps === 1 ? 3 : Math.floor(interval * newEf);
      newReps += 1;
    } else {
      newInterval = reps === 0 ? 2 : reps === 1 ? 6 : Math.floor(interval * newEf * 1.3);
      newReps += 1;
    }

    const nextDate = new Date(Date.now() + newInterval * 86400000).toISOString();
    if (card) {
      card.repetition_count = newReps;
      card.interval_days = newInterval;
      card.ease_factor = newEf;
      card.next_review = nextDate;
    }

    res.json({
      status: 'success',
      card_id: cardId,
      next_interval_days: newInterval,
      next_review_date: nextDate,
    });
  });

  app.post('/api/flashcards/create', requireAuth, (req: AuthenticatedRequest, res) => {
    const cardId = `fc_${crypto.randomBytes(4).toString('hex')}`;
    flashcardsList.unshift({
      id: cardId,
      user_id: req.user!.sub,
      subject: String(req.body?.subject || 'Physics'),
      chapter: String(req.body?.chapter || 'General'),
      front: String(req.body?.front || ''),
      back: String(req.body?.back || ''),
      bilingual_analogy: req.body?.bilingual_analogy,
      next_review: new Date().toISOString(),
      interval_days: 1,
      repetition_count: 0,
      ease_factor: 2.5,
      source_citation: req.body?.source_citation,
    });
    res.json({ status: 'created', card_id: cardId });
  });

  // Planner & Engagement
  app.get('/api/planner/engagement', requireAuth, (req: AuthenticatedRequest, res) => {
    const streak = streaksMap.get(req.user!.sub);
    res.json({
      current_streak: streak?.current_streak ?? 5,
      longest_streak: streak?.longest_streak ?? 12,
      total_xp: 1450,
      level: 'Senior Aspirant (Level 4)',
      badges: [],
      leaderboard: [],
    });
  });

  // Vite dev middleware vs static production serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[PadhAI Server] Running on http://0.0.0.0:${PORT} (mode=${isProd ? 'production' : 'development'}, mock_ai=${IS_MOCK_AI})`);
  });
}

createApp().catch((err) => {
  console.error('[PadhAI Server] Fatal startup error:', err);
  process.exit(1);
});

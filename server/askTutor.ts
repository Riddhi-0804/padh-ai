import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const ASK_STORE_FILE = path.join(DATA_DIR, 'ask_conversations.json');

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_HISTORY_MESSAGES = 14;

export interface AskCitation {
  source: string;
  section: string;
  exact_snippet?: string;
}

export interface AskDetectedIntent {
  language: 'en' | 'hi';
  question_type: string;
  topic: string;
}

export interface AskConversationRecord {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface AskMessageRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  image_data_url?: string | null;
  detected_intent?: AskDetectedIntent;
  follow_up_suggestions?: string[];
  citations?: AskCitation[];
  created_at: string;
}

interface AskStore {
  conversations: AskConversationRecord[];
  messages: AskMessageRecord[];
}

export interface NoteContextSnippet {
  note_id: string;
  page_number: number;
  heading: string;
  content: string;
}

export interface StudentProfileContext {
  name: string;
  language: 'en' | 'hi';
  exam: string;
  subjects: string;
  level: string;
}

export interface AskImageInput {
  mime_type: string;
  base64: string;
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

let askStore: AskStore = {
  conversations: [],
  messages: [],
};

// ---------------------------------------------------------------------------
// Persistent Store Helpers
// ---------------------------------------------------------------------------
export function initAskStorage(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(ASK_STORE_FILE)) {
    try {
      const raw = fs.readFileSync(ASK_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AskStore>;
      askStore = {
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch (err) {
      console.error('[AskTutor] Failed to load conversation store:', err);
      askStore = { conversations: [], messages: [] };
    }
  } else {
    saveAskStore();
  }
}

function saveAskStore(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${ASK_STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(askStore, null, 2), 'utf8');
  fs.renameSync(tmpFile, ASK_STORE_FILE);
}

// ---------------------------------------------------------------------------
// Conversation CRUD (Strictly Scoped to Authenticated userId)
// ---------------------------------------------------------------------------
export function listConversationsForUser(userId: string): AskConversationRecord[] {
  return askStore.conversations
    .filter((c) => c.user_id === userId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function getConversationForUser(
  conversationId: string,
  userId: string
): AskConversationRecord | undefined {
  return askStore.conversations.find((c) => c.id === conversationId && c.user_id === userId);
}

export function getMessagesForConversation(
  conversationId: string,
  userId: string
): AskMessageRecord[] {
  return askStore.messages
    .filter((m) => m.conversation_id === conversationId && m.user_id === userId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function createConversationForUser(
  userId: string,
  title: string = 'New Study Chat'
): AskConversationRecord {
  const now = new Date().toISOString();
  const conv: AskConversationRecord = {
    id: `conv_${crypto.randomBytes(6).toString('hex')}`,
    user_id: userId,
    title: title.trim().slice(0, 120) || 'New Study Chat',
    created_at: now,
    updated_at: now,
    message_count: 0,
  };
  askStore.conversations.unshift(conv);
  saveAskStore();
  return conv;
}

export function renameConversationForUser(
  conversationId: string,
  userId: string,
  title: string
): AskConversationRecord | null {
  const conv = getConversationForUser(conversationId, userId);
  if (!conv) return null;
  const clean = title.trim().slice(0, 120);
  if (!clean) return null;
  conv.title = clean;
  conv.updated_at = new Date().toISOString();
  saveAskStore();
  return conv;
}

export function deleteConversationForUser(conversationId: string, userId: string): boolean {
  const idx = askStore.conversations.findIndex(
    (c) => c.id === conversationId && c.user_id === userId
  );
  if (idx === -1) return false;
  askStore.conversations.splice(idx, 1);
  askStore.messages = askStore.messages.filter(
    (m) => !(m.conversation_id === conversationId && m.user_id === userId)
  );
  saveAskStore();
  return true;
}

// ---------------------------------------------------------------------------
// Image Validation
// ---------------------------------------------------------------------------
export function validateAttachedImage(input: unknown): {
  ok: boolean;
  image: AskImageInput | null;
  dataUrl: string | null;
  error?: string;
} {
  if (!input || typeof input !== 'object') {
    return { ok: true, image: null, dataUrl: null };
  }
  const obj = input as Record<string, unknown>;
  const mime = String(obj.mime_type || '').trim().toLowerCase();
  const rawBase64 = String(obj.base64 || '').trim();
  if (!rawBase64) {
    return { ok: true, image: null, dataUrl: null };
  }
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    return {
      ok: false,
      image: null,
      dataUrl: null,
      error: 'Unsupported image format. Please attach a JPEG, PNG, or WebP image.',
    };
  }
  // Strip optional data URI prefix if passed
  const cleanedBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  const estimatedBytes = Math.floor((cleanedBase64.length * 3) / 4);
  if (estimatedBytes > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      image: null,
      dataUrl: null,
      error: 'Image exceeds the 4 MB limit. Please upload a smaller image.',
    };
  }
  // Quick magic-byte sanity verification
  const header = Buffer.from(cleanedBase64.slice(0, 24), 'base64');
  const isJpeg = header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng =
    header.length >= 4 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
  const isWebp =
    header.length >= 12 &&
    header.slice(0, 4).toString('ascii') === 'RIFF' &&
    header.slice(8, 12).toString('ascii') === 'WEBP';

  if ((mime === 'image/jpeg' && !isJpeg) || (mime === 'image/png' && !isPng) || (mime === 'image/webp' && !isWebp)) {
    return {
      ok: false,
      image: null,
      dataUrl: null,
      error: 'The attached file does not appear to be a valid JPEG, PNG, or WebP image.',
    };
  }

  return {
    ok: true,
    image: { mime_type: mime, base64: cleanedBase64 },
    dataUrl: `data:${mime};base64,${cleanedBase64}`,
  };
}

// ---------------------------------------------------------------------------
// JSON & Error Helpers
// ---------------------------------------------------------------------------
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

function sanitizeAiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
  if (/API[_\s-]?KEY|PERMISSION_DENIED|UNAUTHENTICATED|401|403/i.test(msg)) {
    return 'AI service authentication failed. Please check the server GEMINI_API_KEY configuration.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return 'AI service rate limit reached. Please wait a moment and try again.';
  }
  return msg.slice(0, 220);
}

// ---------------------------------------------------------------------------
// Lexical Note Relevance Matcher (avoid polluting unrelated questions!)
// ---------------------------------------------------------------------------
const STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'with',
  'by', 'from', 'as', 'that', 'this', 'it', 'be', 'are', 'was', 'were', 'been', 'have', 'has',
  'what', 'why', 'how', 'when', 'where', 'can', 'could', 'would', 'should', 'explain', 'tell',
  'give', 'show', 'write', 'solve', 'step', 'simple', 'words', 'language', 'me', 'my', 'please',
  'difference', 'between', 'two', 'concept', 'concepts', 'formula', 'equation', 'example',
]);

export function matchRelevantNotes(
  question: string,
  allNotes: NoteContextSnippet[]
): NoteContextSnippet[] {
  if (!question || allNotes.length === 0) return [];
  const qTokens = Array.from(
    new Set(
      question
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !STOPWORDS.has(t))
    )
  );
  if (qTokens.length === 0) return [];

  const scored = allNotes
    .map((n) => {
      const hay = `${n.heading} ${n.content}`.toLowerCase();
      let hits = 0;
      for (const t of qTokens) {
        if (hay.includes(t)) hits += 1;
      }
      return { note: n, hits };
    })
    .filter((x) => x.hits >= 2 || (qTokens.length === 1 && x.hits === 1))
    .sort((a, b) => b.hits - a.hits);

  return scored.slice(0, 2).map((x) => x.note);
}

// ---------------------------------------------------------------------------
// Dynamic Multi-Turn AI Tutor Generation (Real Gemini API — Zero Templates)
// ---------------------------------------------------------------------------
export interface TutorStructuredOutput {
  answer_markdown: string;
  topic: string;
  question_type: string;
  language: 'en' | 'hi';
  suggested_title: string;
  follow_up_suggestions: string[];
  used_notes: boolean;
}

const TUTOR_SYSTEM_INSTRUCTION = `You are PadhAI, a warm, intelligent personal academic tutor. You help students genuinely understand any study topic — physics, chemistry, biology, mathematics, commerce, economics, history, literature, programming, and more — in clear, natural language.

CORE TEACHING PRINCIPLES:
1. Understand the student's actual intent and adapt your format naturally (NEVER use one rigid template):
   - Definition → give a crisp, clear definition + 1 short intuitive line.
   - Concept explanation → direct explanation in simple words, defining unfamiliar terms, with a concrete analogy/example only when helpful.
   - Step-by-step derivation → logical numbered steps explaining WHY each step follows from the previous one.
   - Numerical problem → clearly show Given, Formula, Substitution, Calculation, and Final Answer with units.
   - Comparison → use a concise Markdown comparison table + brief takeaway.
   - Code / programming → use syntax-tagged fenced code blocks (\`\`\`python, \`\`\`js, \`\`\`cpp, etc.), explain key lines, and provide corrected code when asked.
   - Confused / "explain again" / "simpler" follow-up → DO NOT repeat your earlier wording; explain from a fresh angle or everyday analogy.
   - Unclear or ambiguous question (e.g., "derive the equation" with no equation in conversation history) → politely ask ONE concise clarifying question instead of guessing.
   - Uncertain factual detail → explicitly state uncertainty rather than inventing facts.
2. Start directly with the answer. Do NOT repeat the student's question back as an opener.
3. Keep answers right-sized: brief when a short answer is enough, detailed when solving a derivation or numerical.
4. Math & formatting:
   - Write ALL mathematical expressions using standard LaTeX delimiters: $...$ for inline math (e.g. $v = u + at$, $\\frac{1}{f} = (\\mu - 1)(\\frac{1}{R_1} - \\frac{1}{R_2})$, $\\theta$, $x^2$) and $$...$$ on separate lines for displayed equations or derivation steps.
   - Never leave naked LaTeX commands outside $...$ or $$...$$.
   - Use standard Markdown headings (###), bold key terms, bullet lists, numbered steps, and tables only when they make the explanation clearer.
5. Language matching:
   - Reply in Hindi (clear Devanagari with English technical terms in brackets where helpful) when the student writes in Hindi/Hinglish or requests Hindi.
   - Reply in clear English when the student writes in English.
6. Contextual follow-up suggestions:
   - Generate 3 short, specific next-step prompts tailored strictly to THIS exact answer (e.g., after explaining a formula → "Show me a solved numerical using this formula"; after explaining a concept → "Give me an everyday analogy"; after solving a numerical → "Give me a similar practice problem").
   - Never output a generic identical list.
7. If an image is attached (textbook photo, handwritten problem, circuit diagram, math expression, or code screenshot), read and analyze it carefully and answer the actual question shown.
8. If personal student notes are provided AND genuinely relevant to the question, weave them in naturally and set used_notes to true. Otherwise ignore them and set used_notes to false.`;

async function callGeminiTutor(params: {
  question: string;
  history: AskMessageRecord[];
  image: AskImageInput | null;
  matchedNotes: NoteContextSnippet[];
  studentProfile: StudentProfileContext;
  preferredLanguage: 'auto' | 'en' | 'hi';
  isFirstTurn: boolean;
}): Promise<TutorStructuredOutput> {
  if (!GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in server secrets to enable dynamic AI answers.'
    );
  }

  const historyText =
    params.history.length > 0
      ? params.history
          .slice(-MAX_HISTORY_MESSAGES)
          .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content.slice(0, 1800)}`)
          .join('\n\n')
      : 'None (this is the start of the conversation).';

  const notesText =
    params.matchedNotes.length > 0
      ? params.matchedNotes
          .map((n) => `[Note Page ${n.page_number} — ${n.heading}]: ${n.content}`)
          .join('\n')
      : 'No matching uploaded notes for this query.';

  const langHint =
    params.preferredLanguage === 'hi'
      ? 'Preferred response language: Hindi (Devanagari, keeping formulas and technical symbols readable).'
      : params.preferredLanguage === 'en'
        ? 'Preferred response language: English.'
        : 'Language: Match the student’s message language automatically (Hindi/Hinglish → Hindi; English → English).';

  const contextPrompt = `Student profile: ${params.studentProfile.exam || 'General'} • Level: ${params.studentProfile.level || 'intermediate'} • Subjects: ${params.studentProfile.subjects || 'All subjects'}
${langHint}

Relevant notes from student's notebook (use ONLY if genuinely relevant; set used_notes accordingly):
${notesText}

Conversation so far (maintain full continuity for follow-ups, pronouns like "this formula", "it", "the first part", "explain differently"):
${historyText}

Current student message:
${params.question || (params.image ? 'Please inspect the attached image, identify the problem or concept, and explain it clearly.' : '')}

${params.isFirstTurn ? 'Provide a concise 3–6 word suggested_title summarizing the conversation topic.' : 'Keep suggested_title short (3–6 words).'} `;

  const inputParts: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (params.image) {
    inputParts.push({
      type: 'image',
      mime_type: params.image.mime_type,
      data: params.image.base64,
    });
  }
  inputParts.push({
    type: 'text',
    text: contextPrompt,
  });

  const res = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: TUTOR_SYSTEM_INSTRUCTION,
    input: inputParts,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          answer_markdown: { type: 'string' },
          topic: { type: 'string' },
          question_type: {
            type: 'string',
            enum: [
              'concept',
              'derivation',
              'numerical',
              'formula',
              'comparison',
              'definition',
              'example',
              'clarification',
              'summary',
              'revision',
              'follow_up',
              'code',
            ],
          },
          language: { type: 'string', enum: ['en', 'hi'] },
          suggested_title: { type: 'string' },
          follow_up_suggestions: {
            type: 'array',
            items: { type: 'string' },
          },
          used_notes: { type: 'boolean' },
        },
        required: [
          'answer_markdown',
          'topic',
          'question_type',
          'language',
          'suggested_title',
          'follow_up_suggestions',
          'used_notes',
        ],
      },
    },
    store: false,
  });

  const parsed = extractJsonObject<Partial<TutorStructuredOutput>>(res.output_text);
  if (parsed && typeof parsed.answer_markdown === 'string' && parsed.answer_markdown.trim()) {
    return {
      answer_markdown: parsed.answer_markdown.trim(),
      topic: String(parsed.topic || 'Study Question').trim().slice(0, 80),
      question_type: String(parsed.question_type || 'concept').trim(),
      language: parsed.language === 'hi' ? 'hi' : 'en',
      suggested_title: String(parsed.suggested_title || '').trim().slice(0, 80),
      follow_up_suggestions: Array.isArray(parsed.follow_up_suggestions)
        ? parsed.follow_up_suggestions.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
        : [],
      used_notes: Boolean(parsed.used_notes && params.matchedNotes.length > 0),
    };
  }

  // If the model returned valid plain markdown instead of JSON wrapper, preserve it cleanly
  const fallbackText = (res.output_text || '').trim();
  if (fallbackText) {
    return {
      answer_markdown: fallbackText,
      topic: 'Study Question',
      question_type: 'concept',
      language: /[\u0900-\u097F]/.test(fallbackText) ? 'hi' : 'en',
      suggested_title: '',
      follow_up_suggestions: [],
      used_notes: false,
    };
  }

  throw new Error('The AI tutor returned an empty response. Please try asking again.');
}

// ---------------------------------------------------------------------------
// Public Orchestrator: Send Message in a Conversation
// ---------------------------------------------------------------------------
export async function sendAskMessage(params: {
  userId: string;
  conversationId?: string | null;
  question: string;
  imageInput?: unknown;
  preferredLanguage?: 'auto' | 'en' | 'hi';
  studentNotes: NoteContextSnippet[];
  studentProfile: StudentProfileContext;
}): Promise<{
  conversation: AskConversationRecord;
  userMessage: AskMessageRecord;
  assistantMessage: AskMessageRecord;
}> {
  const cleanQuestion = params.question.trim().slice(0, 3000);
  const imgValidation = validateAttachedImage(params.imageInput);
  if (!imgValidation.ok) {
    throw new Error(imgValidation.error || 'Invalid attached image.');
  }
  if (!cleanQuestion && !imgValidation.image) {
    throw new Error('Please type a question or attach an image to ask.');
  }

  let existingConv: AskConversationRecord | undefined;
  if (params.conversationId) {
    existingConv = getConversationForUser(params.conversationId, params.userId);
    if (!existingConv) {
      throw new Error('Conversation not found.');
    }
  }

  const history = existingConv ? getMessagesForConversation(existingConv.id, params.userId) : [];
  const isFirstTurn = history.length === 0;
  const matchedNotes = matchRelevantNotes(cleanQuestion, params.studentNotes);

  // Run real Gemini call BEFORE creating/committing conversation & messages so errors leave no orphans
  let result: TutorStructuredOutput;
  try {
    result = await callGeminiTutor({
      question: cleanQuestion,
      history,
      image: imgValidation.image,
      matchedNotes,
      studentProfile: params.studentProfile,
      preferredLanguage: params.preferredLanguage || 'auto',
      isFirstTurn,
    });
  } catch (err) {
    throw new Error(sanitizeAiError(err));
  }

  const conv =
    existingConv ||
    createConversationForUser(
      params.userId,
      result.suggested_title ||
        (cleanQuestion ? cleanQuestion.replace(/\s+/g, ' ').slice(0, 52) : 'Image Doubt')
    );

  const nowUser = new Date().toISOString();
  const userMessage: AskMessageRecord = {
    id: `amsg_${crypto.randomBytes(6).toString('hex')}`,
    conversation_id: conv.id,
    user_id: params.userId,
    role: 'user',
    content: cleanQuestion || 'Please explain the attached image.',
    image_data_url: imgValidation.dataUrl,
    created_at: nowUser,
  };

  const nowAssistant = new Date(Date.now() + 1).toISOString();
  const citations: AskCitation[] = result.used_notes
    ? matchedNotes.map((n) => ({
        source: `Your Notes • Page ${n.page_number}`,
        section: n.heading || 'Notebook Section',
        exact_snippet: n.content.slice(0, 140),
      }))
    : [];

  const assistantMessage: AskMessageRecord = {
    id: `amsg_${crypto.randomBytes(6).toString('hex')}`,
    conversation_id: conv.id,
    user_id: params.userId,
    role: 'assistant',
    content: result.answer_markdown,
    detected_intent: {
      language: result.language,
      question_type: result.question_type,
      topic: result.topic,
    },
    follow_up_suggestions: result.follow_up_suggestions,
    citations,
    created_at: nowAssistant,
  };

  askStore.messages.push(userMessage, assistantMessage);

  if (isFirstTurn && result.suggested_title) {
    conv.title = result.suggested_title;
  }
  conv.message_count = askStore.messages.filter(
    (m) => m.conversation_id === conv!.id && m.user_id === params.userId
  ).length;
  conv.updated_at = nowAssistant;
  saveAskStore();

  return { conversation: conv, userMessage, assistantMessage };
}

/**
 * Shared dynamic single-turn helper so legacy /api/doubts/ask also uses real Gemini
 * instead of hardcoded templates or deprecated models.
 */
export async function generateDynamicSingleTurnDoubt(params: {
  question: string;
  matchedNotes: NoteContextSnippet[];
  studentProfile: StudentProfileContext;
  preferredLanguage?: 'auto' | 'en' | 'hi';
}): Promise<{ output: TutorStructuredOutput; citations: AskCitation[] }> {
  try {
    const output = await callGeminiTutor({
      question: params.question,
      history: [],
      image: null,
      matchedNotes: params.matchedNotes,
      studentProfile: params.studentProfile,
      preferredLanguage: params.preferredLanguage || 'auto',
      isFirstTurn: true,
    });
    const citations: AskCitation[] = output.used_notes
      ? params.matchedNotes.map((n) => ({
          source: `Your Notes • Page ${n.page_number}`,
          section: n.heading || 'Notebook Section',
          exact_snippet: n.content.slice(0, 140),
        }))
      : [];
    return { output, citations };
  } catch (err) {
    throw new Error(sanitizeAiError(err));
  }
}

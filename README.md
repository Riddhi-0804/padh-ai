# PadhAI

A study app for Indian students that helps you get unstuck without handing you the answer.

You open a lecture, pause where you got confused, and ask. PadhAI answers using only what the teacher has covered up to that second. If the teacher explains it a few minutes later, you get a hint and the timestamp instead of the answer, plus a "Show me anyway" button if you really want it.

It also makes practice tests from your own notes, checks your written answers, tracks the topics you keep getting wrong, and schedules flashcards. The interface works in English and Hindi.


## Why we built it

About 27% of Indian school students already pay for private coaching (NSS CMS: Education, 2025). The free alternative is a general chatbot, and that has its own problem. In a PNAS study of nearly a thousand high-school maths students, those who used a plain ChatGPT-style tutor did better in practice and then worse on a later exam without it. A tutor with guardrails avoided most of that drop (Bastani et al., 2025).

PadhAI is our attempt at the guardrailed version for lecture videos: help at the right moment, without spoiling what the teacher is about to explain.

## The pause-point doubt solver

When a student pauses at time `t` and asks a doubt, one of three things happens:

| Outcome | When | What the student sees |
|---|---|---|
| Answer now | The lecture has already covered it | A full explanation, citing the lecture timestamp |
| Answered later | The teacher explains it after `t` | A hint and the timestamp, not the answer |
| Not covered | The lecture never covers it | A full answer, tagged as an extra concept |

How it works:

- Only transcript chunks with `end_time <= t` are used to answer.
- A separate lookahead check looks at later chunks and returns just a yes/no and a timestamp, never their text.
- A leak guard checks the reply before it is shown.

## What works today

This is a hackathon prototype. Here is the honest state of each part.

| Area | State |
|---|---|
| Sign up, login, roles (student, teacher, parent, admin) | Working |
| Notes from typed or pasted text, search | Working |
| Answers grounded in your notes, with citations | Working |
| Pause-point doubt solver | Working on the seeded lectures |
| Practice tests, answer evaluation, weak-topic tracking | Working |
| Flashcards with spaced repetition (SM-2) | Working |
| Voice input for doubts | Uses the browser's speech recognition, so it depends on the browser |
| Installable app, low-data mode | Working |
| PDF and image notes | Upload screen only. Text extraction is simulated |
| Real video playback | Not yet. The player steps through a seeded transcript |
| Study planner | Shows a sample plan |
| Teacher, parent and admin dashboards | Show sample data |
| Saving data | In server memory only. Everything resets when the server restarts |
| Languages | English and Hindi |

## Tech stack

- Frontend: React 19, TypeScript, Tailwind CSS 4, Vite, vite-plugin-pwa
- Backend: Node.js and Express in a single file (`server.ts`) that also serves the frontend
- AI: Google Gemini (`gemini-2.5-flash`) through `@google/genai`, called only from the server, with a built-in mock mode that needs no key
- Auth: PBKDF2-SHA256 password hashing and HS256 JWTs, using Node's `crypto`
- Search over notes and transcripts: cosine similarity on embeddings kept in memory

## Run it 
https://padhai-1.ai.studio
## Try the three outcomes

Open Lectures and choose Class 12 Physics, Ray Optics. Then use "I have a doubt" at these points:

1. At 01:15 or 02:00, ask why `(n2 - n1)` appears in the single spherical surface formula. You get a full answer using only what has been taught so far.
2. At 02:00, ask for the Lens Maker's formula. The teacher derives it at 04:45, so you get a hint and that timestamp. "Show me anyway" reveals it.
3. At 02:00, ask how a compound microscope gives angular magnification. The lecture does not cover it, so you get an answer tagged as an extra concept.

## API

All routes except health and the lecture list need a bearer token from login.

| Route | Purpose |
|---|---|
| `GET /api/health` | Server status and AI mode |
| `POST /api/auth/register`, `POST /api/auth/login` | Create an account, sign in |
| `GET /api/auth/me`, `POST /api/auth/onboarding` | Current user, save onboarding choices |
| `GET /api/notes`, `GET /api/notes/:id`, `DELETE /api/notes/:id` | List, read, delete notes |
| `POST /api/notes/upload-text`, `GET /api/notes/search` | Add a note, search notes |
| `POST /api/doubts/ask`, `GET /api/doubts/history` | Ask from your notes, past doubts |
| `GET /api/lectures`, `GET /api/lectures/:id`, `POST /api/lectures/add` | Lectures and transcripts |
| `POST /api/lectures/pause-doubt` | The pause-point doubt solver |
| `POST /api/practice/generate`, `POST /api/practice/evaluate`, `GET /api/practice/stats` | Tests, scoring, weak topics |
| `GET /api/flashcards`, `POST /api/flashcards/create`, `POST /api/flashcards/review` | Flashcards and reviews |
| `GET /api/planner/engagement` | Streaks and engagement |

## Project layout

```
server.ts          API, seed data, AI gateway; serves Vite in dev and dist in production
src/
  components/      views, landing page, lecture player, notes, practice, flashcards, auth
  context/         login state and low-bandwidth mode
  i18n/            English and Hindi text
  services/        one fetch helper per feature (api.ts attaches the login token)
  types/
public/            icons and PWA manifest
```

## What's next

- A real database instead of in-memory storage
- Real PDF and handwritten-note text extraction
- Lectures from video files or YouTube, with transcripts
- Tamil, Bengali, Marathi and more
- Teacher, parent and planner screens driven by real data
- Tighter sign-up rules, and tests for the pause-point logic



- NSS 80th Round, Comprehensive Modular Survey: Education (MoSPI, 2025)
- Bastani et al., "Generative AI without guardrails can harm learning", PNAS, 2025

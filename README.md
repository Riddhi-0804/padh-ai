# PadhAI (पढ़AI)
> Vernacular-first AI exam coach web application for Indian students (CBSE, State Boards, JEE, NEET, CUET, CA Foundation).

---

## 1. System Architecture

```
+-----------------------------------------------------------------------------------+
|                                 CLIENT TIER (PWA)                                 |
|                                                                                   |
|   React 19 + TypeScript + Tailwind CSS                                            |
|   "Well-kept Notebook" Design System (Cream #FAF7F0, Ink Blue #14213D, Marigold)  |
|   - Language Switcher (English / हिंदी)                                           |
|   - Low-Bandwidth 2G Mode (Text-first, deferred video streams)                    |
|   - Offline Service Worker Cache (vite-plugin-pwa)                                |
|   - Audio & Web Speech API Speech Recognition                                     |
+------------------------------------------+----------------------------------------+
                                           |
                                HTTP / JSON REST (Port 3000)
                                           |
+------------------------------------------v----------------------------------------+
|                    UNIFIED SERVER (EXPRESS + VITE IN server.ts)                   |
|                                                                                   |
|   Node.js 20/22+ Express Server (port 3000, 0.0.0.0)                              |
|   ├── Vite dev middleware (development) / static dist serving (production)        |
|   ├── /api/auth       (PBKDF2-SHA256 + HS256 JWT; Student/Teacher/Parent/Admin)   |
|   ├── /api/notes      (Typed/Markdown chunking, indexing, vector search)          |
|   ├── /api/doubts     (Understand-first pipeline: detect -> gather -> answer)     |
|   ├── /api/lectures   (Timestamp-locked pause-doubt solver & leak-guard)          |
|   ├── /api/practice   (Adaptive test generation, scoring, weak-topic tracker)     |
|   ├── /api/flashcards (SuperMemo-2 spaced repetition scheduler & decks)           |
|   └── /api/planner    (Study streaks & engagement endpoints)                      |
+------------------------------------+---------------------+------------------------+
                                     |                     |
           +-------------------------+                     +------------------+
           |                                                                  |
+----------v------------------------------+       +---------------------------v-----+
|      IN-MEMORY STORE & VECTOR INDEX     |       |        SERVER-SIDE AI GATEWAY   |
|                                         |       |                                 |
|   Pre-seeded In-Memory Collections:     |       |   MOCK_AI=true (or no key):     |
|   - users, notes, noteChunks            |       |   - Deterministic 384d vectors  |
|   - videos, transcriptChunks            |       |   - Bilingual grounded answers  |
|   - doubts, topicStats, testAttempts    |       |                                 |
|   - flashcards, streaks                 |       |   MOCK_AI=false + GEMINI_API_KEY|
|                                         |       |   - @google/genai (Gemini 2.5)  |
|   Vector Retrieval (Cosine Similarity)  |       |   - Automatic grounded fallback |
+-----------------------------------------+       +---------------------------------+
```

---

## 2. Quick Setup & Run Instructions

### Prerequisites
- **Node.js 20+** (tested on Node 22) and **npm**

### Development (Single Command — Port 3000)
```bash
# 1. Install dependencies
npm install

# 2. Start the unified Express API + Vite frontend server on port 3000
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

Both the frontend and all `/api/*` endpoints run together on port **3000** (`0.0.0.0`), with a health check at [http://localhost:3000/api/health](http://localhost:3000/api/health).
https://padh-ai.ai.studio
### Production Build & Start
```bash
npm run build
NODE_ENV=production npm start
```

### Type Check
```bash
npm run lint
```

---

## 3. Environment Variables (`.env`)

Environment variables are optional — the app runs out of the box in offline/mock AI mode. To customize or enable live Gemini responses, copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(empty)* | Google Gemini API key used server-side in `server.ts` when `MOCK_AI=false`. |
| `MOCK_AI` | `true` *(when no key)* | When `true`, embeddings, doubt resolution, and evaluation run deterministically without external API calls. |
| `JWT_SECRET` | `padhai_jwt_secret_key_2025` | Secret key used for HS256 JWT signing and verification. |

---

## 4. Seed Logins & Roles

The server seeds realistic Indian student, faculty, parent, and admin accounts on startup (or click **Try a demo account** inside the Sign In modal during development):

| Role | Email | Password | Persona & Subject |
| :--- | :--- | :--- | :--- |
| **Student** | `arjun.sharma@student.padhai.in` | `Password@123` | Arjun Sharma (Class 12 CBSE, Physics & Maths) |
| **Student** | `priya.iyer@student.padhai.in` | `Password@123` | Priya Iyer (NEET 2025 Aspirant, PCB) |
| **Student** | `kabir.mehta@student.padhai.in` | `Password@123` | Kabir Mehta (Class 12 Commerce, Accountancy/Economics) |
| **Teacher** | `rameshwar.sharma@padhai.edu` | `Password@123` | Dr. Rameshwar Sharma (Senior Physics Faculty) |
| **Parent** | `sunita.sharma@gmail.com` | `Password@123` | Sunita Sharma (Arjun's mother, progress tracking) |
| **Admin** | `admin@padhai.in` | `AdminPassword@123` | Admin Vikramaditya (System administrator) |

---

## 5. 3-Minute Demo Script: The Three Doubt-Solver Outcomes

This walkthrough demonstrates the timestamp-locked doubt solver in **Class 12 Physics: Ray Optics (Lecture 1)**.

### Minute 1: Outcome (a) `answer_now` (Immediate Answer)
1. Navigate to the **Lectures** tab in the sidebar.
2. Scrub or jump to timestamp `01:15` (or `02:00`).
3. Click **"I have a doubt"** and ask: *"Why does `(n2 - n1)` appear in the single spherical surface formula?"*
4. **Expected Outcome**:
   - Status badge: `Outcome (a) - Answered Now`.
   - Uses only transcript chunks up to the current timestamp (`end_time <= t`).
   - PadhAI explains optical density difference immediately with lecture timestamp citation.

### Minute 2: Outcome (b) `answered_later` (Anti-Spoiler Lookahead Shield)
1. Pause the lecture at `02:00`.
2. Click **"I have a doubt"** and ask: *"What is the Lens Maker's formula combining two surfaces?"*
3. **Expected Outcome**:
   - Status badge: `Outcome (b) - Answered Later in Lecture`.
   - Lookahead check detects that Dr. Rameshwar Sharma derives this at `04:45`.
   - **Anti-Spoiler Guard**: Does **not** reveal `1/f = (n21 - 1)(1/R1 - 1/R2)` prematurely; gives a nudge and points to `04:45` (with an optional **"Show me anyway"** button).

### Minute 3: Outcome (c) `not_covered` (Extra Syllabus Knowledge)
1. Keep the scrubber at `02:00`.
2. Click **"I have a doubt"** and ask: *"How does a compound microscope produce angular magnification?"*
3. **Expected Outcome**:
   - Status badge: `Outcome (c) - Not Covered in this Lecture`.
   - PadhAI answers accurately using general syllabus knowledge, tagged clearly as an extra concept outside this video's scope.

---

## 6. Progressive Web App (PWA) & Low-Bandwidth Mode

- **PWA Installation**: Configured with `vite-plugin-pwa`. Click **"Install App"** in the top navbar to install PadhAI as a standalone desktop or mobile app.
- **Offline Cache**: Notes, formula flashcards, and test attempts persist in `localStorage` and Service Worker precache.
- **Low-Bandwidth (2G) Mode**: Toggle **"Low Data / 2G Mode"** in the header to defer heavy media and prioritize lightweight text notes, formulas, and margin annotations.

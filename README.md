# 🧠 PadhAI

### Learn without getting spoiled.

PadhAI is an AI-powered study companion built for students who want to understand concepts rather than simply memorize answers.

Unlike a traditional AI chatbot, PadhAI focuses on helping students learn at the right moment. Its unique pause-point doubt solver understands where a student is in a lecture and provides explanations based on what the teacher has covered so far — without revealing concepts that haven't been taught yet.

From interactive doubt solving to personalized practice, notes, and flashcards, PadhAI brings essential learning tools together in one place.

**Your Learning. Your Pace. Your Way.**

https://padhai-1.ai.studio

---

## 🎯 Why We Built It

Students often turn to AI tools when they get stuck while studying. However, getting an immediate answer isn't always the same as understanding a concept.

A student watching a lecture might ask a question about something the teacher hasn't explained yet. A conventional AI chatbot may reveal the entire answer, unintentionally spoiling the learning process.

We wanted to build something different.

**PadhAI is designed to guide students towards understanding instead of simply giving away answers.**

Our goal is to make quality learning support more accessible, interactive, and personalized for students.

---

## ✨ What Makes PadhAI Different?

### ⏱️ The Pause-Point Doubt Solver

PadhAI's lecture-based doubt-solving system considers the exact point at which a student pauses a lecture.

Depending on the lecture content, it provides three possible outcomes:

| Situation | What PadhAI Does |
|---|---|
| Already explained | Provides a detailed answer with the relevant lecture timestamp. |
| Explained later | Gives a hint and the timestamp where the teacher explains it, without revealing the answer. |
| Not covered | Provides an explanation as an extra concept. |

This approach helps students learn independently without spoiling upcoming explanations.

### 🤖 Dynamic AI Learning

Ask questions in your own words and receive explanations adapted to your doubts. Continue the conversation, ask follow-up questions, and explore concepts at your own pace.

### 📚 Learning Beyond Lectures

PadhAI brings multiple study tools together:

- **Ask:** An interactive AI tutor for dynamic doubt solving.
- **Lectures:** Learn through lecture content and timestamp-aware explanations.
- **Notes:** Organize and understand your study material.
- **Practice:** Generate tests and evaluate written answers.
- **Flashcards:** Revise concepts using spaced repetition.
- **Planner:** Organize your learning journey.

---

## 🛠️ Tech Stack

### Frontend

- **React 19** – Component-based user interface.
- **TypeScript** – Type-safe application development.
- **Vite** – Fast development server and build tooling.
- **Tailwind CSS 4** – Utility-first styling.
- **Motion** – UI animations and interactive transitions.
- **Lucide React** – Icons.
- **vite-plugin-pwa** – Progressive Web App support.

### Backend

- **Node.js** – Server-side JavaScript runtime.
- **Express.js** – Backend API and application server.
- **tsx** – TypeScript execution for the server.

### AI Integration

- **Google Gemini 2.5 Flash** – AI-powered doubt solving and learning assistance.
- **Google GenAI SDK (`@google/genai`)** – Integration with Gemini.
- **Embedding-based semantic search** – Finding relevant content from notes and lecture transcripts.

### Authentication & Security

- **Node.js Crypto** – Password hashing using PBKDF2-SHA256 and JWT signing using HS256.
- **Bearer Token Authentication** – Securing protected API routes.
- **dotenv** – Environment variable management.

### Content Rendering

- **React Markdown** – Rendering AI-generated Markdown responses.
- **KaTeX** – Mathematical equation rendering.
- **Remark Math & Rehype KaTeX** – Mathematical notation support.
- **Highlight.js** – Code syntax highlighting.

### Development Tools

- **Git & GitHub** – Version control and collaboration.
- **VS Code** – Development environment.
- **npm** – Package management.

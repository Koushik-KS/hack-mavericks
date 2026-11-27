# KNOWORA

**From information overload to real understanding.**

KNOWORA is an AI-powered learning, knowledge discovery, and evaluation platform built to help students and researchers turn complex study materials into structured understanding.

> **Current Stage:** Phase 7 — Cognitive Learning Studio (Unified Multi-Input Learning Workspace)

---

## Tech Stack

- **Frontend:** React, Vite, JavaScript, React Router DOM, Axios, Tailwind CSS, React Icons, `react-pdf` (`pdfjs-dist`), `@xyflow/react`
- **Backend:** Node.js, Express.js, JavaScript (REST API), Multer, `pdfjs-dist`, `@google/genai` (Gemini AI)
- **Database:** MongoDB Atlas with Mongoose
- **Security & Auth:** JWT (HttpOnly cookies), bcryptjs, Helmet, CORS, express-rate-limit, dotenv

---

## Project Structure

```text
KNOWORA/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/
│   │   │   ├── documents/
│   │   │   └── layout/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   └── vite.config.js
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── tests/
│   ├── utils/
│   ├── app.js
│   ├── server.js
│   ├── package.json
│   └── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## Prerequisites

- **Node.js:** v20.0.0 or higher (tested on Node v24)
- **npm:** v10+
- **MongoDB:** A MongoDB Atlas cluster (or local MongoDB server for local development)
- **Gemini API Key:** Required for AI document analysis in Phase 2 ([Google AI Studio](https://aistudio.google.com/))

---

## Setup & Installation

### 1. Install dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure environment variables

Copy `backend/.env.example` to `backend/.env` and fill in your values:

```bash
cp backend/.env.example backend/.env
```

Environment variables in `backend/.env`:

| Variable | Description | Example / Default |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development` or `production`) | `development` |
| `PORT` | Port for the Express API server | `5000` |
| `MONGODB_URI` | MongoDB Atlas connection string | `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/knowora?retryWrites=true&w=majority` |
| `JWT_SECRET` | Random secret string (minimum 16 characters, 32+ recommended) | `your_long_random_secret_here` |
| `JWT_EXPIRES_IN` | JWT lifetime | `7d` |
| `FRONTEND_ORIGIN` | Allowed frontend origin for CORS | `http://localhost:5173` |
| `COOKIE_SAMESITE` | Cookie SameSite attribute (`lax` locally, `none` if cross-site HTTPS) | `lax` |
| `GEMINI_API_KEY` | Google Gemini API key (backend only) | `your_gemini_api_key_here` |
| `GEMINI_MODEL` | Gemini model identifier | `gemini-2.5-flash` |
| `AI_TIMEOUT_MS` | Timeout per Gemini AI request in milliseconds | `60000` |
| `UPLOAD_DIR` | Directory for uploaded PDF storage (relative to `backend/` or absolute) | `uploads` |
| `MAX_PDF_SIZE_MB` | Maximum size per PDF file in MB | `20` |
| `MAX_UPLOAD_FILES` | Maximum PDF files accepted in a single upload batch | `5` |
| `MAX_EXTRACTION_PAGES` | Maximum PDF pages extracted per document | `300` |

### 3. MongoDB Atlas Configuration

1. Create a free cluster on [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Create a database user with read/write permissions.
3. Add your development IP address (or `0.0.0.0/0` for temporary testing) under **Network Access**.
4. Copy the driver connection string into `MONGODB_URI` inside `backend/.env`.

---

## Running the Application

Start the backend and frontend in separate terminals:

### Backend API

```bash
npm run dev:backend
```

Runs on `http://localhost:5000` by default.

### Frontend Dev Server

```bash
npm run dev:frontend
```

Runs on `http://localhost:5173` and proxies `/api` requests to `http://localhost:5000`.

### Production Frontend Build

```bash
npm run build:frontend
```

---

## Running Tests & Checks

### Backend syntax check

```bash
npm --prefix backend run check
```

### Backend integration tests

Ensure `MONGODB_URI` (or a local MongoDB instance at `mongodb://127.0.0.1:27017/knowora_test`) is reachable, then run:

```bash
npm run test:backend
```

---

## Phase 1 & Phase 2 API Endpoints

### Health & Authentication
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API and database health status |
| `POST` | `/api/auth/register` | Public | Register a new user and issue HttpOnly JWT cookie |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue HttpOnly JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear authentication cookie |
| `GET` | `/api/auth/me` | Protected | Return current authenticated user |
| `GET` | `/api/dashboard` | Protected | Return real user dashboard metrics and activity feed |

### Document Analysis (Phase 2)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/documents/upload` | Protected | Upload up to 5 PDFs (max 20 MB each), validate & queue independently |
| `GET` | `/api/documents` | Protected | List authenticated user's documents (`q`, `status`, `sort`, `page`, `limit`) |
| `GET` | `/api/documents/:documentId` | Protected | Get full document metadata and saved AI analysis |
| `GET` | `/api/documents/:documentId/analysis` | Protected | Get saved structured AI analysis |
| `GET` | `/api/documents/:documentId/content` | Protected | Get page-wise extracted text (`q`, `page`, `limit`) |
| `GET` | `/api/documents/:documentId/pdf` | Protected | Stream original PDF securely to its authenticated owner |
| `POST` | `/api/documents/:documentId/reanalyze` | Protected | Re-run text extraction and Gemini AI analysis |
| `DELETE` | `/api/documents/:documentId` | Protected | Permanently delete document record, content, activity logs, and stored file |

### Knowledge Map, Learning Path & AI Chat (Phase 3)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/knowledge-map/generate` | Protected | Generate or load cached Knowledge Map from selected analyzed PDFs |
| `GET` | `/api/knowledge-map` | Protected | List saved Knowledge Maps |
| `GET` | `/api/knowledge-map/:mapId` | Protected | Get saved Knowledge Map graph & details |
| `POST` | `/api/knowledge-map/:mapId/regenerate` | Protected | Regenerate saved Knowledge Map from source PDFs |
| `DELETE` | `/api/knowledge-map/:mapId` | Protected | Delete Knowledge Map |
| `POST` | `/api/learning-path/generate` | Protected | Generate or load cached 4-stage Learning Path |
| `GET` | `/api/learning-path` | Protected | List saved Learning Paths |
| `GET` | `/api/learning-path/:pathId` | Protected | Get Learning Path stages, lessons & progress |
| `PATCH` | `/api/learning-path/:pathId/progress` | Protected | Update lesson status (`not_started`, `in_progress`, `completed`) |
| `POST` | `/api/learning-path/:pathId/regenerate` | Protected | Regenerate Learning Path and reset progress |
| `DELETE` | `/api/learning-path/:pathId` | Protected | Delete Learning Path |
| `POST` | `/api/chat/sessions` | Protected | Create a document-grounded AI Chat session |
| `GET` | `/api/chat/sessions` | Protected | List saved AI Chat sessions |
| `GET` | `/api/chat/sessions/:sessionId` | Protected | Get session details and message history |
| `POST` | `/api/chat/sessions/:sessionId/messages` | Protected | Send a message and receive cited AI Tutor response |
| `PATCH` | `/api/chat/sessions/:sessionId` | Protected | Rename session or update selected document context |
| `DELETE` | `/api/chat/sessions/:sessionId` | Protected | Delete AI Chat session |

### Quiz & Practice and Answer Paper Analyzer (Phase 4)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/quizzes/generate` | Protected | Generate a source-grounded MCQ / short-answer quiz from selected analyzed PDFs |
| `GET` | `/api/quizzes` | Protected | List saved quizzes with attempt summary |
| `GET` | `/api/quizzes/attempts/history` | Protected | List user's quiz attempt history |
| `GET` | `/api/quizzes/attempts/:attemptId` | Protected | Get full attempt breakdown, explanations, and weak topics |
| `GET` | `/api/quizzes/:quizId` | Protected | Get quiz questions (answers stripped before submission) |
| `POST` | `/api/quizzes/:quizId/submit` | Protected | Evaluate MCQ & short answers, compute topic performance, and save attempt |
| `GET` | `/api/quizzes/:quizId/attempts` | Protected | List attempts for a specific quiz |
| `DELETE` | `/api/quizzes/:quizId` | Protected | Delete quiz and its attempt history |
| `POST` | `/api/answer-papers/analyze` | Protected | Upload question paper PDF + handwritten answer sheets (PDF/images) for multimodal evaluation |
| `GET` | `/api/answer-papers` | Protected | List saved answer paper evaluation sessions |
| `GET` | `/api/answer-papers/:sessionId` | Protected | Get full question-wise evaluation report, rubrics, and marks |
| `GET` | `/api/answer-papers/:sessionId/export` | Protected | Export report as Markdown (`format=markdown`) or JSON (`format=json`) |
| `POST` | `/api/answer-papers/:sessionId/re-evaluate` | Protected | Re-run question extraction and multimodal handwriting evaluation |
| `DELETE` | `/api/answer-papers/:sessionId` | Protected | Delete evaluation report and stored question paper / answer sheet files |

### Key Insights & Learning Evaluation (Phase 5)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/insights/generate` | Protected | Generate or return existing saved Key Insights session from selected analyzed PDFs |
| `GET` | `/api/insights` | Protected | List saved Key Insights sessions |
| `GET` | `/api/insights/:insightId` | Protected | Get full structured Key Insights session with source references |
| `POST` | `/api/insights/:insightId/regenerate` | Protected | Regenerate Key Insights session cleanly from source documents |
| `DELETE` | `/api/insights/:insightId` | Protected | Delete saved Key Insights session |
| `GET` | `/api/evaluation` | Protected | Compute verified performance analytics, topic mastery, strengths/weaknesses, trends & recommendations |
| `POST` | `/api/evaluation/ai-summary` | Protected | Generate optional AI pattern interpretation strictly grounded in backend-calculated metrics |

### My Library & Settings (Phase 6)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/library` | Protected | Unified search, category/status filtering, sorting & pagination across saved learning materials |
| `DELETE` | `/api/library/:category/:itemId` | Protected | Safely remove a library item (`?force=true` when deleting referenced source PDFs) |
| `GET` | `/api/settings` | Protected | Get user profile, learning preferences, study goals & security summary |
| `PATCH` | `/api/settings/profile` | Protected | Update user profile name and role |
| `PATCH` | `/api/settings/preferences` | Protected | Update saved quiz difficulty, question format, question count & study focus |
| `PATCH` | `/api/settings/goals` | Protected | Update weekly quiz target, target average score & personal study milestones |
| `PATCH` | `/api/settings/password` | Protected | Verify current password and securely update password hash |

### Cognitive Learning Studio (Phase 7)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/studio/sources/upload` | Protected | Upload Document (PDF/DOCX/TXT/PPT/PPTX), Image (JPG/PNG/WebP), or MP4 (<= 50 MB) |
| `POST` | `/api/studio/sources/text` | Protected | Ingest pasted notes, topic, or questions into Cognitive Learning Studio |
| `POST` | `/api/studio/sources/url` | Protected | Extract SSRF-safe public webpage content or YouTube metadata/transcript |
| `POST` | `/api/studio/sources/document` | Protected | Open an existing completed library PDF directly in Cognitive Learning Studio |
| `GET` | `/api/studio/sessions` | Protected | List saved Cognitive Learning Studio sessions |
| `GET` | `/api/studio/sessions/:sessionId` | Protected | Get Studio session metadata, cached learning modes, and follow-up messages |
| `POST` | `/api/studio/sessions/:sessionId/mode` | Protected | Switch or generate any Studio learning mode (Simple, Visual, Analogies, Examples, Revision, Videos) |
| `POST` | `/api/studio/sessions/:sessionId/messages` | Protected | Send a source-grounded follow-up question scoped strictly to the session |
| `POST` | `/api/studio/sessions/:sessionId/messages/reset` | Protected | Reset follow-up conversation in the session while keeping active source |
| `DELETE` | `/api/studio/sessions/:sessionId` | Protected | Delete Cognitive Learning Studio session |

---

## Troubleshooting

- **Missing environment variable error on startup:** Ensure `backend/.env` exists and defines `MONGODB_URI` and `JWT_SECRET` (at least 16 characters).
- **Gemini AI error during analysis:** Verify `GEMINI_API_KEY` is set in `backend/.env` and valid for `GEMINI_MODEL` (default `gemini-2.5-flash`). You can click **Retry Analysis / Reanalyze** on a failed document after updating the key.
- **Scanned PDF message:** If a PDF contains only images without selectable text, KNOWORA reports that OCR is not currently available rather than sending empty text to AI.
- **MongoDB connection timeout:** Verify your Atlas IP allowlist, database user credentials, and internet connection.

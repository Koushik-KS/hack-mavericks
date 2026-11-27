# KNOWORA

**From information overload to real understanding.**

KNOWORA is an AI-powered learning, knowledge discovery, and evaluation platform built to help students and researchers turn complex study materials into structured understanding.

> **Current Stage:** Phase 1 — Foundation, UI & Authentication

---

## Tech Stack

- **Frontend:** React, Vite, JavaScript, React Router DOM, Axios, Tailwind CSS, React Icons
- **Backend:** Node.js, Express.js, JavaScript (REST API)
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

---

## Setup & Installation

### 1. Clone and install dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure environment variables

Copy `backend/.env.example` to `backend/.env` and fill in your values:

```bash
cp backend/.env.example backend/.env
```

Required variables in `backend/.env`:

| Variable | Description | Example |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development` or `production`) | `development` |
| `PORT` | Port for the Express API server | `5000` |
| `MONGODB_URI` | MongoDB Atlas connection string | `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/knowora?retryWrites=true&w=majority` |
| `JWT_SECRET` | Random secret string (minimum 16 characters, 32+ recommended) | `your_long_random_secret_here` |
| `JWT_EXPIRES_IN` | JWT lifetime | `7d` |
| `FRONTEND_ORIGIN` | Allowed frontend origin for CORS | `http://localhost:5173` |
| `COOKIE_SAMESITE` | Cookie SameSite attribute (`lax` locally, `none` if cross-site HTTPS) | `lax` |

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

## Phase 1 API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API and database health status |
| `POST` | `/api/auth/register` | Public | Register a new user and issue HttpOnly JWT cookie |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue HttpOnly JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear authentication cookie |
| `GET` | `/api/auth/me` | Protected | Return current authenticated user |
| `GET` | `/api/dashboard` | Protected | Return Phase 1 user-specific dashboard data |

---

## Troubleshooting

- **Missing environment variable error on startup:** Ensure `backend/.env` exists and defines `MONGODB_URI` and `JWT_SECRET` (at least 16 characters).
- **MongoDB connection timeout:** Verify your Atlas IP allowlist, database user credentials, and internet connection.
- **CORS or cookie issues in production:** Ensure `FRONTEND_ORIGIN` matches the exact deployed frontend URL and `COOKIE_SAMESITE` is configured appropriately for HTTPS.

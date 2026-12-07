<div align="center">



# 📜 LipiSutra

### *"We are losing centuries of knowledge without saying a word."*

**LipiSutra** is an end-to-end multimodal AI platform that digitizes, reconstructs, and preserves historical Indian manuscripts — not just translating, but restoring, reconstructing, and preserving while keeping the human touch alive at every step.

[![Live Demo](https://img.shields.io/badge/🌐_Live_Demo-lipi--sutra.vercel.app-6366f1?style=for-the-badge)](https://lipi-sutra.vercel.app/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)
[![Built With Google](https://img.shields.io/badge/Built%20With-Google%20Ecosystem-red?style=for-the-badge&logo=google)](https://cloud.google.com/)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

[![SDG](https://img.shields.io/badge/SDG-4%20%7C%2010%20%7C%2011%20%7C%2017-blue)](https://sdgs.un.org/)
[![Theme](https://img.shields.io/badge/Theme-AI%2FML%20·%20Culture%20·%20Archives-purple)]()
[![Cost](https://img.shields.io/badge/Operational%20Cost-₹0-green)]()

</div>

---

## 📌 Table of Contents


- [System Architecture](#️-system-architecture)
- [Tech Stack](#️-tech-stack)
- [Getting Started](#-getting-started)
- [Docker Setup](#-docker-setup)
- [Environment Variables](#-environment-variables)
- [Project Structure](#-project-structure)
- [Contributing](#-contributing)
- [Team](#-team)
- [License](#-license)

---



## ⚙️ System Architecture

```
User Upload (JPEG / PNG / WebP, auto-compressed if > 3 MB)
    ↓
Client SHA-256 Hash Check + Optional Firebase Storage Upload
    ├── Cache Hit (Firestore) → Serve verified / current-version result
    └── Cache Miss → POST /api/analyze (Server Proxy + Rate Limiter)
                           ↓
                    Gatekeeper Pre-Scan (Damaged vs. Pristine)
                    (Gemini 2.5 Flash / Lite via x-goog-api-key)
                           ↓
                    Engine 1 (Literal OCR) or Engine 2 (Reconstructor)
                    + Confidence Provenance Tags (<predict>, <reconstruct>)
                           ↓
                    Server-Side Firestore Persistence (Firebase Admin SDK)
                           ↓
                    Public View / Archives / Historian Review (RBAC)
                    + Immutable Correction Audit Logs (corrections/)
                    + Google Maps Heritage Pin Layer & Web Speech TTS
```

---

## 🛠️ Tech Stack

### Frontend
- **React + Vite + Tailwind CSS v4** — Modern, responsive interface with Dark/Light themes
- **Role-Based Access Control** — Public Scanner & Archives + Firebase Auth-gated Historian & Museum Admin views
- **Confidence Provenance UI** — Color-coded `<predict>`, `<reconstruct>`, and `<verified>` highlights
- **Export & Accessibility** — Copy, `.txt`, `.json`, print/PDF export, and Web Speech API TTS

### Backend & Database
- **Server-Side API Proxy (`/api/analyze`, `/api/translate`)** — Vercel Serverless Functions, Vite dev middleware, or `server.js` in Docker
- **Upstash Redis / In-Memory Rate Limiting** — Per-endpoint IP throttling with graceful fallback
- **Firebase Admin SDK + Cloud Firestore** — Server-side document persistence, SHA-256 deduplication, and immutable RLHF `corrections/` logs
- **Firebase Auth & Cloud Storage** — Role-based access control and manuscript scan storage

### Google Ecosystem

| Tool | Role in Pipeline |
|---|---|
| **Gemini API (`gemini-2.5-flash` / `gemini-2.5-flash-lite`)** | Multimodal OCR, gap reconstruction & translation via server proxy (`/api/analyze`, `/api/translate`) |
| **Web Speech API** | Client-side audio accessibility across English, Hindi, Gujarati, and Telugu |
| **Google Maps JavaScript API** | Heritage site pinning from decoded place names |
| **Firebase Firestore** | Document storage, SHA-256 deduplication, verification workflow |
| **Firebase Auth** | Email/Password authentication & role-based access control |

---

## 🏃 Getting Started

> **Prerequisites:** Node.js ≥ 18, npm ≥ 9, Git

```bash
# 1. Clone the repository
git clone https://github.com/prachi-satbhai0741/LipiSutra.git
cd LipiSutra

# 2. Install dependencies
npm install

# 3. Set up environment variables
cp .env.example .env
# Edit .env and fill in your API keys (see Environment Variables section)

# 4. Run the development server
npm run dev
```

The app will be available at `http://localhost:5173`.

---

## 🐳 Docker Setup

> Run LipiSutra in a fully containerized environment — no Node.js installation needed on your machine.

### Prerequisites
- [Docker](https://docs.docker.com/get-docker/) ≥ 24
- [Docker Compose](https://docs.docker.com/compose/install/) ≥ 2.0

### Quick Start

```bash
# Clone the repo
git clone https://github.com/prachi-satbhai0741/LipiSutra.git
cd LipiSutra

# Copy and fill in your environment variables
cp .env.example .env

# Build and run with Docker Compose
docker compose up --build

# App will be live at http://localhost:3000
```

### Available Docker Commands

```bash
# Run in detached (background) mode
docker compose up -d --build

# View logs
docker compose logs -f

# Stop containers
docker compose down

# Rebuild without cache
docker compose build --no-cache
```

See [`SETUP.md`](SETUP.md) for detailed environment variable configuration and troubleshooting.

---

## 🔑 Environment Variables

Copy `.env.example` to `.env` and fill in your keys:

```env
# Server-only (used by /api/* serverless functions and Vite dev middleware; NEVER prefix with VITE_)
GEMINI_API_KEY=your_gemini_api_key
# GEMINI_MODEL=gemini-2.5-flash

# Client-safe (restrict by HTTP referrer in Google Cloud Console)
VITE_MAPS_KEY=your_google_maps_api_key

# Firebase Configuration
VITE_FIREBASE_API_KEY=your_firebase_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

> ⚠️ **Never commit your `.env` file to version control.** It is already listed in `.gitignore`.

For full setup instructions and where to obtain each key, see [`SETUP.md`](SETUP.md).

---

## 📁 Project Structure

```
LipiSutra/
├── .github/
│   └── workflows/
│       └── ci.yml           # GitHub Actions CI pipeline
├── api/                     # Server-side Gemini proxy routes (Vercel, Docker API, Vite dev)
│   ├── _lib/                # Shared proxy rate-limit, validation & OCR pipeline
│   ├── analyze.js           # POST /api/analyze
│   └── translate.js         # POST /api/translate
├── tests/                   # Node built-in unit & proxy smoke tests
├── public/                  # Static assets
├── src/
│   ├── components/          # Reusable UI components (AuthModal, PublicView, HistorianView, MuseumView, MapSection, etc.)
│   ├── services/            # API & Firebase integration layer
│   │   ├── geminiClient.js  # /api/* fetch client
│   │   ├── gemini.js        # Document analysis client
│   │   ├── translate.js     # Translation client
│   │   ├── tts.js           # Web Speech API text-to-speech service
│   │   └── firebase.js      # Firebase Auth & Firestore transactions
│   ├── utils/               # Utility functions (diff, document normalization, image validation/compression)
│   └── App.jsx              # Root component
├── server.js                # Node HTTP server for /api/* and /healthz in Docker production
├── .env.example             # Environment variable template
├── .dockerignore
├── .gitignore
├── Dockerfile               # Multi-stage build (builder, non-root api, unprivileged Nginx)
├── Dockerfile.dev           # Development container with Vite HMR
├── docker-compose.yml       # Docker Compose configuration
├── firebase.json            # Firestore rules & indexes configuration
├── firestore.rules          # Cloud Firestore security rules
├── firestore.indexes.json   # Firestore composite index definitions
├── nginx.conf               # Nginx config for production container
├── nginx-security-headers.conf
├── index.html
├── package.json
├── vite.config.js
├── SETUP.md                 # Detailed setup & requirements guide
├── CONTRIBUTING.md          # Contribution guidelines
├── LICENSE                  # MIT License
└── README.md
```

---



## 🤝 Contributing

We welcome contributions! Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting a pull request.

1. Fork the repository
2. Create your feature branch: `git checkout -b feature/your-feature-name`
3. Commit with clear messages: `git commit -m "feat: add XYZ feature"`
4. Push to your branch: `git push origin feature/your-feature-name`
5. Open a Pull Request

---

## 🔗 Links

- 🌐 **Live Demo:** [lipi-sutra.vercel.app](https://lipi-sutra.vercel.app/)
- 💻 **GitHub:** [github.com/prachi-satbhai0741/LipiSutra](https://github.com/prachi-satbhai0741/LipiSutra)

---

## 👥 Team

Built with ❤️ for the **Indian OpenSource Community Hackathon 2026**

> *"Building technology that serves humanity, heritage and history."*

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

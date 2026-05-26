# ⚓ OP Table — One Piece TCG Online

Play One Piece Card Game online with your physical cards via webcam.
Real-time video, authoritative game state, and an AI card scanner — all in the browser.

---

## Architecture

| Service | Stack | Port |
|---------|-------|------|
| **API** | Node.js + Fastify + TypeScript | `3001` |
| **CV Service** | Python + FastAPI + OpenCV | `8000` |
| **Web** | Next.js (App Router) + React | `3000` |
| **PostgreSQL** | Postgres 16 | `5432` |
| **Redis** | Redis 7 | `6379` |
| **Coturn** | TURN/STUN for WebRTC | `3478 / 5349` |

```
apps/
├── api/          # Fastify REST + WebSocket API
├── cv-service/   # Python card scanner service
└── web/          # Next.js frontend

packages/
└── shared/       # Shared TypeScript types
```

---

## Prerequisites

- **Node.js** ≥ 20
- **npm** ≥ 10
- **Python** ≥ 3.12
- **Docker** + **Docker Compose** v2

---

## Quick Start

### 1. Clone and install dependencies

```bash
git clone https://github.com/FelipeNobreC/OP-Table.git
cd OP-Table
npm install
```

### 2. Configure environment variables

```bash
# API service
cp apps/api/.env.example apps/api/.env

# CV service
cp apps/cv-service/.env.example apps/cv-service/.env

# Web (frontend)
cp apps/web/.env.local.example apps/web/.env.local
```

Edit each `.env` file with your values:
- Set a real `POSTGRES_PASSWORD`
- Add your **Supabase** project URL and keys
- Set a strong `COTURN_SECRET` (must be the same in `.env` and `coturn/turnserver.conf`)

### 3. Start infrastructure with Docker Compose

```bash
# Start all services (PostgreSQL, Redis, Coturn, API, CV)
docker compose up -d

# Or start only the infrastructure (run API/web locally during development)
docker compose up -d postgres redis coturn
```

### 4. Run database migrations

```bash
cd apps/api
npx prisma migrate deploy
# or for development
npx prisma db push
```

### 5. Sync card database

```bash
npm run sync:cards --workspace=apps/api
```

### 6. Start development servers

```bash
# Start API and web concurrently (from root)
npm run dev

# Or individually:
npm run dev --workspace=apps/api
npm run dev --workspace=apps/web

# Python CV service
cd apps/cv-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

---

## Health checks

```bash
# API
curl http://localhost:3001/health

# CV Service
curl http://localhost:8000/health
```

---

## npm Scripts (root)

| Command | Description |
|---------|-------------|
| `npm run dev` | Start API + Web in watch mode |
| `npm run build` | Build all workspaces |
| `npm run test` | Run all tests |
| `npm run lint` | Lint all TypeScript files |

---

## Implementation Roadmap

| Step | Feature | Status |
|------|---------|--------|
| 1 | Project setup & base infrastructure | ✅ Done |
| 2 | Authentication & user profile | ✅ Done |
| 3 | Card database sync & cache | ✅ Done |
| 4 | Deck builder API | ✅ Done |
| 5 | Public rooms (API + WebSocket) | ✅ Done |
| 6 | WebRTC video + signaling | ✅ Done |
| 7 | Authoritative game state + reconnection | ✅ Done |
| 8 | Computer vision scanner service | ✅ Done |
| 9 | Scanner integration in session | ✅ Done |
| 10 | Moderation, rate limiting, security | ✅ Done |
| 11 | Complete frontend | ✅ Done |

---

## Supabase Setup

1. Create a project at [supabase.com](https://supabase.com)
2. Enable **Email Auth** in Authentication → Providers
3. From **Project Settings → API**, copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL` (in `apps/web/.env.local`)
   - `anon / public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY` (in `apps/web/.env.local`)
   - `JWT Secret` → `SUPABASE_JWT_SECRET` (in `apps/api/.env`)
4. The API validates JWTs issued by Supabase — no passwords are stored in our DB

---

## WebRTC Notes

Coturn is configured with **time-limited credentials** (HMAC-based).
The API generates temporary TURN credentials via `GET /api/rtc/ice-servers`.
These expire after 1 hour and are tied to the user's session.

For **production**, set `external-ip` in `coturn/turnserver.conf` to your server's public IP.

---

## Contributing

See [prompts_implementacao_optcg.md](./prompts_implementacao_optcg.md) for the full implementation spec.
Each step is designed to be implemented and tested independently before moving to the next.

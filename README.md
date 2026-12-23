# HelloJi

One Hello. Endless Possibilities. An adults-only (18+) site for one-to-one video, voice and text chat with strangers.

## Run it with Docker

```bash
docker compose up --build
```

Open http://localhost:5173 in two different browsers (or one normal and one private window) and press Start in both.
The admin app is at http://localhost:5173/admin/.

## Run it without Docker

You need Node 22+, PostgreSQL, Redis and Coturn running locally. Copy `.env.example` to `.env` and uncomment the last section.

```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

`db:migrate` reads `DATABASE_URL` from your shell, not from `.env`. The admin app is then at http://localhost:5174/admin/.

## Create the first admin

With Docker:

```bash
docker compose exec -e ADMIN_PASSWORD='at least 12 characters' server node dist/create-admin.js you@example.com
```

Without Docker:

```bash
ADMIN_PASSWORD='at least 12 characters' npm run admin:create -- you@example.com
```

## Tests

`npm run test:unit`, `npm run test:integration` (needs `TEST_DATABASE_URL` and `TEST_REDIS_URL`), `npm run test:e2e` (needs Postgres, Redis and Coturn).

## Status

Not ready for the public yet. Still to do: test the Docker, Nginx and production setup, load testing, a Grafana dashboard,
and the API, WebSocket, testing and deployment guides (some files already refer to `docs/DEPLOYMENT.md` and `docs/TESTING.md`).
Before launch it also needs a real age-check provider, people to review reports, email (SMTP) and legal review of the terms and privacy pages.

More detail: `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/DATABASE.md`.

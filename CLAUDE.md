# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Express 5 + TypeScript (ESM, strict) **HPP microservice** for Fundacion Valle del Lili: synchronization of the postpartum hemorrhage (hemorragia posparto, HPP) care record from the mobile app. Persists to SQL Server. One microservice per business area: accounts, installations and catalogs live in the separate repo `Back_FVL_Login`. Code identifiers, messages and most comments are in Spanish; file-level JSDoc is in English or Spanish.

Cross-service contract with `Back_FVL_Login` (change both or neither):

- **Access token**: HPP only *verifies* it (`src/domain/token-service.ts`, RS256) with only Login's public key (`JWT_PUBLIC_KEY` / `JWT_PUBLIC_KEY_FILE`, selected by the token's `kid`) plus `JWT_ISSUER` and `JWT_AUDIENCE`; HS256 with a shared `JWT_ACCESS_SECRET` is a deprecated transition path, rejected in `prd`, and checks `purpose: 'access'` and the `sub`, `email`, `sid` claims. It never signs one (tests sign with `tests/helpers/token-de-prueba.ts`).
- **API key**: issued by login, stored as SHA-256 in `dbo.api_key`; HPP only reads it (`api-key.repository.ts`) and requires the `hpp:sync` permission (`PERMISOS.hppSync`).
- **Database**: same SQL Server database. Login owns `db/init/00`–`06` (accounts, catalogs, API keys); this repo owns `07` onward. HPP tables have foreign keys to `dbo.usuario` and `dbo.catalogo_municipio`, so `npm run db:init` refuses to run if login's tables are missing.

## Commands

- `npm install` — first time (there is no lock file yet); afterwards `npm ci`. Node >= 24.
- `npm install --save-dev fast-check@^4` — property-based tests need it (not in `package.json` yet).
- `npm run dev` — `tsx watch src/index.ts`; `npm run build` / `npm start` — compile to `dist/` and run.
- `npm run typecheck`, `npm run lint`, `npm run format` / `format:check`
- `npm test` — Vitest (`tests/**/*.test.ts`); single file: `npx vitest run tests/unit/hpp/sync-service.test.ts`; single test: add `-t "name"`. Property tests run 100 cases locally and 1000 when `CI` is set (`tests/helpers/property.ts`).
- `npm run test:coverage` — enforces 80% lines/functions/branches/statements.
- `npm run verify` — typecheck + lint + coverage.
- `npm run db:init` — applies `db/init/07`–`09` to the database in `DB_DATABASE` (never creates it). SQL Server integration tests (`tests/integration/hpp-sql.test.ts`) are skipped unless `HPP_TEST_DB_HOST` is set.
- Copy `.env.example` to `.env` (never versioned); compose needs `DB_USER`, `DB_PASSWORD` and `JWT_PUBLIC_KEY` (Login's public key; generate a dev pair with `npm run llaves:generar` in `Back_FVL_Login`). Compose maps the API to host port 3001 so it can run next to login (3000).

## Architecture

Layered with dependency injection; no shared mutable state, functional style (factories `createX(deps)` returning objects, no classes).

- `src/index.ts` — composition root (config, pool, unit of work, services, `createApp`, graceful shutdown). Excluded from coverage.
- `src/app.ts` — `createApp(AppDeps)`; business routes mount under `/backend/{ambiente}/v{apiVersion}`; `/`, `/health` and `/health/ready` also exist at root.
- `src/domain/hpp/` — sync: `types.ts`, `canonical.ts` (canonical JSON + SHA-256 fingerprint), `sync-service.ts` (idempotent append-only `PUT`, optimistic version check, results `creada|actualizada|repetida|conflicto`), `ownership-policy.ts`. It talks to a `UnitOfWork` port; `src/infrastructure/database/hpp-unit-of-work.ts` implements it over `mssql` (one transaction, `XACT_ABORT`, row lock on the visit, deadlock retry).
- `src/domain/{api-key-service,token-service,entities,ports}.ts` — validation of the client credentials issued by login (read only).
- `src/domain/health-service.ts`, `src/shared/graceful-shutdown.ts`, `src/shared/runtime-stats.ts` — readiness probe, ordered shutdown, periodic runtime report; wired only in `src/index.ts`.
- `src/http/` — routes, controller, zod validators, middlewares. Responses go through `http-response.ts` with shape `{ message, error, code, data }`; errors are `AppError` handled by `middlewares/error-handler.ts`.
- `tests/fixtures/hpp-sync-contract.json` — contract shared with the mobile app (same file in both repos). `tests/helpers/hpp-contract-doubles.ts` replays it through the real middleware chain; `tests/integration/hpp-sync.contract.test.ts` replays it with supertest. Changing the contract means changing the fixture in both repos.
- `infra/` and `docs/{cambios,incidentes,resiliencia,runbooks}/` — platform templates (never run against real servers): `deploy/` (deploy agent by image digest, host helper `hpp-set-image`), `systemd/`, `ansible/` (qas/prd inventories with `REEMPLAZAR-*` placeholders only), `observability/` (Fluent Bit, `alarms.md` AL-01..AL-16, CloudWatch canary), `backup/` (SQL Server backups, primary replica only) and `dr/`. No secrets or real addresses in the repo: secrets enter as Podman secrets or 0600 files from the secret manager. Change records need `Aprobado por:` before the agent deploys.

Request security chain on `PUT /hpp/atenciones/:atencionId` (see `routes/hpp.routes.ts`): per-origin rate limit → API key with `hpp:sync` → Bearer JWT → per-installation rate limit → concurrency limiter (503 + `Retry-After`) → strict body parser (1 MiB, 413) → controller. Logging goes through the allow-listed logger and `middlewares/request-log.ts` (never log bodies, identity or clinical data).

## Conventions

- Strict TS, no `any`; use `unknown` at input boundaries and narrow via zod.
- Every file starts with a JSDoc block: description, `@author`, `@version`.
- Imports use `.js` extensions (ESM/NodeNext).
- No patient identity fields anywhere (name, document, phone...). Tokens, API keys and secrets never go in the database, logs or the repository.
- Repository commits carry no AI attribution (RNF-31).

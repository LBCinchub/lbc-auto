# LBC Auto

LBC Auto is a web app for independent auto repair shops. It covers customers and vehicles, repair orders, estimates and invoices, appointments, payments, and an AI diagnostics assistant. Each shop's data is kept separate by shop, and shops must never see or change another shop's data.

The app is deployed at https://lbchub.tech. This repository holds the source code only; it does not hold any shop's stored data, and no change here touches the live Base44 backend or any shop's records.

## Stack

- Vite + React 18 (JavaScript, with some TypeScript in server functions and shared helpers)
- Base44 for the backend: entities, server functions and workflows (see `base44/`)
- Tailwind CSS and shadcn/ui components
- Node.js built-in test runner (`node:test`) for the tests in `tests/`

## Install and run locally

Prerequisites: Node.js 22 or later (22.18 or later is required to run the tests, because some tests import TypeScript helpers) and npm.

```bash
npm install
npm run dev     # start the Vite dev server
npm run build   # production build
npm run preview # serve the production build locally
```

Other useful commands:

```bash
npm test        # run the tests in tests/*.test.mjs
npm run lint    # ESLint
npm run typecheck
```

## Configuration

Copy `.env.example` to `.env` and fill in the values for your environment. Do not put real secret values in `.env.example`, and do not commit a real `.env` file.

- `VITE_BASE44_APP_ID` — the Base44 app id used by the web client (required).
- `VITE_BASE44_FUNCTIONS_VERSION` — Base44 functions version, defaults to `v1`.
- `VITE_BASE44_APP_BASE_URL` — base URL of the app, when it is not the default.
- `BASE44_LEGACY_SDK_IMPORTS` — build-time flag read by `vite.config.js` (set to `1` only for the legacy SDK import path).
- `OPENAI_API_KEY` and `STRIPE_SECRET_KEY` — server-side secrets used by Base44 functions. Set them as Base44 secrets, not in a local `.env` file.

How the app is opened matters for sign-in: Base44 embed links pass an access token in the URL (`?access_token=...`). The client reads it once from the URL, stores it in localStorage, and removes it from the address bar (see `src/lib/app-params.js`). Do not remove the URL step — localStorage alone does not cover the first time the app is opened from an embed link.

## Repo layout

```
src/                  React app: App.jsx, pages, components, api and lib
  api/                Base44 client (src/api/base44Client.js)
  lib/                app parameters, helpers, AI chat request
  pages/              app pages, including the public WebBookingWidget
  components/         shared UI and feature components
base44/
  entities/           data schemas for customers, vehicles, repair orders,
                      estimates, invoices, appointments, payments and more
  functions/          server-side functions (Deno/TypeScript entry points)
  workflows/          Base44 workflow definitions
  shared/             helpers shared by server functions and tests
tests/                Node test files (*.test.mjs) and helpers
.github/workflows/
  ci.yml              CI: install, build and test on pushes and PRs to main
  main.yml            existing commit-tagger workflow (unchanged)
```

Public pages that must keep working without a login include the web booking widget (`/WebBookingWidget`), the customer portal (`/CustomerPortal`) and the landing page. That is why the Base44 client in `src/api/base44Client.js` uses `requiresAuth: false` even though its comment says authentication is required — flipping it to `true` would break public booking. See `src/App.jsx` for the full list of public paths.

## Tests

```bash
npm test
```

Tests use Node's built-in runner (`node:test` and `node:assert/strict`) and live in `tests/*.test.mjs`. Some tests import TypeScript helpers from `base44/shared/` and `src/lib/`, so they need Node 22.18 or later (type stripping). There is no separate test framework or test dependency to install.

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run build` and `npm test` on pushes and pull requests to `main`.

## Working on this repo

- Work on a branch and open a pull request to `main`. Do not push to `main` directly and do not merge your own pull request without review.
- Do not change, delete or rewrite anything that touches stored data: no entity schemas, no data-migration logic, and no changes to functions that read or write repair orders, invoices, customers, estimates, appointments or payments. Every shop's data stays separate and untouched.
- Do not change any live deployment or Base44 setting — only the code in this repo.

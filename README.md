# Oikeeper

A self-hosted personal finance tracker: record what you earn and spend, set budgets, automate recurring
items, see where the year went, and optionally pull transactions straight from your bank.

The name joins *oikos*, Greek for household and the root of "economy", with *keeper*: a bookkeeper for the house.

## Features

- **Month view** with a quick-add bar, a spending ring and budget progress per category.
- **Budgets:** a monthly limit per spending category, with a pacing hint for the days left.
- **Recurring items:** salary, rent and subscriptions post themselves on their day; pause or resume any time.
- **Projection:** any future month shows expected income, recurring costs and estimated day-to-day
  spending, based on the average of the last three complete months.
- **Trends:** income against spending by month, savings rate, and spending by category for the year.
- **Bank sync (optional):** connect an account through an open banking aggregator, fetch transactions,
  and file them from a review list grouped by payee.
- Light and dark themes, and a layout that works on a phone.

## Stack

- **Client:** Vue 3, Vite, TypeScript, plain CSS (`client/`)
- **API:** Node 24 and Express 5, run directly from TypeScript with no build step (`server/`)
- **Database:** MariaDB; tables are created on first start
- **Packaging:** Docker and Docker Compose

## Run it with Docker

No Node or MariaDB needed, only Docker:

```bash
docker compose up --build
```

Open http://localhost:8080. To load a demo account with a year of example data:

```bash
docker compose exec app node scripts/seed-demo.mjs
```

The demo sign-in is at the top of `scripts/seed-demo.mjs`. The database lives in a Docker volume, so it
survives restarts. `docker compose down` stops everything; add `-v` to delete the data as well. Set
`OIKEEPER_PORT` to use a port other than 8080 and `OIKEEPER_DB_PASSWORD` to change the database password (the
database is not reachable from outside the containers).

## Run it for development

Needs Node 24 and a MariaDB server.

```bash
cp .env.example .env   # then set DB_USER (and host/password if not using the socket)
npm install
npm run dev            # web on http://localhost:5173, API on :3001
```

Create the database once: `CREATE DATABASE expense_tracker CHARACTER SET utf8mb4;`

`npm run seed`, while `npm run dev` is running, adds the demo account.

To run a production build without Docker: `npm run build`, then `npm start` serves the API and the built
client from one server on `API_PORT`. Serve it over HTTPS: in production the session cookie is `Secure`.

## Bank connection (optional)

Bank sync uses [Enable Banking](https://enablebanking.com), a licensed account information provider.
Access is read-only, and bank credentials are only ever entered on the bank's own pages.

1. Register an application at enablebanking.com and download its private key (`.pem`) into this folder.
2. Set `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_KEY_FILE` and `BANK_REDIRECT_URL` in `.env`.
3. Open **Bank** in the app, pick a bank and approve access.

Production applications only redirect to `https` addresses. For a local install, put a self-signed
certificate in `.certs/` (`localhost-cert.pem` and `localhost-key.pem`): the server then also listens on
`https://localhost:5174` and forwards the bank's redirect to the app, so the redirect URL becomes
`https://localhost:5174/bank/callback`.

Key files, `.env` and `.certs/` are ignored by git.

## How it works

- **Auth:** passwords are hashed with scrypt; sessions are random tokens in an HttpOnly, SameSite cookie,
  stored hashed. State-changing requests must come from the same origin.
- **Recurring items** become normal entries once their day arrives. Each item remembers the last month
  it posted, so deleting an entry does not bring it back, and pausing skips the paused months.
- **Bank import never duplicates.** Every bank transaction seen is recorded with a stable key (the bank's
  reference, or a hash of its contents when the bank sends none), so overlapping fetches are safe.
- **Payee matching:** card descriptions such as `SHOP NAME TOWN CC` are reduced to the shop, so one rule
  covers every branch. Bank-specific quirks, such as look-alike letters from another alphabet, are stored
  as per-account settings, not in code.
- **Bank payments and recurring items merge.** A payment can be linked to a recurring item: that month's
  entry takes the bank's real amount and date, so rent or salary is never counted twice.
- **Money** is summed in whole cents to avoid floating-point drift.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API with reload and the Vite dev server |
| `npm run build` | Build the client into `dist/` |
| `npm start` | Serve the API and built client |
| `npm run typecheck` | Type-check the client |
| `npm run seed` | Create the demo account through the running API |

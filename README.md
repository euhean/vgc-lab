# VGC Lab

**Live demo:** https://vgc-lab-taupe.vercel.app
(The API runs on a free tier that stops it when idle; a scheduled job keeps it awake.)

A team builder and damage calculator for Pokémon VGC (Scarlet/Violet, doubles at level 50).
Create an account, build teams from the full Pokédex, save them, and compare them against
other teams: speed order, damage between every move and every target, and type matchups.

## Features

- **Accounts**: sign up with username, email and password. Short-lived JWT access tokens with
  rotating refresh tokens, and rate-limited login.
- **Two-factor authentication and recovery codes**: optional 6-digit codes from an authenticator
  app (TOTP), and single-use recovery codes to reset a forgotten password or log in without the
  phone. No email service is needed.
- **Teams**: create, rename, edit and delete teams. Teams are stored in Pokémon Showdown's
  text format, so they reload exactly as you left them and can be imported from or exported
  to Showdown.
- **Pokédex**: search every Pokémon available in Scarlet/Violet by name and filter by type.
- **Set editor**: ability, item, nature, Tera Type and moves, plus shiny, level, EVs and IVs with
  the final stats shown live. Only abilities the Pokémon has and moves it can learn in
  Scarlet/Violet are accepted; an imported team with anything else is marked in red and can't be
  saved until it's fixed.
- **EV optimizer**: set the benchmarks a Pokémon must hit and get the spread that meets all of
  them with the fewest EVs, the way competitive players build spreads by hand:
  - outspeed or underspeed (Trick Room) a target, with Speed stages and Tailwind;
  - survive one or two of a chosen attack, with stat stages and ability-aware Intimidate;
  - OHKO or 2HKO a target with one of your moves.

  Items and abilities go through the damage calc (Assault Vest, Choice items, Booster Energy…),
  KO odds use every damage roll, and Focus Sash, Sturdy and Sitrus Berry are accounted for.
  It can compare every nature and lowers the Speed IV for Trick Room when needed.
- **Hover details**: hovering a move shows the damage formula with the real numbers plugged in,
  the modifiers that apply and the damage range against a chosen target; status moves show
  their effect instead. Abilities, items and the moves in a battle show what they do. The
  details are drawn on top of the page and placed where they fit, so they never get cut off.
- **Team comparison**: singles or doubles, weather, terrain, Trick Room, Tailwind, screens,
  Helping Hand and Terastallization, with three views:
  - Speed: turn order for both teams.
  - Damage: every damaging move against every opposing Pokémon.
  - Types: weakness and resistance chart for both teams.
- **Meta threats**: the most used Pokémon of a format, from Smogon's monthly usage statistics,
  ranked by how much trouble they give your team. Each one is built with its most common set
  and matched against every member of your team: how hard it hits, how hard you hit back and
  who moves first. The top six can become an opponent team in one click, ready for the
  comparison panel and the EV optimizer.
- **Battles against an AI**: play one of your teams against another, turn by turn, with team
  preview, targets, Terastallization and switches, while an AI plays the opponent. Battles run
  in Pokémon Showdown's own simulator on the server and stream to the browser over a WebSocket.
- **Win rates**: the AI plays both sides 50 to 500 times and the app reports the win rate with a
  95% confidence interval (Monte Carlo simulation).
- **Share links**: publish a read-only link to a team that anyone can open without an account,
  copy as a Showdown paste or save to their own teams.

## Tech stack

| Part | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router |
| Pokémon logic | [@smogon/calc](https://github.com/smogon/damage-calc), [@pkmn/data and @pkmn/dex](https://github.com/pkmn/ps), @pkmn/sets, @pkmn/img |
| Backend | Python 3.13, FastAPI, SQLAlchemy 2, Pydantic, Alembic |
| Database | PostgreSQL |
| Data pipeline | Python ETL run monthly by a scheduled GitHub Actions workflow |
| Battle simulator | [@pkmn/sim](https://github.com/pkmn/ps) on Node.js, streamed over WebSockets; @pkmn/client and @pkmn/view in the browser |
| Auth | JWT (PyJWT) with bcrypt password hashing |
| API contract | OpenAPI schema → TypeScript types (openapi-typescript, openapi-fetch) |
| Tests | pytest (API and migrations), Vitest (calc and team logic), Playwright (end to end) |
| DevOps | Docker, Docker Compose, GitHub Actions |

Damage, speed and EV calculations run in the browser, where the Showdown libraries live. The API
handles accounts, team storage, the usage statistics loaded by the data pipeline, and battles,
which it runs in Node.js child processes.

```
frontend/            React app
  src/lib/           Pokédex, team and battle logic (unit tested)
  src/api/           API client and types generated from the backend's OpenAPI schema
  src/components/    Pokédex, set editor, move tooltip, comparison panel
  src/pages/         Login, home and team pages
  e2e/               Playwright end-to-end test
backend/             FastAPI app
  app/routers/       /auth, /teams, /shared and /meta endpoints
  app/usage_stats.py Usage statistics pipeline (Smogon → PostgreSQL)
  app/simulator.py   Starts and talks to the battle simulator processes
  sim/               Battle simulator in Node.js: heuristic AI, live battles, win rates
  migrations/        Alembic database migrations
  tests/             API and migration tests
```

## Run it with Docker

```bash
docker compose up --build
```

Then open http://localhost:5173. The API docs are at http://localhost:8000/docs.

## Run it for development

Requirements: Python 3.13, Node 22 and a PostgreSQL database.

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
(cd sim && npm install)       # the battle simulator
cp .env.example .env          # set DATABASE_URL and JWT_SECRET
alembic upgrade head          # create or update the database tables
uvicorn app.main:app --reload

# Frontend (in another terminal)
cd frontend
npm install
cp .env.example .env          # VITE_API_URL=http://localhost:8000
npm run dev
```

## Tests

```bash
cd backend && pytest              # API, migrations and battle endpoints
cd backend/sim && npm test        # battle simulator and AI
cd frontend && npm test           # calc and team logic
cd frontend && npm run test:e2e   # full flow in a browser; needs the app running (docker compose up)
```

GitHub Actions runs on every push: the backend and frontend tests, the linter, the production
build, the end-to-end test against the Docker Compose stack, and an API contract check.

## Usage statistics pipeline

The meta threat finder reads Smogon's monthly usage statistics from the database. A pipeline
in `backend/app/usage_stats.py` loads them, in three steps kept as separate functions:

1. **Extract**: find the newest month with a report for the format and download its "chaos"
   JSON (Smogon has served it both plain and gzipped, so both are read).
2. **Transform**: the report holds rating-weighted counts, not shares. Every set has exactly one
   ability, so a Pokémon's ability weights add up to its total, which turns every move, item,
   spread and Tera type weight into the share of its sets that have it. The 100 most used
   Pokémon are kept, with their most common entries; empty move slots are dropped.
3. **Load**: replace that month's report in one transaction. Loading the same month twice gives
   the same result, so the job can be rerun safely.

```python
def transform(chaos: dict[str, Any]) -> Report:
    ...
    total = sum(entry["Abilities"].values())
    sets = {key: top(weights, total, KEEP[key], EMPTY.get(key)) for key, weights in lists.items()}
```

A scheduled GitHub Actions workflow (`.github/workflows/usage-stats.yml`) runs it a few times
early each month, when Smogon publishes the previous month, for Regulation I, the last official
Scarlet/Violet format (`gen9vgc2026regi` on Smogon). Months with fewer than 1,000 rated battles
are skipped: once a format is replaced its ladder empties, and a month with a few dozen battles
says nothing about what is popular. The job needs the production database URL as a repository
secret named `DATABASE_URL`, and can also be started by hand from the Actions tab.

```bash
cd backend
python -m app.usage_stats --format gen9vgc2026regi --rating 1630      # download and load
python -m app.usage_stats --format gen9vgc2024regg --month 2026-10 \
  --file tests/fixtures/chaos-gen9vgc2024regg-1630.json               # load a file offline
```

The API serves the loaded reports at `GET /meta/reports` and `GET /meta/reports/{id}`. The
threat ranking itself runs in the browser (`frontend/src/lib/meta.ts`), next to the damage calc:

```ts
// threat score = usage × (average damage it deals − average damage it takes) / 100
score: (p.usage * (hitsYou - youHit)) / 100,
```

Ranking 30 threats against a full team takes about 1,400 damage calcs, a few hundred
milliseconds, and runs once per report.

## Battle simulator

Battles run in [`@pkmn/sim`](https://github.com/pkmn/ps), Pokémon Showdown's simulator, which is a
JavaScript library. The API is Python, so it starts the simulator as Node.js child processes and
talks to them over pipes, one JSON message per line (`backend/app/simulator.py`):

- **Live battles** share one long-lived process (`sim/live.mjs`). Each message carries a battle
  id, and a reader task routes it to that battle's queue.
- **Win rates** start a short-lived process per request (`sim/simulate.mjs`). They are CPU bound,
  so running them apart keeps live battles responsive, and a semaphore limits how many run at once.

### Live battles over WebSockets

`/battles/live` relays a battle between the browser and the simulator. Browsers can't send an
`Authorization` header when opening a WebSocket, so the first message authenticates, and the
connection closes with code 4401 when the token is invalid:

```
→ {"token": "<access token>", "team_id": 1, "opponent_team_id": 2}
← {"type": "chunk", "data": "|request|{...}"}       Showdown protocol, from your side
→ {"type": "choose", "choice": "move 1 2, move 3"}
← {"type": "end", "winner": "p1"}
```

Closing the connection forfeits the battle. In the browser, `@pkmn/client` tracks the battle state
from the protocol, `@pkmn/view` writes the readable log and builds valid choices.

### The AI

The AI (`sim/ai.mjs`) is a heuristic, simple enough to explain in a few lines. Every turn, each
active Pokémon scores each move against each target and uses the best one:

```js
// Estimated share of the target's remaining HP: the damage formula with base power, stats and
// stat stages, STAB, type effectiveness and accuracy.
const base = Math.floor(Math.floor((Math.floor((2 * level) / 5 + 2) * power * attack) / defense) / 50) + 2;
return Math.min(1, (base * stab * effectiveness * accuracy) / target.hp);
```

Spread moves add up every foe they hit, minus the damage to the ally. Fake Out is used on the
first turn out, Tailwind when the side has none, Trick Room when the side is slower, sleep and
status moves on healthy targets, and Protect now and then, never twice in a row. It
terastallizes when its best move matches its Tera type and never switches by choice. It reads
the battle state directly, so it knows the opponent's sets. It wins 97% of games against
Showdown's random player, and about half of a mirror match.

### Win rates

`POST /battles/simulate` plays up to 500 games with the AI on both sides, about 20 ms each, and
returns the win rate with a 95% Wilson score interval. The Wilson interval stays between 0% and
100% and stays accurate for lopsided matchups, where the usual normal approximation doesn't:

```python
centre = (p + z * z / (2 * n)) / (1 + z * z / n)
margin = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
```

Each battle's seed is drawn from one starting seed, so a run with a fixed seed is reproducible,
which the tests rely on.

## Two-factor authentication

With two-factor on, logging in takes two steps. A correct password doesn't return tokens yet,
but a **login ticket**: a JWT that lasts 5 minutes and is marked as a ticket, so it can't be used
as an access token (nor an access token as a ticket). The ticket and a code then get the tokens:

```
POST /auth/login       {"login": "ash", "password": "…"}  → {"two_factor_required": true, "ticket": "…"}
POST /auth/login/2fa   {"ticket": "…", "code": "492039"}  → {"access_token": "…", "refresh_token": "…"}
```

- **Codes are computed, not stored.** `accepted_totp_step` in `app/security.py` works out the
  expected code for the current 30-second window, and the windows on either side for clocks that
  drift, and compares in constant time.
- **Each code works once.** The user's last accepted window is saved, and codes from it or
  earlier are rejected, so a code seen over someone's shoulder can't be replayed.
- **Recovery codes** (`K7QM-2XRD`, without look-alike characters such as 0 and O) are stored as
  SHA-256 hashes, like refresh tokens, and deleted once used. They reset a forgotten password,
  which also logs out every session, or replace the app's code at login.
- **Sensitive changes ask for the password again**: starting the setup and creating recovery
  codes. A stolen session alone can't lock the owner out or create codes to take over the account.
  Turning two-factor off needs a current code.
- **Every failed password, code or recovery attempt counts towards the same per-IP rate limit**,
  so the million possible codes can't be tried one by one. Recovery answers the same for an
  unknown user and a wrong code, so it can't be used to find out who has an account.

Logging in or refreshing also deletes the user's expired refresh tokens, so the table only keeps
live sessions. Revoked tokens that haven't expired stay, because reuse detection needs them.

## Changing the database or the API

- **Database:** after changing a model in `backend/app/models.py`, create a migration with
  `alembic revision --autogenerate -m "describe the change"` and review it. A test fails if
  the models and migrations get out of sync. The API container applies pending migrations on start.
- **API:** after changing an endpoint or schema, regenerate the frontend types:
  ```bash
  cd backend && python -m scripts.export_openapi ../frontend/openapi.json
  cd frontend && npm run gen:api
  ```
  The TypeScript build fails wherever the frontend no longer matches the API, and CI fails if
  the generated files weren't updated.

## Design decisions

- **Pokémon calculations run in the browser.** The Smogon calc and the Showdown data are
  JavaScript libraries, so the damage, speed and type logic lives in the frontend, next to the
  UI that uses it. The API stays small: accounts and team storage.
- **Teams are stored as Showdown text.** It's the format players already use, it makes import
  and export free, and it keeps the database to one text column per team.
- **No Web Worker for the damage table.** A full 6v6 table is up to 144 calcs. Measured at
  13–36 ms, so it is memoized instead of moved to a worker, which would have duplicated the
  Pokédex data in a second bundle.
- **Short access tokens, rotating refresh tokens.** Access tokens last 15 minutes, so a leaked
  one is useful only briefly. Refresh tokens are single-use and stored as SHA-256 hashes; if an
  already used one comes back, every session of that user is revoked, since it may have been
  stolen. They're kept in the browser's storage rather than an httpOnly cookie because the
  frontend and API live on different domains, where cross-site cookies are unreliable.
- **Two-factor authentication without email.** Codes come from an authenticator app (TOTP,
  RFC 6238), so the server stores one secret per user and never stores codes: it computes the
  expected code from the secret and the clock. A forgotten password is reset with one of ten
  single-use recovery codes instead of an emailed link, which keeps the app free of an email
  provider and a domain to verify; the trade-off is that losing both the password and the codes
  loses the account. See [Two-factor authentication](#two-factor-authentication).
- **Login rate limit in memory.** Ten failed attempts per minute per IP, kept in the API process.
  Successful logins don't count, so retrying a correct password never locks anyone out. That
  fits the single instance this runs on; several instances would need a shared store like Redis.
  The IP comes from Cloudflare's `CF-Connecting-IP` header, which visitors can't forge, rather than
  `X-Forwarded-For`, which they can.
- **Team pages load on demand.** The Pokédex and calc data are several megabytes, so only the
  team pages load them. The first download went from 2.8 MB (612 KB gzipped) to 436 KB
  (137 KB gzipped).
- **The EV optimizer finds the exact minimum, not an approximation.** See
  [How the EV optimizer works](#how-the-ev-optimizer-works).
- **The pipeline stores data; the browser ranks threats.** Threat ranking needs the damage calc,
  which lives in the frontend, and depends on the team being edited, so the API only serves
  the usage data. Each report is stored once, as shares rather than raw weights, so readers
  don't need to know how Smogon weights its counts.
- **Scheduled job in GitHub Actions.** The data changes once a month, so a scheduled workflow is
  enough; a worker or a queue would add infrastructure with nothing to do most of the time.
- **A browser keeps the API awake.** Render stops a free service after 15 minutes without
  requests and can restart it at any time; once stopped, it answers plain requests with a 503
  and only starts again when its waking page runs in a browser. A scheduled workflow
  (`.github/workflows/keep-alive.yml`) opens the health check in headless Chrome every 10
  minutes, which keeps the API awake and wakes it if Render has stopped it. GitHub can run
  scheduled jobs late, so after a restart the first visitor may still occasionally wait.
- **The simulator runs in child processes, not a separate service.** Pokémon Showdown's
  simulator only exists in JavaScript. Running it as child processes of the API keeps one
  deployment and one place for authentication; the cost is Node in the API's Docker image.
- **One API, one database.** Splitting into services would add deployment and coordination work
  with no benefit at this size.

## How the EV optimizer works

The optimizer (`frontend/src/lib/optimizer.ts`) finds the spread with the fewest EVs that meets
every benchmark. Trying every spread is out of reach (33⁶ ≈ 1.3 billion, each needing damage
calcs), so it relies on how stats work.

**Only 33 EV values per stat matter.** At level 50 a stat point costs 8 EVs (4 for the first),
so the values in between are wasted. Instead of hard-coding 0, 4, 12 … 252, it keeps the values
where the stat changes, which also handles other IVs and levels:

```ts
for (let ev = 0; ev <= MAX_STAT_EVS; ev += 4) {
  const value = calcStat(calcGen, stat, base, set.ivs[stat], ev, set.level, set.nature);
  if (value !== last) out.push(ev);
  last = value;
}
```

**Damage is a probability distribution.** A calc returns 16 equally likely rolls, and benchmarks
such as "survive 15 of 16" or "guaranteed 2HKO" are questions about probability. The hits of a
multi-hit move roll independently, so their distributions are convolved into the distribution of
the total. Adding the minimum and maximum rolls would give the range but not how likely each
total is:

```ts
function convolve(a: Distribution, b: Distribution): Distribution {
  const out: Distribution = new Map();
  for (const [x, px] of a) {
    for (const [y, py] of b) out.set(x + y, (out.get(x + y) ?? 0) + px * py);
  }
  return out;
}
```

**Two attacks are not simply added together.** A Sitrus Berry heals a quarter of max HP once HP
falls to half or less, so the second hit's threshold depends on the first roll. `koChance` goes
through each first roll, applies the berry if it activates, and counts the second rolls that
still KO. Focus Sash and Sturdy leave 1 HP after a single hit from full HP, but not against
multi-hit moves:

```ts
let left = Math.max(1, hp - first);
if (traits.sitrus && left <= hp / 2) left += Math.floor(hp / 4);
for (const [second, p2] of dist) if (second >= left) p += p1 * p2;
```

With two hits, "15 of 16 rolls" means at least 15/16 of the 256 roll pairs, not one excluded
roll per hit.

**The search runs in three phases**, because only the bulk benchmarks share a stat:

1. **Speed** depends only on Spe. The first useful value that passes is the cheapest, since more
   EVs never make a Pokémon slower. A tie fails, so outspeeding means creeping by one point. For
   Trick Room, the Speed IV is lowered when 0 EVs are not slow enough.
2. **Offence** depends only on the attacking stat (Atk, SpA, or Def for Body Press). More of it
   never deals less damage, so a binary search finds the cheapest value. A Body Press result
   becomes the minimum Def for the next phase.
3. **Bulk** shares HP between physical and special benchmarks, and more HP can save more or fewer
   Def EVs than it costs, so every HP value is tried. With HP fixed, Def and SpD are independent
   (a move hits one or the other), and survival only improves with bulk, so a binary search finds
   the cheapest of each. The cheapest total wins; among equal totals, the one with the highest
   HP×Def + HP×SpD:

```ts
for (const hp of usefulEvs(current, 'hp')) {
  // for Def and SpD: the first value that passes, at or above the Body Press minimum
  const i = firstPassing(evs, (ev) => allPass(withEvs(spread, { [stat]: ev }), statGoals));
  ...
  if (!best || total < best.total || (total === best.total && bulk > best.bulk)) best = { ... };
}
```

That is about 400 damage-calc rounds instead of 33³ ≈ 36,000 for every HP / Def / SpD
combination, with the same result. The three phases only interact through the Body Press
minimum, so minimising each one minimises the whole spread. The tests check this: one stat point
less in any invested stat fails a benchmark.

Leftover EVs then go to the stats in the order chosen, never into Speed when a Trick Room
benchmark needs it low. With "Compare every nature", the search runs once per nature and the
results are sorted by EV cost. Neutral natures are skipped, since one that lowers an unused stat
is never worse.

**Not modelled yet:** HP-number rules (Sitrus multiples of 4, Life Orb recoil, sandstorm), residual
damage and healing, a Sitrus Berry activating in the middle of a multi-hit move, moves that pick
their category in battle (Shell Side Arm), and Foul Play, which uses the target's Attack.

## API

| Method | Path | Description |
| --- | --- | --- |
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Log in with username or email; returns an access and a refresh token |
| POST | `/auth/refresh` | Swap a refresh token for a new pair (the old one is revoked) |
| POST | `/auth/logout` | Revoke a refresh token |
| GET | `/auth/me` | Current user |
| GET | `/teams` | List your teams |
| POST | `/teams` | Create a team |
| GET | `/teams/{id}` | Get one of your teams |
| PUT | `/teams/{id}` | Update one of your teams |
| DELETE | `/teams/{id}` | Delete one of your teams |
| POST | `/teams/{id}/share` | Create a public share link for one of your teams |
| DELETE | `/teams/{id}/share` | Remove the share link |
| GET | `/shared/{share_id}` | View a shared team (no login needed) |

## Roadmap

- A stronger AI that switches and predicts, for more realistic win rates.
- Pokémon Champions mechanics (stat points instead of EVs and IVs).

## License

MIT. See [LICENSE](LICENSE).

## Disclaimer

This is a non-commercial fan project made for learning. Pokémon and all related names and
images are © Nintendo, Game Freak and The Pokémon Company. Game data and sprites come from
Pokémon Showdown through the MIT-licensed `@pkmn` and `@smogon/calc` packages.

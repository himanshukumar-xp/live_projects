# Decision Log — Bowlful Fit nutrition & base variants (Phases 1–5)

## Phase 1 — Docker & Prisma bootstrap
- Added `docker-compose.yml`: `postgres:16`, container `tableturn-postgres`,
  host port `5432`, database `tableturn_db`, user/password `tableturn`,
  named volume `postgres_data`, `pg_isready` healthcheck.
- Added `.env.example` and `.env` with
  `DATABASE_URL="postgresql://tableturn:tableturn@localhost:5432/tableturn_db?schema=public"`.
- **Deviation (environment):** Docker Desktop is not installed on this machine
  (`docker` is not recognized, no WSL), so `docker compose up -d` / `docker ps`
  could not be run here. Verification was done against a real local PostgreSQL
  listening on the same `localhost:5432` with the same `tableturn_db` and
  credentials, so the identical `DATABASE_URL` and migrations were exercised.
  On any machine with Docker Desktop, `docker compose up -d` provides the
  same database. This substitution must be re-checked with `docker ps` once
  Docker Desktop is installed.
- `npx prisma validate` passed; initial migration `init` applied cleanly.

## Phase 2 — Additive schema change
- Added `enum BaseVariant { REGULAR, LESS_OIL }`.
- `Dish`: added nullable `calories Int?` and `proteinGrams Float?`.
- `DishBasePrep`: added `variant BaseVariant @default(REGULAR)` and widened
  the composite PK to `@@id([dishId, basePrepId, variant])`.
- No model or field was removed or altered (diff inspected before migrating).

## Phase 3 — Safe migration
- **Deviation (tooling):** `prisma migrate dev` refuses to run in a
  non-interactive shell when the `DishBasePrep` primary key changes (it
  requires a confirmation prompt). The identical migration SQL was generated
  with `prisma migrate diff --from-migrations … --to-schema-datamodel …`,
  inspected, saved under
  `prisma/migrations/<timestamp>_add_nutrition_and_base_variants/migration.sql`,
  and applied with `prisma migrate deploy`. `migrate reset` was not used.
- The migration contains only `CREATE TYPE` and additive `ALTER TABLE`
  statements. The single `DROP CONSTRAINT` drops the old primary-key
  constraint so the widened PK can be added; no table, column, or row is
  dropped. Existing rows are filled with `variant = 'REGULAR'` by the column
  default, and legacy dishes keep `calories`/`proteinGrams` = `null`.
- Post-migration row/link counts and IDs were verified unchanged.

## Phase 4 — Bowlful Fit seed
- `prisma/seed-bowlful-fit.ts` upserts brand `bowlful-fit`
  (`colorHex: "#2E7D32"`) under tenant `bowlful-kitchens` (throws if the
  tenant is missing), looks up shared `BasePrep` rows by tenant + code
  (never creates them), upserts dishes `BF101` (non-veg, from
  `BUTTER_CHICKEN_GRAVY`) and `BF102` (veg, from `PANEER_MAKHANI_GRAVY`)
  with nutrition populated and `isVeg` copied from the linked base, and
  links them with `variant = LESS_OIL`.
- Idempotency verified: running the seed twice produced identical
  brand/dish/link counts and no duplicate `BasePrep` rows.

## Phase 5 — Verification & PR prep
- `prisma/verify.ts` checks all 4 brands, legacy null nutrition + `REGULAR`
  links, Bowlful Fit populated nutrition + `LESS_OIL` links, and that no
  `isVeg = true` dish links to a non-veg base. All checks pass.
- PR branch: `feat/db-bowlful-fit-nutrition-variants`; stage only
  `prisma/schema.prisma`, `prisma/migrations/`, and
  `prisma/seed-bowlful-fit.ts`. See `PR_DESCRIPTION.md`.

## Phase 6 — BRD Release 1.0 schema completion (gap analysis 2026-12-24)
- Audited the 5-model schema against BRD LV/DEL/BRD/2026-144 R1–R25, §8–§12
  and Annexure A. Full mapping: `DATABASE_SCHEMA.md`. The old schema had no
  kitchens, users/roles, prices, prep times, packaging, stations, orders,
  tickets, packing, handover, sold-out or import tables, and used
  `onDelete: Cascade` throughout (conflicts with §11.6 "nothing is deleted").
- Expanded `prisma/schema.prisma` to 18 models (Outlet, Station,
  OutletBrand, BasePrepOutletAvailability, User, DiningTable, Order,
  OrderLine, KitchenTicket, PackScan, HandoverAttempt, MenuImportBatch,
  MenuImportRow + new dish columns) with tenant scoping on every aggregate
  root (Annexure A.2) and `Restrict` FKs. Existing models/keys/variant and
  nutrition fields kept for backward compatibility.
- Migration `20261224224751_brd_release1_schema`: generated with
  `prisma migrate diff --from-schema-datasource … --to-schema-datamodel …`,
  inspected, with hand-added backfill for `BasePrep.stationId` (legacy demo
  bases are curry gravies → CURRY), CHECK constraints (4-digit handover
  code R11, non-negative prices/prep/quantities, packed ≤ quantity) and a
  veg-rule trigger (R6: veg dish ⇒ all bases veg, both link and flag
  directions). Applied with `migrate deploy`; no rows dropped.
- Seeds: baseline now creates 2 outlets, 7 canonical stations, per-outlet
  brand rows, priced/prepped/packaged demo dishes and one dev login per
  role (bcryptjs `passwordHash`, dev password `TableTurn@123` — local only).
  Bowlful Fit seed updated for the new required dish fields. Both seeds run
  twice with identical counts.
- Verification: `prisma/verify.ts` extended (veg derivation = ALL bases,
  stations/outlets/roles/prices); new `prisma/brd-verify.ts`
  (`npm run verify:brd`) proves BRD §12.1–12.8 at DB level inside
  rolled-back transactions (shared-base grouping, sold-out across brands,
  veg trigger, duplicate app order, code CHECK + lock fields, promised-time
  rule, cross-tenant invisibility, pack-scan refusal audit, import
  idempotency/row report, delete refusal, day-summary grouping).
  All checks pass; post-run table counts show no test pollution.
- Interpretation decisions (defaults until client answers, BRD §15):
  sold-out is per-outlet (open point 2); tenant-wide roles
  (Administrator/Head Chef/Viewer) have `outletId = null`, kitchen roles
  are tied to one outlet (R1 vs §6 "both kitchens" for Head Chef);
  "10-12" prep range loads as max 12 and "0:12" as 12 (§8, flagged in the
  import contract); app prices blank in the file load as null + flagged
  (open point 4). Order status chain and R23 report definitions are fixed
  in `DATABASE_SCHEMA.md` §§4–5 for the API team.
- Blockers: `BOWLFUL_BRANDS_MENU_09DEC.xlsx` and
  `Bowlful_document_formats.pdf` are not in this workspace (only Annexure
  B's 6 rows), so the real 40-dish/24-base load (R24, due 26 Dec) cannot be
  executed here; the import schema + §8 normalisation contract are ready
  for it. Docker Desktop still absent locally — verified against local
  PostgreSQL at the same `DATABASE_URL` (see Phase 1 deviation).

## Phase 7 — BrandBasePrep + common Veg Mini base + confirmed outlet-wise sold-out (Ananya requirement)
- Gap found: `DishBasePrep` links *dishes* to bases; there was no
  *brand*→base relation, and the sold-out comment still described the
  per-outlet rule as an unresolved default (BRD open point 2).
- Schema: added `BrandBasePrep` (`id` cuid, `brandId`/`basePrepId` FKs
  `Restrict`, `@@unique([brandId, basePrepId])`, timestamps; back-relations
  `Brand.brandBasePreps` / `BasePrep.brandBasePreps`). No `tenantId`
  column — tenant is reached via Brand/BasePrep, exactly as
  `DishBasePrep` reaches it via Dish/BasePrep. Also updated the
  `BasePrepOutletAvailability` comment to state the CONFIRMED rule:
  sold-out is stored per outlet, not per brand (keyed by
  `(outletId, basePrepId)`, no `brandId` column; `BrandBasePrep` carries
  no availability).
- Migration `20261225090000_add_brand_base_prep`: `migrate dev` was NOT
  used (it demands a reset because the Phase-3 migration was hand-adjusted
  after being applied — a reset would lose data). SQL was produced with
  `prisma migrate diff --from-schema-datasource … --to-schema-datamodel …`,
  inspected (single additive `CREATE TABLE "BrandBasePrep"` + indexes +
  2 FKs, nothing else), saved as a migration file and applied with
  `prisma migrate deploy`. No `migrate reset`, no rows touched.
- Seed (`seed.ts`, idempotent): ONE common `VEG_MINI` BasePrep record
  (`name "Veg Mini"`, `isVeg=true`, station CURRY — the station of all
  existing demo bases; requirement did not name a station) plus exactly
  three `BrandBasePrep` upserts — Bowlful, WrapStreet, Desi Dabba — all
  pointing at that same base row. Bowlful Fit is deliberately not linked,
  and no other base was backfilled into `BrandBasePrep`, so the seeded
  table holds exactly those 3 links. No dishes were invented for Veg Mini.
- Verification (all green, run twice for idempotency): `prisma validate`,
  `migrate status` (4 migrations, up to date), both seeds twice with
  identical counts (`BasePrep=4`, `BrandBasePrep=3`, dishes still 6),
  `npm run verify` (now 18 checks incl. single VEG_MINI + 3 links) and
  `npm run verify:brd` (incl. duplicate-link refusal and rolled-back
  HSR-only sold-out with Whitefield unaffected, still 3 links).
  Independently re-checked with raw SQL on the live DB: 1 `VEG_MINI` row,
  3 join rows to the same `basePrepId`, `information_schema` confirms
  `BasePrepOutletAvailability` has `outletId`+`basePrepId` and NO
  `brandId`, `BrandBasePrep` has no sold-out/outlet columns, and the
  `(brandId, basePrepId)` / `(outletId, basePrepId)` unique indexes exist.
  Docs updated: `DATABASE_SCHEMA.md` (§§1, 2, 6, 7, 8) and
  `BACKEND_HANDOFF.md` (ERD, catalogue, §6.4).

# Database schema vs BRD — Gap analysis & Release 1.0 design

Project: TableTurn Release 1.0 · Client: Bowlful Kitchens Pvt. Ltd.
Source: BRD LV/DEL/BRD/2026-144 (14 Dec 2026), sections 5–12, 11, Annexure A.
Stack constraints (Annexure A.1): PostgreSQL + Prisma. This document covers
the database slice only; API/UI behaviour is designed against these tables.

## 1. Gap analysis: what the code had vs what the BRD requires

Before this change `prisma/schema.prisma` had **5 models** — `Tenant`,
`Brand`, `BasePrep`, `Dish`, `DishBasePrep` — plus the Bowlful Fit extension
(`Dish.calories/proteinGrams`, `DishBasePrep.variant REGULAR/LESS_OIL`).
That covers only part of menu setup. Everything else in the BRD was missing:

| BRD need | Had before | Now |
|---|---|---|
| Kitchens HSR/Whitefield (R1/R2, §6) | ✗ no kitchen/outlet model | `Outlet` ×2 seeded |
| Brands once, stoppable per kitchen/day (R2) | Brand only, no per-kitchen switch | `OutletBrand` (isActive, stoppedAt/By) |
| One login/person/kitchen/role, hashed pw (R1, §10) | ✗ | `User` (`Role` enum, outletId, stationId, `passwordHash`) |
| Dish price own-site vs apps, packaging, prep time, LIVE (R4/R7/R8, §8) | ✗ none of these columns | `Dish.priceOwnSite/priceApps/packagingCode/prepTimeMinutes/isLive` |
| Base belongs to one station (R5) | ✗ `BasePrep` had no station | `Station` (7 canonical) + `BasePrep.stationId` |
| Brand → shared base link (Ananya) | ✗ `DishBasePrep` links dishes to bases, not brands | `BrandBasePrep` (`brandId`+`basePrepId` unique); one common `VEG_MINI` base seeded with 3 links (Bowlful/WrapStreet/Desi Dabba) |
| Veg only if all bases veg (R6, §11.3) | check only in a verify script | **DB trigger** `enforce_dish_veg()` + derived `isVeg` |
| Orders: website/phone/app, promised time, server totals (R8–R12, §11.1/11.2) | ✗ no order tables at all | `Order` + `OrderLine` (price/qty/packaging/prep/veg snapshots) |
| Duplicate app order number refused (R10) | ✗ | unique `(tenantId, sourceApp, appOrderNumber)` |
| 4-digit handover code, 3 wrong codes lock (R11/R19) | ✗ | `Order.handoverCode` CHECK `^[0-9]{4}$`, `failedHandoverAttempts`, `handoverLockedAt`, `HandoverAttempt` audit |
| Station screens grouped by base (R13–R16) | ✗ | `KitchenTicket` per line×base, `promisedReadyAt` snapshot, `(outlet, station, status, promised)` index |
| Packing scan/refusal, brand+packaging display (R17/R18) | ✗ | `OrderLine.packedQuantity/packedAt` + `PackScan` audit (refusals kept) |
| Sold-out by base across brands (R21/R22) | ✗ | `BasePrepOutletAvailability` per outlet (see §7 below) |
| Day summary by kitchen/brand (R23, A.3 report) | ✗ | derivable from `Order` timestamps/totals — definitions in §5 |
| Menu load row report, idempotent (R24/R25) | ✗ | `MenuImportBatch` + `MenuImportRow` (per-row status/message/raw) |
| Nothing is deleted (§11.6) | ✗ all FKs were `onDelete: Cascade` | all FKs `Restrict`; state via flags/status |
| Multi-company isolation (R3, A.2, §12.1) | partial (tenantId on Brand/BasePrep only) | `tenantId` on every aggregate root; scoped queries return null → API 404 |
| Platform fixed addresses (A.3) | only menu-ish tables existed | mapping in §4; `DiningTable` added for TABLE_QR/test QR |
| Bag label / station slip (§9) | ✗ | all fields present: brand name+`colorHex`, orderNumber, source, code (print masks to last 2), line snapshots, `packedAt`; slip = ticket+order+brand+promised |

Kept unchanged (backward compatible): `Tenant/Brand/BasePrep/Dish/DishBasePrep`
identity and natural keys, `BaseVariant`, `calories`, `proteinGrams`, and the
existing seed dish SKUs. Existing rows were migrated, not dropped — the one
new NOT NULL column (`BasePrep.stationId`) is backfilled to CURRY in the
migration because all pre-existing demo bases are curry gravies; `seed.ts`
then upserts the canonical 7 stations and asserts the links.

Migration: `prisma/migrations/20261224224751_brd_release1_schema` — additive
(new enums/tables/columns), FK actions changed CASCADE→RESTRICT, hand-added
CHECKs + veg trigger (inspected before `migrate deploy`). No `migrate reset`.

## 2. Model catalogue (19 models)

Tenancy/menu: `Tenant`, `Outlet` (kitchen), `Brand`, `OutletBrand`, `Station`,
`BasePrep`, `BrandBasePrep`, `BasePrepOutletAvailability`, `Dish`, `DishBasePrep`, `User`,
`DiningTable` (platform QR only; Bowlful is delivery-only).
Orders/kitchen: `Order`, `OrderLine`, `KitchenTicket`, `PackScan`,
`HandoverAttempt`. Import: `MenuImportBatch`, `MenuImportRow`.

Key design choices:

- **Order is single-brand** (guest page per brand, R8; app brands are
  separate stores). Brand packaging on the label/packing screen is therefore
  unambiguous (`Order.brandId` + line `packagingCode` snapshot).
- **Snapshots on `OrderLine`** (`unitPrice`, `dishName`, `packagingCode`,
  `prepTimeMinutes`, `isVeg`): later menu edits/re-imports never rewrite a
  placed order; the promised-time rule stays auditable. Totals are
  server-computed into `Order.total` / `lineTotal` (R12, A.4) — API must
  ignore any client-sent total.
- **`KitchenTicket` = one line × one base × variant** at that base's station.
  The station screen groups tickets by `basePrep` across brands and orders
  by the ticket's `promisedReadyAt` snapshot (R13). Order becomes
  ready-to-pack only when all its tickets are READY (R14).
- **`PackScan` and `HandoverAttempt` are append-only audit tables** —
  refused scans and wrong codes are recorded, not dropped (R18/R19).

## 3. Integrity enforced by the database itself

| Rule | Mechanism |
|---|---|
| Veg dish ⇒ all bases veg (R6, §11.3, §12.3) | trigger on `Dish.isVeg`, `DishBasePrep` insert/update, `BasePrep.isVeg` |
| Handover code exactly 4 digits (R11) | CHECK `^[0-9]{4}$` on `Order.handoverCode` (TEXT/Char keeps leading zeros) |
| App order number unique per app (R10, §12.4) | unique `(tenantId, sourceApp, appOrderNumber)`; NULLs (website/phone) don't collide in PostgreSQL |
| Order number unique per kitchen (§9 labels) | unique `(outletId, orderNumber)` |
| Quantities/prices/prep/counts ≥ 0; `packedQuantity ≤ quantity` | CHECKs |
| Nothing deleted (§11.6) | every FK `onDelete: Restrict` |
| Load twice = same result (R25, §12.8) | natural-key uniques: `(brandId, sku)`, `(tenantId, code)`, `(tenantId, slug)`, `(outletId, brandId)`, `(outletId, basePrepId)` |

App-layer rules the API must still enforce (documented, not DB-expressible):
role/tenant scoping from the login token (cross-tenant id → 404, §12.1);
legal status moves (§4.2); 3rd wrong code sets lock fields + alerts shift
lead (R19); amber ≤5 min / red overdue computed from `promisedReadyAt` (R15);
Socket.io push ≤2 s + catch-up on reconnect (R16, infra not DB).

## 4. Fixed platform addresses (Annexure A.3) → tables

| Address | Backed by |
|---|---|
| `POST /api/v1/auth/login` | `User` (bcrypt verify vs `passwordHash`, scoped by tenant email) |
| `GET /api/v1/outlets/{id}/menu` | `Dish` filtered: `isLive` ∧ brand active at outlet (`OutletBrand`) ∧ ≥1 base ∧ no base sold out at outlet (`BasePrepOutletAvailability`) ∧ scoped to outlet's tenant |
| `POST /api/v1/orders` | `Order`+`OrderLine`+`KitchenTicket[]` created server-side (prices/promised/code), sources incl. COUNTER/TABLE_QR |
| `GET /api/v1/orders/{id}` | `Order`+lines+status+total (tenant-scoped; other company's id → 404) |
| `POST /api/v1/orders/{id}/status` | status chain §4.2; illegal move refused |
| `GET /api/v1/kitchen/tickets?station=` | `KitchenTicket` by station (+outlet from token), grouped by base, ordered by `promisedReadyAt` |
| `POST /api/v1/kitchen/tickets/{id}/ready` | ticket → READY (+`readyAt/readyBy`); last ticket moves order to READY_TO_PACK |
| `POST /api/v1/imports/menu` | `MenuImportBatch` (BullMQ job) + `MenuImportRow` per row (§6) |
| `GET /api/v1/reports/day?outletId=&date=` | §5 definitions over `Order` |
| `GET /api/v1/health` | no table (liveness only) |

### 4.2 Order status chain (illegal moves refused)

`PLACED → ACCEPTED → PREPARING → READY_TO_PACK → PACKED → HANDED_OVER`;
any non-terminal state → `CANCELLED` (requires `cancelReason`, §11.5, +
note when OTHER). `READY_TO_PACK` is set when all tickets are READY;
`PACKED` when every line's `packedQuantity = quantity`; `HANDED_OVER`
only on a matching, unlocked code (R19). Terminal states never move again.

## 5. Day summary definitions (R23 — API must implement exactly these)

For one outlet + date (`placedAt` day), excluding CANCELLED unless stated:

- **orders**: count, grouped by brand; also split by `source` for sales.
- **sales by source**: `SUM(Order.total)` grouped by `source` (website prices
  incl. GST / app prices incl. markup, §11.2 — snapshot prices make this exact).
- **late orders**: count where `readyAt > promisedReadyAt` (kitchen-ready
  lateness; rider wait is separate: `handedOverAt − readyAt`, R20).
- **average prep time**: `AVG(readyAt − placedAt)` minutes over orders with
  `readyAt` set.

## 6. Menu import normalisation (BRD §8) — importer contract

The client file `BOWLFUL_BRANDS_MENU_09DEC.xlsx` (ALL_BRANDS 40 dishes,
BASE_PREPS 24 bases) is **not in this workspace** (checked; only Annexure B's
6 extract rows are available). The tables/scripts are ready; loading the real
file stays blocked until it's supplied + open points 1/4 close. Every row of
both sheets gets a `MenuImportRow` (sheet, row number, raw JSON, status,
message) so the report totals 40 + 24 (§12.8).

| Field | Rule | Row outcome when odd |
|---|---|---|
| SKU | trim/upper; unique per brand — same SKU on 2 dishes in one brand: first wins | later rows `NEEDS_REVIEW` (duplicate SKU) |
| PRICE_APPS | blank → store null, order-time fallback to own-site price, flag | `NEEDS_REVIEW` (blank app price — open point 4, HP) |
| PRICE_APPS = own | accepted as-is | note in message |
| BASE_PREP | upper-snake (`Butter Chicken Gravy`→`BUTTER_CHICKEN_GRAVY`); `"Thali assembly"` does **not** create a link | `NEEDS_REVIEW` (open point 1, JD) — dish with 0 bases is hidden from guest menu until mapped |
| STATION aliases | `Curry/Gravy/CURRY station`→CURRY · `Wok/Chinese`→WOK · `Grill/Tandoor`→GRILL · `Cold/Assembly`→COLD · FRY/TAWA/BIRYANI as-is | unknown → `NEEDS_REVIEW`, base not created (station is required, R5) |
| PREP_TIME | `12`, `12 min`, `15 mins` → int; `10-12` → max (12, conservative for promise); `0:12` → 12 (m:ss reading) | unparsable → `NEEDS_REVIEW` |
| PACKAGING | keep code/word verbatim for packer display | blank → null + `NEEDS_REVIEW` |
| VEG/NV | file mark **ignored** for `isVeg`; derived = all bases veg (R6) | mismatch (e.g. paneer marked Non-Veg, Annexure B DE138/DE132) → `NEEDS_REVIEW` with derived value stored |
| LIVE | `Y`→true, `N`→false | other → `NEEDS_REVIEW`, default false |

Re-loading upserts by natural keys, so counts are stable on a second run
(R25) — verified in `brd-verify.ts` at DB level.

Demo seeds (`seed.ts`) are **not** the client load: 6 sample dishes / 4 bases
(incl. the common `VEG_MINI`) so the team can build before 26 Dec. Test logins (one per role, A.4):
`<role>@bowlful.test`, password `TableTurn@123` (local only — bcrypt hashes
in DB, rotate for any real deploy).

## 7. Open points (§15) — schema defaults until answered

1. **Thali bases (JD)** — unmapped thali dishes load as `NEEDS_REVIEW`, no
   base links, hidden from sale until mapped. Veg stays unknown meanwhile.
2. **Sold-out scope — CONFIRMED outlet-wise (Ananya)**: sold-out is stored
   **per outlet, not per brand** (`BasePrepOutletAvailability`, unique
   `(outletId, basePrepId)`, deliberately no `brandId` column): HSR
   sold-out does not stop Whitefield, and one outlet row covers every
   linked brand at once (e.g. `VEG_MINI` for Bowlful/WrapStreet/Desi
   Dabba). `BrandBasePrep` carries only the brand→base link, never
   availability. This was previously an open point; it is now confirmed
   in the schema comment on `BasePrepOutletAvailability`.
3. **Rider >15 min late (AR/VS, due 22 Dec)** — no schema blocker:
   `readyAt`, `packedAt`, `handedOverAt` record the facts; repack policy is
   an API/UI decision.
4. **Which app price where two given (HP)** — blank app prices flagged
   (§6); HP confirms before the 26 Dec load.

## 8. Verification performed

```bash
npx prisma validate            # schema valid
npx prisma migrate deploy      # 20261224224751_brd_release1_schema applied, data kept
npm run seed:baseline          # twice — idempotent
npm run seed:bowlful-fit       # twice — idempotent, no duplicate bases
npm run verify                 # 16 structural checks (existing + BRD additions)
npm run verify:brd             # BRD §12.1–12.8 DB-level acceptance, rolled back
```

`brd-verify.ts` covers: §12.2 shared-base curry group with per-brand
packaging; §12.6 sold-out removes dishes across all 3 brands at one outlet
only; R2 brand stop; §12.3 veg trigger (both directions); §12.4 duplicate
app order number; R11 code CHECK; R19 three wrong codes lock; §12.7
promised-time rule + amber/red boundary; §12.1 cross-tenant invisibility;
R18 wrong-brand scan audit; R25 import idempotency + row report; §11.6
delete refusal; R23 brand grouping. Post-run counts confirmed unpolluted
(0 orders/tickets/imports). §12.9 (client's unseen walkthrough) and API/UI
behaviours remain for the app test suites.

BrandBasePrep addition (migration `20261225090000_add_brand_base_prep`,
additive `CREATE TABLE` only — no existing table/row changed): one common
`VEG_MINI` `BasePrep` (veg, CURRY) with exactly 3 `BrandBasePrep` links —
Bowlful, WrapStreet, Desi Dabba — all pointing at the same `basePrepId`
(Bowlful Fit intentionally not linked). `verify.ts` asserts the single base
+ 3 links; `brd-verify.ts` (rolled back) asserts the same, that a duplicate
brand→base link is refused, and that marking `VEG_MINI` sold out at HSR
leaves Whitefield available with still exactly 3 links (per outlet, not
per brand). Live DB re-checked by raw SQL after `migrate deploy` + seeds
run twice: `BasePrep=4`, `BrandBasePrep=3`, dishes unchanged (6).

Environment note: Docker Desktop is absent on this machine, so migrations
were exercised against the local PostgreSQL at the same `DATABASE_URL`
(`localhost:5432/tableturn_db`), as recorded in `DECISION_LOG.md` Phase 1.
Re-check `docker compose up -d` + `migrate deploy` where Docker exists.

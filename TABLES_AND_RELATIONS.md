# TableTurn — Tables, Fields & Relations (Teammate Backend Guide)

> Share this file with frontend / backend teammates.
> **Source of truth:** `prisma/schema.prisma` (PostgreSQL + Prisma 6). If this doc and the schema differ, the schema wins.
> Deeper docs: `BACKEND_HANDOFF.md` (API logic) · `DATABASE_SCHEMA.md` (BRD mapping)

**19 tables · 8 enums · PostgreSQL 16 · IDs = cuid strings · Money = `Decimal(10,2)`**

---

## 1. Connect in 2 minutes

```bash
cp .env.example .env   # DATABASE_URL="postgresql://tableturn:tableturn@localhost:5432/tableturn_db?schema=public"
docker compose up -d   # Postgres 16 on :5432 (or any local Postgres with the same URL)
npm install
npx prisma migrate deploy
npx prisma generate
npm run seed:baseline     # tenant, 2 outlets, brands, 7 stations, 4 bases, dishes, 7 logins
npm run seed:bowlful-fit  # optional extra brand/dishes
npm run verify
```

Dev logins — password `TableTurn@123` (bcrypt hashes in DB, local only):
`admin@bowlful.test` (ADMINISTRATOR) · `shiftlead.hsr@bowlful.test` · `orderdesk.hsr@bowlful.test` ·
`station.curry.hsr@bowlful.test` · `packer.hsr@bowlful.test` · `headchef@bowlful.test` · `viewer@bowlful.test`

```ts
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// ALWAYS tenant-scope from the login token, never from the request body:
const menu = await prisma.dish.findMany({
  where: { brand: { tenantId: user.tenantId }, isLive: true },
  include: { basePreps: true },
});
```

**Golden rules:** ① Scope every query by `tenantId` (+ `outletId` for kitchen roles) — another tenant's row must return **404, not 403**. ② **Never delete rows** — all FKs are `onDelete: Restrict`; use `isActive` / `status` / timestamps. ③ Prices/totals are **server-computed** snapshots on `OrderLine` — ignore client-sent totals. ④ `handoverCode` is `Char(4)` — keep it a string (`"0123"`). ⑤ Convert `Decimal` with `Number()` at the JSON boundary.

---

## 2. Relations at a glance (ERD)

```mermaid
erDiagram
    Tenant ||--o{ Outlet : has
    Tenant ||--o{ Brand : has
    Tenant ||--o{ Station : has
    Tenant ||--o{ BasePrep : has
    Tenant ||--o{ User : has
    Tenant ||--o{ DiningTable : has
    Tenant ||--o{ Order : has
    Tenant ||--o{ OutletBrand : has
    Tenant ||--o{ MenuImportBatch : has
    Outlet ||--o{ OutletBrand : "brand on/off per kitchen"
    Brand ||--o{ OutletBrand : offered-at
    Outlet ||--o{ BasePrepOutletAvailability : "sold-out by base"
    BasePrep ||--o{ BasePrepOutletAvailability : "sold out at outlet"
    Station ||--o{ BasePrep : "base belongs to station"
    Brand ||--o{ Dish : has
    Dish ||--o{ DishBasePrep : "uses"
    BasePrep ||--o{ DishBasePrep : "used by"
    Brand ||--o{ BrandBasePrep : "linked-to base"
    BasePrep ||--o{ BrandBasePrep : "shared-by brands"
    Outlet ||--o{ User : "kitchen staff"
    Station ||--o{ User : "station screen login"
    Outlet ||--o{ DiningTable : has
    DiningTable ||--o{ Order : "TABLE_QR orders"
    Outlet ||--o{ Order : placed-at
    Brand ||--o{ Order : placed-for
    User ||--o{ Order : "creates / hands over / cancels"
    Order ||--o{ OrderLine : has
    Dish ||--o{ OrderLine : ordered-as
    OrderLine ||--o{ KitchenTicket : "one ticket per base"
    Station ||--o{ KitchenTicket : cooks
    BasePrep ||--o{ KitchenTicket : cooks
    Order ||--o{ KitchenTicket : has
    Order ||--o{ PackScan : "packing audit"
    OrderLine ||--o{ PackScan : scanned-into
    Order ||--o{ HandoverAttempt : "code audit"
    MenuImportBatch ||--o{ MenuImportRow : "per-row report"
```

Many-to-many (via join tables): `Dish ↔ BasePrep` via **DishBasePrep** · `Brand ↔ BasePrep` via **BrandBasePrep** · `Outlet ↔ Brand` via **OutletBrand**.

---

## 3. Enums (exact values — do not invent new ones without a migration)

| Enum | Values |
|---|---|
| `Role` | `ADMINISTRATOR, SHIFT_LEAD, ORDER_DESK, STATION, PACKER, HEAD_CHEF, VIEWER` |
| `OrderSource` | `WEBSITE, PHONE, APP, COUNTER, TABLE_QR` |
| `OrderStatus` | `PLACED, ACCEPTED, PREPARING, READY_TO_PACK, PACKED, HANDED_OVER, CANCELLED` |
| `TicketStatus` | `PENDING, IN_PROGRESS, READY, CANCELLED` |
| `CancellationReason` | `GUEST, APP, ITEM_SOLD_OUT, KITCHEN_DELAY, OTHER` |
| `BaseVariant` | `REGULAR, LESS_OIL` |
| `MenuImportStatus` | `PENDING, PROCESSING, COMPLETED, FAILED` |
| `MenuImportRowStatus` | `INSERTED, UPDATED, SKIPPED, NEEDS_REVIEW, FAILED` |

Order flow: `PLACED → ACCEPTED → PREPARING → READY_TO_PACK → PACKED → HANDED_OVER`; any non-terminal state → `CANCELLED` (needs `cancelReason`, + `cancelNote` if `OTHER`).

---

## 4. Table fields

Notation: `PK` primary key · `FK→` foreign key · `UQ` unique · `?` nullable · `def` default.
All tables except `DishBasePrep` have `id String cuid PK`, `createdAt`, `updatedAt` (audit tables have only their `*At` timestamp — see below).

### Tenancy & menu setup

**Tenant** — one food company (multi-tenancy root)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `slug` | String | **UQ** |
| `name` | String | |

→ 1—\* `Outlet, Brand, Station, BasePrep, User, DiningTable, Order, OutletBrand, MenuImportBatch`

**Outlet** — one kitchen (HSR Layout / Whitefield; API calls it "outlet")
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `slug` | String | UQ `(tenantId, slug)` |
| `name` | String | |
| `address` | String? | nullable |
| `isActive` | Boolean | def `true` |

→ 1—\* `OutletBrand, BasePrepOutletAvailability, User, DiningTable, Order`

**Brand**
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `slug` | String | UQ `(tenantId, slug)` |
| `name` | String | |
| `colorHex` | String? | shown on packing screen |

→ 1—\* `Dish, OutletBrand, Order, BrandBasePrep`

**OutletBrand** — brand on/off per kitchen (stop a brand for the day at one outlet)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `outletId` | String | FK→Outlet |
| `brandId` | String | FK→Brand · UQ `(outletId, brandId)` |
| `isActive` | Boolean | def `true`; `false` = stopped at this outlet |
| `stoppedAt` | DateTime? | |
| `stoppedById` | String? | FK→User |

**Station** — `code`: CURRY / WOK / GRILL / FRY / TAWA / BIRYANI / COLD
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `code` | String | UQ `(tenantId, code)` |
| `name` | String | |
| `displayOrder` | Int | def `0` |

→ 1—\* `BasePrep, KitchenTicket, User`

**BasePrep** — shared base preparation; belongs to exactly one station
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `stationId` | String | FK→Station |
| `code` | String | e.g. `BUTTER_CHICKEN_GRAVY`, `VEG_MINI` · UQ `(tenantId, code)` |
| `name` | String | |
| `isVeg` | Boolean | def `false` |

→ 1—\* `DishBasePrep, KitchenTicket, BasePrepOutletAvailability, BrandBasePrep`

**BrandBasePrep** — brand ↔ shared base link (e.g. one `VEG_MINI` base linked from Bowlful + WrapStreet + Desi Dabba)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `brandId` | String | FK→Brand |
| `basePrepId` | String | FK→BasePrep · UQ `(brandId, basePrepId)` |

No `tenantId` (reached via Brand/BasePrep) · **no sold-out fields** (sold-out is per-outlet, next table).

**BasePrepOutletAvailability** — sold-out by base, **per outlet, not per brand**
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | plain scalar (no FK) |
| `outletId` | String | FK→Outlet |
| `basePrepId` | String | FK→BasePrep · UQ `(outletId, basePrepId)` — deliberately **no `brandId`** |
| `isSoldOut` | Boolean | def `false` |
| `soldOutAt` | DateTime? | |
| `soldOutById` | String? | FK→User |
| `restoredAt` | DateTime? | |
| `reason` | String? | |

Marking a base sold out at HSR hides it there for *all* linked brands; Whitefield is unaffected.

**Dish** — menu item per brand
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `brandId` | String | FK→Brand |
| `sku` | String | UQ `(brandId, sku)` |
| `name` | String | |
| `priceOwnSite` | Decimal(10,2) | def `0` (incl. GST) — API must validate `> 0` |
| `priceApps` | Decimal(10,2)? | incl. app markup; `null` → fallback to own-site price |
| `packagingCode` | String? | |
| `prepTimeMinutes` | Int | def `0` — API must validate `> 0` |
| `isVeg` | Boolean | def `false` · **DB trigger: veg only if ALL linked bases are veg** |
| `isLive` | Boolean | def `true` |
| `calories` | Int? | Bowlful Fit extension |
| `proteinGrams` | Float? | Bowlful Fit extension |

→ 1—\* `DishBasePrep, OrderLine, KitchenTicket`

**DishBasePrep** — dish ↔ base recipe link (join table; **no `id`, no timestamps**)
| Field | Type | Notes |
|---|---|---|
| `dishId` | String | FK→Dish ┐ |
| `basePrepId` | String | FK→BasePrep ├ composite PK `(dishId, basePrepId, variant)` |
| `variant` | BaseVariant | def `REGULAR` ┘ |

**User** — one login per person, one role, one outlet
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `outletId` | String? | FK→Outlet · `null` = tenant-wide role (ADMINISTRATOR / HEAD_CHEF / VIEWER) |
| `stationId` | String? | FK→Station · set for `STATION` logins |
| `email` | String | UQ `(tenantId, email)` |
| `passwordHash` | String | bcrypt — never plain text |
| `fullName` | String | |
| `role` | Role | enum |
| `isActive` | Boolean | def `true` |

Audit relations: `ordersCreated / ordersHandedOver / ordersCancelled, ticketsReadied, packScans, handoverAttempts, brandStops, baseSoldOuts, importBatches`

**DiningTable** — platform QR only (Bowlful is delivery-only)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `outletId` | String | FK→Outlet |
| `label` | String | UQ `(outletId, label)` |
| `qrToken` | String | **UQ** |
| `isActive` | Boolean | def `true` |

→ 1—\* `Order` (via `Order.tableId`, TABLE_QR orders only)

### Orders & kitchen operations

**Order** — single-brand order; totals server-computed
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `outletId` | String | FK→Outlet |
| `brandId` | String | FK→Brand |
| `tableId` | String? | FK→DiningTable (TABLE_QR only) |
| `orderNumber` | String | printed on labels · UQ `(outletId, orderNumber)` |
| `source` | OrderSource | WEBSITE / PHONE / APP / COUNTER / TABLE_QR |
| `sourceApp` | String? | e.g. `SWIGGY` |
| `appOrderNumber` | String? | UQ `(tenantId, sourceApp, appOrderNumber)` — duplicate app order → 409 |
| `customerName` | String? | |
| `customerPhone` | String? | |
| `notes` | String? | |
| `status` | OrderStatus | def `PLACED` |
| `placedAt` | DateTime | def `now()` |
| `promisedReadyAt` | DateTime | required |
| `total` | Decimal(10,2) | server-computed |
| `handoverCode` | Char(4) | **exactly 4 digits** (DB CHECK) — keep as string |
| `failedHandoverAttempts` | Int | def `0` · locks at 3 |
| `handoverLockedAt` | DateTime? | set on 3rd wrong code |
| `readyAt` | DateTime? | all tickets READY |
| `packedAt` | DateTime? | bag sealed |
| `handedOverAt` | DateTime? | |
| `handedOverById` | String? | FK→User |
| `cancelledAt` | DateTime? | |
| `cancelReason` | CancellationReason? | |
| `cancelNote` | String? | required when reason = `OTHER` |
| `cancelledById` | String? | FK→User |
| `createdById` | String? | FK→User |

→ 1—\* `OrderLine, KitchenTicket, PackScan, HandoverAttempt`

**OrderLine** — server-priced line; dish facts **snapshotted** so menu edits never rewrite a placed order
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `orderId` | String | FK→Order |
| `dishId` | String | FK→Dish |
| `quantity` | Int | `> 0` (DB CHECK) |
| `unitPrice` | Decimal(10,2) | snapshot (own-site or app price by source) |
| `lineTotal` | Decimal(10,2) | server: `unitPrice × quantity` |
| `dishSku` | String | snapshot |
| `dishName` | String | snapshot |
| `packagingCode` | String? | snapshot |
| `prepTimeMinutes` | Int | snapshot |
| `isVeg` | Boolean | snapshot |
| `packedQuantity` | Int | def `0` · CHECK `≤ quantity` |
| `packedAt` | DateTime? | |

→ 1—\* `KitchenTicket, PackScan`

**KitchenTicket** — one station work unit = one line × one base × variant
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | plain scalar — copy from order |
| `outletId` | String | plain scalar — copy from order |
| `stationId` | String | FK→Station (from the base's station) |
| `orderId` | String | FK→Order |
| `orderLineId` | String | FK→OrderLine · UQ `(orderLineId, basePrepId, variant)` |
| `dishId` | String | FK→Dish |
| `basePrepId` | String | FK→BasePrep |
| `variant` | BaseVariant | def `REGULAR` |
| `quantity` | Int | = line quantity |
| `promisedReadyAt` | DateTime | snapshot of `Order.promisedReadyAt` (station-screen sort) |
| `status` | TicketStatus | def `PENDING` |
| `readyAt` | DateTime? | |
| `readyById` | String? | FK→User |

Index: `(outletId, stationId, status, promisedReadyAt)` — station screens group by `basePrepId`, order by `promisedReadyAt`. Order → `READY_TO_PACK` only when **all** its tickets are `READY`.

**PackScan** — append-only packing audit (refused scans are kept, never dropped)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` / `outletId` | String | plain scalars — copy from order |
| `orderId` | String | FK→Order |
| `orderLineId` | String? | FK→OrderLine |
| `scannedDishId` | String? | what was scanned |
| `scannedSku` | String? | |
| `scannedBrandId` | String? | |
| `isAccepted` | Boolean | required |
| `rejectionReason` | String? | e.g. `WRONG_ORDER, WRONG_BRAND, ALREADY_PACKED` |
| `scannedById` | String? | FK→User |
| `scannedAt` | DateTime | def `now()` |

**HandoverAttempt** — append-only handover-code audit
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `orderId` | String | FK→Order |
| `codeEntered` | String | as presented |
| `isMatch` | Boolean | |
| `attemptedById` | String? | FK→User |
| `attemptedAt` | DateTime | def `now()` |

### Menu import (one-time Excel load, idempotent)

**MenuImportBatch**
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `tenantId` | String | FK→Tenant |
| `fileName` | String | |
| `status` | MenuImportStatus | def `PENDING` |
| `totalDishRows` / `totalBaseRows` | Int | def `0` |
| `insertedCount` / `updatedCount` / `skippedCount` / `failedCount` | Int | def `0` |
| `summary` | Json? | |
| `createdById` | String? | FK→User |
| `startedAt` / `finishedAt` | DateTime? | |

→ 1—\* `MenuImportRow`

**MenuImportRow** — one row per Excel row (has `createdAt`, no `updatedAt`)
| Field | Type | Notes |
|---|---|---|
| `id` | String cuid | PK |
| `batchId` | String | FK→MenuImportBatch |
| `sheetName` | String | `ALL_BRANDS` \| `BASE_PREPS` |
| `rowNumber` | Int | |
| `sku` / `brandSlug` / `dishName` / `baseCode` | String? | |
| `status` | MenuImportRowStatus | |
| `message` | String? | why NEEDS_REVIEW/FAILED |
| `rawData` | Json? | original row |
| `dishId` / `basePrepId` | String? | result links (plain strings, no FK) |

---

## 5. Which endpoint uses which tables (fixed platform addresses)

| Endpoint | Tables |
|---|---|
| `POST /api/v1/auth/login` | `User` (bcrypt vs `passwordHash`); token carries `tenantId, outletId, role, stationId` |
| `GET /api/v1/outlets/{id}/menu` | `Dish` where `isLive` ∧ active `OutletBrand` ∧ ≥1 base ∧ no base sold out at outlet |
| `POST /api/v1/orders` | `Order` + `OrderLine[]` + `KitchenTicket[]` in one transaction (server prices/promised/code) |
| `GET /api/v1/orders/{id}` | `Order` + lines + tickets (tenant-scoped → other tenant = 404) |
| `POST /api/v1/orders/{id}/status` | status chain only; illegal move refused |
| `GET /api/v1/kitchen/tickets?station=` | `KitchenTicket` by station+outlet, grouped by base, ordered by `promisedReadyAt` |
| `POST /api/v1/kitchen/tickets/{id}/ready` | ticket → READY; last ticket → `Order.READY_TO_PACK` |
| `POST /api/v1/imports/menu` | `MenuImportBatch` + one `MenuImportRow` per file row (BullMQ job) |
| `GET /api/v1/reports/day?outletId=&date=` | over `Order`: orders by brand, sales by `source` (`SUM(total)`), late = `readyAt > promisedReadyAt`, avg prep = `readyAt − placedAt` |
| `GET /api/v1/health` | no table |

**Order creation (one transaction):** reject non-live / brand-stopped / base-sold-out dishes → price: `APP → priceApps ?? priceOwnSite`, else `priceOwnSite` → promised: APP uses app time, others `placedAt + max(prepTimeMinutes) + 3 min` → snapshot lines → one `KitchenTicket` per line × each `DishBasePrep` → duplicate app order fails on unique → **409**.

---

## 6. Gotchas for backend teammates

- **Veg trigger:** linking a non-veg base to a veg dish fails at DB level — set `Dish.isVeg=false` first, then add the link.
- **Denormalized scalars** (`KitchenTicket.tenantId/outletId`, `PackScan.tenantId/outletId`, `BasePrepOutletAvailability.tenantId`) have no FK — always copy them from the parent order/outlet in the same transaction.
- **Menu visibility** = `isLive` ∧ brand active at outlet ∧ ≥1 base ∧ no linked base sold out at that outlet. A dish hidden now appears automatically once mapped/restored — no flag to flip.
- **Sold-out switch-off list (R22):** dishes where `basePreps.some(basePrepId = X)` at that outlet — return brand + sku + name so the desk can turn them off in the apps by hand.
- **Schema changes:** edit `prisma/schema.prisma` → `npx prisma migrate dev --name <change>` → re-run `npm run seed:baseline && npm run seed:bowlful-fit && npm run verify && npm run verify:brd` → update this doc + `DECISION_LOG.md`, commit schema + migration together.

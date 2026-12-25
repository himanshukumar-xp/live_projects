# Backend API handoff — TableTurn DB schema (share this with the API team)

**Source of truth:** `prisma/schema.prisma` (this doc is a reading guide — if they ever differ, the schema wins).
**Why each table exists:** `DATABASE_SCHEMA.md` (BRD requirement mapping). **Decisions:** `DECISION_LOG.md`.

Share with teammates by including these files in the PR / repo:
`prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed*.ts`, `DATABASE_SCHEMA.md`, this file.

---

## 1. Get running (2 minutes)

```bash
cp .env.example .env        # DATABASE_URL=postgresql://tableturn:tableturn@localhost:5432/tableturn_db?schema=public
docker compose up -d        # Postgres 16; or use any local Postgres with the same URL
npm install
npx prisma migrate deploy   # applies all migrations (no reset!)
npx prisma generate         # typed PrismaClient: import { PrismaClient } from "@prisma/client"
npm run seed:baseline       # tenant, 2 kitchens, 3 brands, 7 stations, 4 bases (incl. common VEG_MINI + 3 BrandBasePrep links), 4 dishes, 7 logins
npm run seed:bowlful-fit    # + Bowlful Fit brand/dishes (demo extension)
npm run verify              # sanity checks
```

Dev logins (all password `TableTurn@123`, bcrypt hashes in DB — local dev only):

| Email | Role | Outlet |
|---|---|---|
| admin@bowlful.test | ADMINISTRATOR | all (tenant-wide) |
| shiftlead.hsr@bowlful.test | SHIFT_LEAD | HSR Layout |
| orderdesk.hsr@bowlful.test | ORDER_DESK | HSR Layout |
| station.curry.hsr@bowlful.test | STATION (station=CURRY) | HSR Layout |
| packer.hsr@bowlful.test | PACKER | HSR Layout |
| headchef@bowlful.test | HEAD_CHEF | all |
| viewer@bowlful.test | VIEWER | all |

---

## 2. Conventions the API must follow

- **IDs** are cuid strings everywhere. **Money** is `Decimal(10,2)` rupees — convert explicitly at the API boundary (`Number(decimal)`) before sending JSON.
- **Tenant scope from the token, never the body.** Every query filters by the logged-in user's `tenantId` (+ `outletId` where the role is kitchen-bound). A record from another tenant must look **not found** (404), never 403-with-data (BRD §12.1).
- **Never delete rows** (§11.6) — use `isActive`/`status`/timestamps. All FKs are `Restrict`.
- **Enums are exact strings** (see §4). Don't invent new values without a schema migration.
- **Totals/prices are computed on the server** from `Dish` prices at order time (snapshot onto `OrderLine`). Ignore any client-sent total (R12).
- **Denormalized scalars:** `KitchenTicket.tenantId/outletId`, `PackScan.tenantId/outletId`,
  `BasePrepOutletAvailability.tenantId` are plain columns (no FK) for fast station/report queries —
  always copy them from the parent order/outlet in the same transaction.
- `Order.orderNumber` generation is app-owned (per-outlet sequence); the DB enforces uniqueness per outlet.
- `Dish.priceOwnSite/prepTimeMinutes` have DB defaults of `0` (migration artifact) — **API must validate > 0** before a dish goes live.

---

## 3. Entity relationship diagram

```mermaid
erDiagram
    Tenant ||--o{ Outlet : has
    Tenant ||--o{ Brand : has
    Tenant ||--o{ Station : has
    Tenant ||--o{ BasePrep : has
    Tenant ||--o{ User : has
    Tenant ||--o{ Order : has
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
    DiningTable ||--o{ Order : "TABLE_QR orders (platform)"
    Outlet ||--o{ Order : placed-at
    Brand ||--o{ Order : placed-for
    User ||--o{ Order : "creates / cancels / hands over"
    Order ||--o{ OrderLine : has
    Dish ||--o{ OrderLine : ordered-as
    OrderLine ||--o{ KitchenTicket : "one ticket per base"
    Station ||--o{ KitchenTicket : cooks
    BasePrep ||--o{ KitchenTicket : cooks
    Order ||--o{ KitchenTicket : has
    Order ||--o{ PackScan : "packing audit"
    OrderLine ||--o{ PackScan : scanned-into
    Order ||--o{ HandoverAttempt : "code audit"
    Tenant ||--o{ MenuImportBatch : imports
    MenuImportBatch ||--o{ MenuImportRow : "per-row report"
```

---

## 4. Enums (exact values)

| Enum | Values |
|---|---|
| `Role` | ADMINISTRATOR, SHIFT_LEAD, ORDER_DESK, STATION, PACKER, HEAD_CHEF, VIEWER |
| `OrderSource` | WEBSITE, PHONE, APP, COUNTER, TABLE_QR |
| `OrderStatus` | PLACED, ACCEPTED, PREPARING, READY_TO_PACK, PACKED, HANDED_OVER, CANCELLED |
| `TicketStatus` | PENDING, IN_PROGRESS, READY, CANCELLED |
| `CancellationReason` | GUEST, APP, ITEM_SOLD_OUT, KITCHEN_DELAY, OTHER |
| `BaseVariant` | REGULAR, LESS_OIL |
| `MenuImportStatus` | PENDING, PROCESSING, COMPLETED, FAILED |
| `MenuImportRowStatus` | INSERTED, UPDATED, SKIPPED, NEEDS_REVIEW, FAILED |

---

## 5. Table catalogue — fields & relationships

Notation: `PK` primary key · `FK→` foreign key · `UQ` unique · `?` nullable · `def` default.
All tables except `DishBasePrep` have `id cuid PK`, `createdAt`, `updatedAt`.

### Tenancy & menu

**Tenant** — `id PK` · `slug UQ` · `name`
→ 1-* Outlet, Brand, Station, BasePrep, User, DiningTable, Order, OutletBrand, MenuImportBatch

**Outlet** (kitchen; platform API calls it "outlet") — `tenantId FK→Tenant` · `slug` · `name` · `address?` · `isActive def true`
→ UQ `(tenantId, slug)`; 1-* OutletBrand, BasePrepOutletAvailability, User, DiningTable, Order

**Brand** — `tenantId FK` · `slug` · `name` · `colorHex?` (packing screen, R17)
→ UQ `(tenantId, slug)`; 1-* Dish, OutletBrand, Order, BrandBasePrep

**OutletBrand** — `tenantId FK` · `outletId FK` · `brandId FK` · `isActive def true` · `stoppedAt?` · `stoppedById? FK→User`
→ UQ `(outletId, brandId)`. Setting `isActive=false` stops the brand at that kitchen (R2)

**Station** — `tenantId FK` · `code` (CURRY/WOK/GRILL/FRY/TAWA/BIRYANI/COLD) · `name` · `displayOrder def 0`
→ UQ `(tenantId, code)`; 1-* BasePrep, KitchenTicket, User

**BasePrep** (shared base) — `tenantId FK` · `stationId FK→Station` · `code` (e.g. `BUTTER_CHICKEN_GRAVY`) · `name` · `isVeg def false`
→ UQ `(tenantId, code)`; 1-* DishBasePrep, KitchenTicket, BasePrepOutletAvailability, BrandBasePrep

**BrandBasePrep** (brand ↔ shared base link, Ananya) — `id cuid PK` · `brandId FK→Brand` · `basePrepId FK→BasePrep` · `createdAt/updatedAt`
→ UQ `(brandId, basePrepId)`; no `tenantId` (reached via Brand/BasePrep, like `DishBasePrep`), **no sold-out/outlet fields**. Seeded example: ONE common `VEG_MINI` base with 3 links (Bowlful, WrapStreet, Desi Dabba) all pointing at the same `basePrepId`. `DishBasePrep` remains the dish→base recipe link; this table is the brand→base link.

**BasePrepOutletAvailability** (sold-out, R21 — **confirmed per outlet, not per brand**) — `tenantId` (scalar) · `outletId FK` · `basePrepId FK` · `isSoldOut def false` · `soldOutAt?` · `soldOutById? FK→User` · `restoredAt?` · `reason?`
→ UQ `(outletId, basePrepId)`; deliberately **no `brandId` column** — one row sold-outs the base at that outlet for all linked brands, the other outlet stays available

**Dish** — `brandId FK→Brand` · `sku` · `name` · `priceOwnSite Decimal def 0` (incl. GST) · `priceApps Decimal?` (incl. app markup) · `packagingCode?` · `prepTimeMinutes Int def 0` · `isVeg def false` · `isLive def true` · `calories?` · `proteinGrams?` (Fit extension)
→ UQ `(brandId, sku)`; 1-* DishBasePrep, OrderLine, KitchenTicket. **DB trigger:** cannot be veg if any linked base is non-veg (R6)

**DishBasePrep** (join, no id/timestamps) — `dishId FK` · `basePrepId FK` · `variant def REGULAR`
→ PK `(dishId, basePrepId, variant)`; a dish can use many bases, a base many dishes across brands

**User** — `tenantId FK` · `outletId? FK→Outlet` (null = tenant-wide roles) · `stationId? FK→Station` (STATION logins) · `email` · `passwordHash` (bcrypt, never plain) · `fullName` · `role Role` · `isActive def true`
→ UQ `(tenantId, email)`; audit relations: ordersCreated/HandedOver/Cancelled, ticketsReadied, packScans, handoverAttempts, brandStops, baseSoldOuts, importBatches

**DiningTable** (platform QR only; Bowlful is delivery-only) — `tenantId FK` · `outletId FK` · `label` · `qrToken UQ` · `isActive`
→ UQ `(outletId, label)`; 1-* Order

### Orders & kitchen

**Order** — `tenantId FK` · `outletId FK` · `brandId FK` (single-brand order) · `tableId? FK` · `orderNumber` · `source OrderSource` · `sourceApp?` (e.g. SWIGGY) · `appOrderNumber?` · `customerName?/customerPhone?/notes?` · `status def PLACED` · `placedAt def now` · `promisedReadyAt` · `total Decimal` (server-computed) · `handoverCode Char(4)` (CHECK: exactly 4 digits — keep as string, leading zeros!) · `failedHandoverAttempts def 0` · `handoverLockedAt?` · `readyAt?` · `packedAt?` · `handedOverAt?` · `handedOverById? FK→User` · `cancelledAt?/cancelReason?/cancelNote?/cancelledById? FK` · `createdById? FK`
→ UQ `(outletId, orderNumber)`, UQ `(tenantId, sourceApp, appOrderNumber)` (R10; website/phone rows have NULLs and don't collide); 1-* OrderLine, KitchenTicket, PackScan, HandoverAttempt

**OrderLine** — `orderId FK` · `dishId FK` · `quantity` (>0 CHECK) · `unitPrice Decimal` (snapshot) · `lineTotal Decimal` (server: unitPrice×qty) · `dishSku/dishName` (snapshot) · `packagingCode?` (snapshot) · `prepTimeMinutes` (snapshot) · `isVeg` (snapshot) · `packedQuantity def 0` (CHECK ≤ quantity) · `packedAt?`
→ 1-* KitchenTicket, PackScan

**KitchenTicket** — `tenantId/outletId` (scalars, copy from order) · `stationId FK` · `orderId FK` · `orderLineId FK` · `dishId FK` · `basePrepId FK` · `variant def REGULAR` · `quantity` · `promisedReadyAt` (snapshot for sorting) · `status def PENDING` · `readyAt?` · `readyById? FK→User`
→ UQ `(orderLineId, basePrepId, variant)` — one ticket per line per base; index `(outletId, stationId, status, promisedReadyAt)`

**PackScan** (audit, R18) — `tenantId/outletId` scalars · `orderId FK` · `orderLineId? FK` · `scannedDishId?/scannedSku?/scannedBrandId?` · `isAccepted` · `rejectionReason?` (WRONG_ORDER/WRONG_BRAND/ALREADY_PACKED…) · `scannedById? FK` · `scannedAt def now`

**HandoverAttempt** (audit, R19) — `orderId FK` · `codeEntered` (as presented) · `isMatch` · `attemptedById? FK` · `attemptedAt def now`

### Menu import (R24/R25)

**MenuImportBatch** — `tenantId FK` · `fileName` · `status def PENDING` · `totalDishRows/totalBaseRows` · `insertedCount/updatedCount/skippedCount/failedCount` · `summary Json?` · `createdById? FK` · `startedAt?/finishedAt?`
→ 1-* MenuImportRow

**MenuImportRow** — `batchId FK` · `sheetName` (ALL_BRANDS|BASE_PREPS) · `rowNumber` · `sku?/brandSlug?/dishName?/baseCode?` · `status` · `message?` · `rawData Json?` · `dishId?/basePrepId?` (result links)

---

## 6. Endpoint → tables (Annexure A.3 fixed addresses) + key logic

| Address | Tables / logic |
|---|---|
| `POST /auth/login` | `User` where `(tenantId, email)`; bcrypt-compare `passwordHash`; token carries tenantId, outletId, role, stationId |
| `GET /outlets/{id}/menu` | `Dish` where tenant matches outlet, `isLive=true`, brand has active `OutletBrand` at outlet, ≥1 base, and **no** base sold out at outlet. Price shown by channel (own vs apps) |
| `POST /orders` | One transaction, see §6.1 |
| `GET /orders/{id}` | `Order` + lines + tickets, tenant-scoped (other tenant → 404) |
| `POST /orders/{id}/status` | Legal chain §6.2 only; illegal → refuse |
| `GET /kitchen/tickets?station=` | `KitchenTicket` by station+outlet, `status != READY/CANCELLED`, **group by `basePrepId`**, order by `promisedReadyAt` |
| `POST /kitchen/tickets/{id}/ready` | Set READY+`readyAt/readyBy`; if all order tickets READY → `Order.status=READY_TO_PACK`, `readyAt=now` (same transaction) |
| `POST /imports/menu` | Create `MenuImportBatch` (PENDING), enqueue BullMQ job; upsert by natural keys; write one `MenuImportRow` per file row |
| `GET /reports/day?outletId=&date=` | Definitions in `DATABASE_SCHEMA.md` §5 (orders/sales-by-source vs `Order.total`, late = `readyAt > promisedReadyAt`, avg prep = `readyAt − placedAt`) |

### 6.1 Order creation (server-side, one transaction)
1. Load dishes tenant-scoped; reject any not live / brand stopped at outlet / any base sold out at outlet.
2. Price per line: `source=APP → dish.priceApps ?? dish.priceOwnSite`, else `priceOwnSite`. `lineTotal = unitPrice × quantity`; `Order.total = Σ lineTotal`.
3. Promised time: APP → app-supplied time; WEBSITE/PHONE/etc → `placedAt + max(line prepTimeMinutes) + 3 min`.
4. Handover code: APP → code from the app order; otherwise generate 4 digits (string, keep leading zeros).
5. Create `OrderLine`s with snapshots, then one `KitchenTicket` per line × each of the dish's `DishBasePrep` rows (`stationId` from the base, `quantity` = line quantity).
6. Duplicate app orders fail on the `(tenantId, sourceApp, appOrderNumber)` unique — return 409.

### 6.2 Status chain (illegal moves refused)
`PLACED → ACCEPTED → PREPARING → READY_TO_PACK → PACKED → HANDED_OVER`; any non-terminal → `CANCELLED` (needs `cancelReason`; note required if OTHER).
READY_TO_PACK: all tickets READY. PACKED: every line `packedQuantity = quantity`. HANDED_OVER: only on matching, unlocked code.

### 6.3 Packing scan (R18) & handover (R19)
- Scan: check scanned dish belongs to this order **and** brand. Always write a `PackScan` row. Accepted → increment `OrderLine.packedQuantity` (when complete set `packedAt`; when all lines complete → order PACKED + `packedAt`). Refused → `isAccepted=false` + reason, never increment.
- Handover: write a `HandoverAttempt` for every code presented. Match → `HANDED_OVER`. Mismatch → increment `Order.failedHandoverAttempts` + attempt row; at 3 → set `handoverLockedAt`, refuse further attempts, alert shift lead (Socket.io/notification).

### 6.4 Sold-out switch-off list (R22)
When a base is marked sold out at an outlet, app items to switch off =
`Dish` where `basePreps.some(basePrepId = X)` → return brand + sku + dish name per app. (No app API link in Release 1 — desk turns them off by hand.)
Sold-out is **per outlet, not per brand**: write only the
`BasePrepOutletAvailability (outletId, basePrepId)` row — never a per-brand
row on `BrandBasePrep`. E.g. `VEG_MINI` sold out at HSR hides it there for
Bowlful + WrapStreet + Desi Dabba together; Whitefield is unaffected.

---

## 7. Gotchas

- **Veg trigger:** to link a non-veg base to a currently-veg dish, first set `Dish.isVeg=false`, then add the link (trigger fires on both directions by design).
- **String codes:** `handoverCode` is `Char(4)` — `"0123"` is valid and must stay a string end-to-end (JSON, DTOs).
- **Decimal:** convert with `Number()` at the boundary; do float math only after conversion, or use Prisma.Decimal arithmetic server-side.
- **Outlet ≠ kitchen naming:** DB/API say `outlet`; UI says kitchen (HSR/Whitefield). Same thing.
- **Demo data ≠ client data:** seeds contain sample dishes for building. The real 40/24 menu loads via `/imports/menu` once the client Excel is supplied.
- **Bowlful Fit** (4th brand, `calories/proteinGrams`, `LESS_OIL` variant) is a pre-existing extension — harmless for the API (`variant` is just carried onto tickets), but don't surface it in Bowlful client flows.

## 8. Changing the schema later

1. Branch → edit `prisma/schema.prisma` → `npx prisma migrate dev --name <change>` (or `migrate diff` + deploy, see `DECISION_LOG.md`).
2. Re-run seeds + `npm run verify` + `npm run verify:brd`.
3. Update this doc + `DECISION_LOG.md`, commit **schema + migration together** in the PR.

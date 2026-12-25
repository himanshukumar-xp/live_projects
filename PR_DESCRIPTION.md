# feat(db): Bowlful Fit nutrition fields + BaseVariant (REGULAR/LESS_OIL)

## What changed
- `prisma/schema.prisma`
  - New enum `BaseVariant { REGULAR, LESS_OIL }`.
  - `Dish.calories Int?`, `Dish.proteinGrams Float?` (both nullable).
  - `DishBasePrep.variant BaseVariant @default(REGULAR)`; composite PK widened
    to `@@id([dishId, basePrepId, variant])`.
  - No existing model or field removed or altered.
- `prisma/migrations/<timestamp>_add_nutrition_and_base_variants/migration.sql`
  - `CREATE TYPE "BaseVariant"`, additive `ALTER TABLE … ADD COLUMN`
    statements only. The old PK constraint is dropped and re-added with the
    wider key; no table/column/data is dropped. `migrate reset` not used.
- `prisma/seed-bowlful-fit.ts` (new, idempotent)
  - Upserts brand `bowlful-fit` (`#2E7D32`) under tenant `bowlful-kitchens`
    (throws if tenant missing).
  - Reuses existing shared `BasePrep` rows by tenant + code (e.g.
    `BUTTER_CHICKEN_GRAVY`); never duplicates them.
  - Upserts `BF101`/`BF102` with `calories`/`proteinGrams` populated and
    `isVeg` copied from the linked base; links use `variant = LESS_OIL`.

## Data safety
- Existing Bowlful, WrapStreet, and Desi Dabba dishes/links are untouched:
  they keep `calories`/`proteinGrams` = `null` and their `DishBasePrep`
  rows default to `REGULAR` via the column default.
- Seed is upsert-only; running it twice creates zero duplicates.

## Apply locally
```bash
docker compose up -d            # Postgres 16 on localhost:5432 (tableturn_db)
npx prisma migrate deploy
npx prisma generate
npx ts-node prisma/seed-bowlful-fit.ts
npx ts-node prisma/verify.ts    # optional integrity checks
```

## Verification
- `npx prisma validate` ✅
- Migration SQL inspected: no `DROP TABLE` / `DROP COLUMN` / destructive DDL ✅
- Post-migration: all pre-existing `DishBasePrep` rows = `REGULAR` ✅
- Seed run twice: identical counts ✅
- `prisma/verify.ts`: all checks pass (4 brands, legacy nulls, BF nutrition +
  `LESS_OIL`, no veg/non-veg mismatch) ✅

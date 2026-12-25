-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMINISTRATOR', 'SHIFT_LEAD', 'ORDER_DESK', 'STATION', 'PACKER', 'HEAD_CHEF', 'VIEWER');

-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('WEBSITE', 'PHONE', 'APP', 'COUNTER', 'TABLE_QR');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'PREPARING', 'READY_TO_PACK', 'PACKED', 'HANDED_OVER', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'READY', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CancellationReason" AS ENUM ('GUEST', 'APP', 'ITEM_SOLD_OUT', 'KITCHEN_DELAY', 'OTHER');

-- CreateEnum
CREATE TYPE "MenuImportStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "MenuImportRowStatus" AS ENUM ('INSERTED', 'UPDATED', 'SKIPPED', 'NEEDS_REVIEW', 'FAILED');

-- DropForeignKey
ALTER TABLE "BasePrep" DROP CONSTRAINT "BasePrep_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "Brand" DROP CONSTRAINT "Brand_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "Dish" DROP CONSTRAINT "Dish_brandId_fkey";

-- DropForeignKey
ALTER TABLE "DishBasePrep" DROP CONSTRAINT "DishBasePrep_basePrepId_fkey";

-- DropForeignKey
ALTER TABLE "DishBasePrep" DROP CONSTRAINT "DishBasePrep_dishId_fkey";

-- AlterTable
-- stationId is added nullable here and backfilled + set NOT NULL below
-- (after the Station table exists) so pre-existing BasePrep rows survive.
ALTER TABLE "BasePrep" ADD COLUMN     "stationId" TEXT;

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "isLive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "packagingCode" TEXT,
ADD COLUMN     "prepTimeMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priceApps" DECIMAL(10,2),
ADD COLUMN     "priceOwnSite" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Outlet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Outlet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutletBrand" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "stoppedAt" TIMESTAMP(3),
    "stoppedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutletBrand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Station" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Station_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BasePrepOutletAvailability" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "basePrepId" TEXT NOT NULL,
    "isSoldOut" BOOLEAN NOT NULL DEFAULT false,
    "soldOutAt" TIMESTAMP(3),
    "soldOutById" TEXT,
    "restoredAt" TIMESTAMP(3),
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BasePrepOutletAvailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT,
    "stationId" TEXT,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiningTable" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "qrToken" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiningTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "tableId" TEXT,
    "orderNumber" TEXT NOT NULL,
    "source" "OrderSource" NOT NULL,
    "sourceApp" TEXT,
    "appOrderNumber" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "notes" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'PLACED',
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promisedReadyAt" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "handoverCode" CHAR(4) NOT NULL,
    "failedHandoverAttempts" INTEGER NOT NULL DEFAULT 0,
    "handoverLockedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "packedAt" TIMESTAMP(3),
    "handedOverAt" TIMESTAMP(3),
    "handedOverById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" "CancellationReason",
    "cancelNote" TEXT,
    "cancelledById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "lineTotal" DECIMAL(10,2) NOT NULL,
    "dishSku" TEXT NOT NULL,
    "dishName" TEXT NOT NULL,
    "packagingCode" TEXT,
    "prepTimeMinutes" INTEGER NOT NULL,
    "isVeg" BOOLEAN NOT NULL,
    "packedQuantity" INTEGER NOT NULL DEFAULT 0,
    "packedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenTicket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "basePrepId" TEXT NOT NULL,
    "variant" "BaseVariant" NOT NULL DEFAULT 'REGULAR',
    "quantity" INTEGER NOT NULL,
    "promisedReadyAt" TIMESTAMP(3) NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'PENDING',
    "readyAt" TIMESTAMP(3),
    "readyById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KitchenTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PackScan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderLineId" TEXT,
    "scannedDishId" TEXT,
    "scannedSku" TEXT,
    "scannedBrandId" TEXT,
    "isAccepted" BOOLEAN NOT NULL,
    "rejectionReason" TEXT,
    "scannedById" TEXT,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HandoverAttempt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "codeEntered" TEXT NOT NULL,
    "isMatch" BOOLEAN NOT NULL,
    "attemptedById" TEXT,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HandoverAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuImportBatch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" "MenuImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalDishRows" INTEGER NOT NULL DEFAULT 0,
    "totalBaseRows" INTEGER NOT NULL DEFAULT 0,
    "insertedCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "summary" JSONB,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "sku" TEXT,
    "brandSlug" TEXT,
    "dishName" TEXT,
    "baseCode" TEXT,
    "status" "MenuImportRowStatus" NOT NULL,
    "message" TEXT,
    "rawData" JSONB,
    "dishId" TEXT,
    "basePrepId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Outlet_tenantId_idx" ON "Outlet"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Outlet_tenantId_slug_key" ON "Outlet"("tenantId", "slug");

-- CreateIndex
CREATE INDEX "OutletBrand_tenantId_outletId_idx" ON "OutletBrand"("tenantId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "OutletBrand_outletId_brandId_key" ON "OutletBrand"("outletId", "brandId");

-- CreateIndex
CREATE INDEX "Station_tenantId_idx" ON "Station"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Station_tenantId_code_key" ON "Station"("tenantId", "code");

-- CreateIndex
CREATE INDEX "BasePrepOutletAvailability_tenantId_outletId_idx" ON "BasePrepOutletAvailability"("tenantId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "BasePrepOutletAvailability_outletId_basePrepId_key" ON "BasePrepOutletAvailability"("outletId", "basePrepId");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE INDEX "User_outletId_idx" ON "User"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_qrToken_key" ON "DiningTable"("qrToken");

-- CreateIndex
CREATE INDEX "DiningTable_tenantId_outletId_idx" ON "DiningTable"("tenantId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_outletId_label_key" ON "DiningTable"("outletId", "label");

-- CreateIndex
CREATE INDEX "Order_tenantId_outletId_status_promisedReadyAt_idx" ON "Order"("tenantId", "outletId", "status", "promisedReadyAt");

-- CreateIndex
CREATE INDEX "Order_outletId_createdAt_idx" ON "Order"("outletId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_brandId_createdAt_idx" ON "Order"("brandId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_promisedReadyAt_idx" ON "Order"("status", "promisedReadyAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_outletId_orderNumber_key" ON "Order"("outletId", "orderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Order_tenantId_sourceApp_appOrderNumber_key" ON "Order"("tenantId", "sourceApp", "appOrderNumber");

-- CreateIndex
CREATE INDEX "OrderLine_orderId_idx" ON "OrderLine"("orderId");

-- CreateIndex
CREATE INDEX "OrderLine_dishId_idx" ON "OrderLine"("dishId");

-- CreateIndex
CREATE INDEX "KitchenTicket_outletId_stationId_status_promisedReadyAt_idx" ON "KitchenTicket"("outletId", "stationId", "status", "promisedReadyAt");

-- CreateIndex
CREATE INDEX "KitchenTicket_orderId_idx" ON "KitchenTicket"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenTicket_orderLineId_basePrepId_variant_key" ON "KitchenTicket"("orderLineId", "basePrepId", "variant");

-- CreateIndex
CREATE INDEX "PackScan_orderId_scannedAt_idx" ON "PackScan"("orderId", "scannedAt");

-- CreateIndex
CREATE INDEX "HandoverAttempt_orderId_attemptedAt_idx" ON "HandoverAttempt"("orderId", "attemptedAt");

-- CreateIndex
CREATE INDEX "MenuImportBatch_tenantId_createdAt_idx" ON "MenuImportBatch"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "MenuImportRow_batchId_status_idx" ON "MenuImportRow"("batchId", "status");

-- CreateIndex
CREATE INDEX "MenuImportRow_batchId_sheetName_idx" ON "MenuImportRow"("batchId", "sheetName");

-- CreateIndex
CREATE INDEX "BasePrep_stationId_idx" ON "BasePrep"("stationId");

-- AddForeignKey
ALTER TABLE "Outlet" ADD CONSTRAINT "Outlet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Brand" ADD CONSTRAINT "Brand_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletBrand" ADD CONSTRAINT "OutletBrand_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletBrand" ADD CONSTRAINT "OutletBrand_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletBrand" ADD CONSTRAINT "OutletBrand_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletBrand" ADD CONSTRAINT "OutletBrand_stoppedById_fkey" FOREIGN KEY ("stoppedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Station" ADD CONSTRAINT "Station_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasePrep" ADD CONSTRAINT "BasePrep_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill BasePrep.stationId for pre-existing rows (BRD R5).
-- The pre-existing demo bases are all curry gravies, so they map to CURRY;
-- seed.ts re-upserts the canonical 7 stations and asserts these links.
INSERT INTO "Station" ("id", "tenantId", "code", "name", "displayOrder", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id), t.id, 'CURRY', 'Curry', 1, now(), now()
FROM "Tenant" t
WHERE EXISTS (SELECT 1 FROM "BasePrep" b WHERE b."tenantId" = t.id)
  AND NOT EXISTS (SELECT 1 FROM "Station" s WHERE s."tenantId" = t.id AND s."code" = 'CURRY');

UPDATE "BasePrep" b
SET "stationId" = s."id"
FROM "Station" s
WHERE s."tenantId" = b."tenantId" AND s."code" = 'CURRY' AND b."stationId" IS NULL;

ALTER TABLE "BasePrep" ALTER COLUMN "stationId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "BasePrep" ADD CONSTRAINT "BasePrep_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasePrepOutletAvailability" ADD CONSTRAINT "BasePrepOutletAvailability_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasePrepOutletAvailability" ADD CONSTRAINT "BasePrepOutletAvailability_basePrepId_fkey" FOREIGN KEY ("basePrepId") REFERENCES "BasePrep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasePrepOutletAvailability" ADD CONSTRAINT "BasePrepOutletAvailability_soldOutById_fkey" FOREIGN KEY ("soldOutById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishBasePrep" ADD CONSTRAINT "DishBasePrep_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishBasePrep" ADD CONSTRAINT "DishBasePrep_basePrepId_fkey" FOREIGN KEY ("basePrepId") REFERENCES "BasePrep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_orderLineId_fkey" FOREIGN KEY ("orderLineId") REFERENCES "OrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_basePrepId_fkey" FOREIGN KEY ("basePrepId") REFERENCES "BasePrep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_readyById_fkey" FOREIGN KEY ("readyById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackScan" ADD CONSTRAINT "PackScan_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackScan" ADD CONSTRAINT "PackScan_orderLineId_fkey" FOREIGN KEY ("orderLineId") REFERENCES "OrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackScan" ADD CONSTRAINT "PackScan_scannedById_fkey" FOREIGN KEY ("scannedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoverAttempt" ADD CONSTRAINT "HandoverAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoverAttempt" ADD CONSTRAINT "HandoverAttempt_attemptedById_fkey" FOREIGN KEY ("attemptedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuImportBatch" ADD CONSTRAINT "MenuImportBatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuImportBatch" ADD CONSTRAINT "MenuImportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuImportRow" ADD CONSTRAINT "MenuImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MenuImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- BRD Release 1.0 integrity rules Prisma cannot express (hand-added,
-- inspected before deploy). See DATABASE_SCHEMA.md sections 3 and 5.
-- =====================================================================

-- Value checks: prices/prep/quantities/counts can never go negative.
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_priceOwnSite_nonnegative" CHECK ("priceOwnSite" >= 0);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_priceApps_nonnegative" CHECK ("priceApps" IS NULL OR "priceApps" >= 0);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_prepTime_nonnegative" CHECK ("prepTimeMinutes" >= 0);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_calories_nonnegative" CHECK ("calories" IS NULL OR "calories" >= 0);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_protein_nonnegative" CHECK ("proteinGrams" IS NULL OR "proteinGrams" >= 0);

-- R11: handover code is exactly 4 digits (string keeps leading zeros).
ALTER TABLE "Order" ADD CONSTRAINT "Order_handoverCode_4digits" CHECK ("handoverCode" ~ '^[0-9]{4}$');
ALTER TABLE "Order" ADD CONSTRAINT "Order_total_nonnegative" CHECK ("total" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_failedHandoverAttempts_nonnegative" CHECK ("failedHandoverAttempts" >= 0);

ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_packedQuantity_bounds" CHECK ("packedQuantity" >= 0 AND "packedQuantity" <= "quantity");
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_prices_nonnegative" CHECK ("unitPrice" >= 0 AND "lineTotal" >= 0 AND "prepTimeMinutes" >= 0);

ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "MenuImportBatch" ADD CONSTRAINT "MenuImportBatch_counts_nonnegative" CHECK (
  "totalDishRows" >= 0 AND "totalBaseRows" >= 0 AND "insertedCount" >= 0
  AND "updatedCount" >= 0 AND "skippedCount" >= 0 AND "failedCount" >= 0
);

-- R6 / section 11.3: a dish with any non-veg base cannot be marked veg.
-- Enforced in the database so no client (API bug, seed, script) can save
-- a wrong veg mark - acceptance test 3 (BRD section 12). To re-map a veg
-- dish onto a non-veg base, first set Dish.isVeg=false, then add the link.
CREATE OR REPLACE FUNCTION enforce_dish_veg() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'DishBasePrep' THEN
    IF EXISTS (SELECT 1 FROM "Dish" d WHERE d."id" = NEW."dishId" AND d."isVeg" = true)
       AND EXISTS (SELECT 1 FROM "BasePrep" b WHERE b."id" = NEW."basePrepId" AND b."isVeg" = false) THEN
      RAISE EXCEPTION 'VEG RULE (BRD R6): dish % is marked veg but base % is non-veg', NEW."dishId", NEW."basePrepId";
    END IF;
  ELSIF TG_TABLE_NAME = 'Dish' THEN
    IF NEW."isVeg" = true AND EXISTS (
         SELECT 1 FROM "DishBasePrep" l
         JOIN "BasePrep" b ON b."id" = l."basePrepId"
         WHERE l."dishId" = NEW."id" AND b."isVeg" = false) THEN
      RAISE EXCEPTION 'VEG RULE (BRD R6): dish % cannot be marked veg while a linked base is non-veg', NEW."id";
    END IF;
  ELSIF TG_TABLE_NAME = 'BasePrep' THEN
    IF OLD."isVeg" = true AND NEW."isVeg" = false AND EXISTS (
         SELECT 1 FROM "DishBasePrep" l
         JOIN "Dish" d ON d."id" = l."dishId"
         WHERE l."basePrepId" = NEW."id" AND d."isVeg" = true) THEN
      RAISE EXCEPTION 'VEG RULE (BRD R6): base % cannot become non-veg while veg dishes use it', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_dishbaseprep_veg_rule"
  BEFORE INSERT OR UPDATE ON "DishBasePrep"
  FOR EACH ROW EXECUTE FUNCTION enforce_dish_veg();

CREATE TRIGGER "trg_dish_veg_rule"
  BEFORE INSERT OR UPDATE OF "isVeg" ON "Dish"
  FOR EACH ROW EXECUTE FUNCTION enforce_dish_veg();

CREATE TRIGGER "trg_baseprep_veg_rule"
  BEFORE UPDATE OF "isVeg" ON "BasePrep"
  FOR EACH ROW EXECUTE FUNCTION enforce_dish_veg();


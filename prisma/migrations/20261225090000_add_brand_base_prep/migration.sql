-- CreateTable
CREATE TABLE "BrandBasePrep" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "basePrepId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandBasePrep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BrandBasePrep_basePrepId_idx" ON "BrandBasePrep"("basePrepId");

-- CreateIndex
CREATE INDEX "BrandBasePrep_brandId_idx" ON "BrandBasePrep"("brandId");

-- CreateIndex
CREATE UNIQUE INDEX "BrandBasePrep_brandId_basePrepId_key" ON "BrandBasePrep"("brandId", "basePrepId");

-- AddForeignKey
ALTER TABLE "BrandBasePrep" ADD CONSTRAINT "BrandBasePrep_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandBasePrep" ADD CONSTRAINT "BrandBasePrep_basePrepId_fkey" FOREIGN KEY ("basePrepId") REFERENCES "BasePrep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

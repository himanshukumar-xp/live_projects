import { BaseVariant, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Bowlful Fit (additive, idempotent):
 *  - upserts the `bowlful-fit` brand under the existing `bowlful-kitchens` tenant
 *  - reuses existing shared BasePrep rows (never duplicates them)
 *  - upserts Bowlful Fit dishes with nutrition populated
 *  - links each dish to its shared base with variant = LESS_OIL
 *  - isVeg is copied strictly from the linked base's isVeg flag
 * Existing Bowlful / WrapStreet / Desi Dabba rows are never touched.
 * Safe to run repeatedly: the second run creates zero duplicates.
 */
async function main() {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: "bowlful-kitchens" },
  });
  if (!tenant) {
    throw new Error(
      'Tenant with slug "bowlful-kitchens" not found. Run the baseline seed (prisma/seed.ts) first.'
    );
  }

  const brand = await prisma.brand.upsert({
    where: { tenantId_slug: { tenantId: tenant.id, slug: "bowlful-fit" } },
    update: { name: "Bowlful Fit", colorHex: "#2E7D32" },
    create: {
      tenantId: tenant.id,
      slug: "bowlful-fit",
      name: "Bowlful Fit",
      colorHex: "#2E7D32",
    },
  });

  // Offer Bowlful Fit at every existing kitchen (fallback: none if the
  // baseline seed has not created outlets yet - it creates them first).
  for (const outlet of await prisma.outlet.findMany({ where: { tenantId: tenant.id } })) {
    await prisma.outletBrand.upsert({
      where: { outletId_brandId: { outletId: outlet.id, brandId: brand.id } },
      update: {},
      create: { tenantId: tenant.id, outletId: outlet.id, brandId: brand.id },
    });
  }

  const dishes: Array<{
    sku: string;
    name: string;
    baseCode: string;
    calories: number;
    proteinGrams: number;
    priceOwnSite: number;
    priceApps: number;
    prepTimeMinutes: number;
    packagingCode: string;
  }> = [
    {
      sku: "BF101",
      name: "Bowlful Fit Butter Chicken (Less Oil)",
      baseCode: "BUTTER_CHICKEN_GRAVY",
      calories: 450,
      proteinGrams: 42.5,
      priceOwnSite: 299,
      priceApps: 309,
      prepTimeMinutes: 12,
      packagingCode: "BW-BOWL",
    },
    {
      sku: "BF102",
      name: "Bowlful Fit Paneer Makhani (Less Oil)",
      baseCode: "PANEER_MAKHANI_GRAVY",
      calories: 380,
      proteinGrams: 24,
      priceOwnSite: 269,
      priceApps: 279,
      prepTimeMinutes: 12,
      packagingCode: "BW-BOWL",
    },
  ];

  for (const d of dishes) {
    const base = await prisma.basePrep.findUnique({
      where: { tenantId_code: { tenantId: tenant.id, code: d.baseCode } },
    });
    if (!base) {
      throw new Error(
        `Shared BasePrep "${d.baseCode}" not found for tenant ${tenant.slug}; refusing to duplicate/create it here.`
      );
    }

    const isVeg = base.isVeg; // strictly consistent with the linked base

    const dish = await prisma.dish.upsert({
      where: { brandId_sku: { brandId: brand.id, sku: d.sku } },
      update: {
        name: d.name,
        isVeg,
        calories: d.calories,
        proteinGrams: d.proteinGrams,
        priceOwnSite: d.priceOwnSite,
        priceApps: d.priceApps,
        prepTimeMinutes: d.prepTimeMinutes,
        packagingCode: d.packagingCode,
        isLive: true,
      },
      create: {
        brandId: brand.id,
        sku: d.sku,
        name: d.name,
        isVeg,
        calories: d.calories,
        proteinGrams: d.proteinGrams,
        priceOwnSite: d.priceOwnSite,
        priceApps: d.priceApps,
        prepTimeMinutes: d.prepTimeMinutes,
        packagingCode: d.packagingCode,
        isLive: true,
      },
    });

    await prisma.dishBasePrep.upsert({
      where: {
        dishId_basePrepId_variant: {
          dishId: dish.id,
          basePrepId: base.id,
          variant: BaseVariant.LESS_OIL,
        },
      },
      update: {},
      create: {
        dishId: dish.id,
        basePrepId: base.id,
        variant: BaseVariant.LESS_OIL,
      },
    });
  }

  
  console.log(`Bowlful Fit seed done (brand slug: ${brand.slug})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

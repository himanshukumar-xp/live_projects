import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

async function main() {
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { slug: "bowlful-kitchens" },
    include: {
      brands: { include: { dishes: { include: { basePreps: { include: { basePrep: true } } } } } },
      outlets: true,
      stations: true,
      users: true,
      outletBrands: true,
    },
  });

  // 1. All 4 brands exist under the tenant.
  const slugs = tenant.brands.map((b) => b.slug).sort();
  check(
    "All 4 brands exist under bowlful-kitchens",
    ["bowlful", "bowlful-fit", "desi-dabba", "wrap-street"].every((s) => slugs.includes(s)),
    `found: ${slugs.join(", ")}`
  );

  const fit = tenant.brands.find((b) => b.slug === "bowlful-fit");
  check("Bowlful Fit colorHex is #2E7D32", fit?.colorHex === "#2E7D32", `actual: ${fit?.colorHex}`);

  // 2. Pre-existing dishes: nutrition still null, links still REGULAR.
  const legacy = tenant.brands
    .filter((b) => b.slug !== "bowlful-fit")
    .flatMap((b) => b.dishes);
  check(
    "Legacy dishes have calories/proteinGrams = null (none populated)",
    legacy.length > 0 && legacy.every((d) => d.calories === null && d.proteinGrams === null),
    `${legacy.length} legacy dishes: ${legacy.map((d) => d.sku).join(", ")}`
  );
  check(
    "Legacy DishBasePrep links are all REGULAR",
    legacy.every((d) => d.basePreps.every((l) => l.variant === "REGULAR")),
    `${legacy.flatMap((d) => d.basePreps).length} links`
  );

  // 3. Bowlful Fit dishes: nutrition populated, linked LESS_OIL to a shared base.
  const fitDishes = fit?.dishes ?? [];
  check("Bowlful Fit has dishes (incl. BF101)", fitDishes.some((d) => d.sku === "BF101"),
    fitDishes.map((d) => d.sku).join(", "));
  check(
    "Bowlful Fit dishes have calories + proteinGrams populated",
    fitDishes.length > 0 &&
      fitDishes.every((d) => d.calories !== null && d.proteinGrams !== null),
    fitDishes.map((d) => `${d.sku}=${d.calories}kcal/${d.proteinGrams}g`).join(", ")
  );
  check(
    "Bowlful Fit dishes link to shared bases with variant = LESS_OIL",
    fitDishes.length > 0 &&
      fitDishes.every((d) =>
        d.basePreps.some((l) => l.variant === "LESS_OIL")
      ),
    fitDishes.map((d) => `${d.sku}->${d.basePreps.map((l) => l.basePrep.code).join("+")}(${d.basePreps.map((l) => l.variant).join(",")})`).join("; ")
  );

  // 4. No dish with a non-veg base is marked isVeg = true.
  const allDishes = tenant.brands.flatMap((b) => b.dishes);
  const vegViolations = allDishes.filter(
    (d) => d.isVeg && d.basePreps.some((l) => !l.basePrep.isVeg)
  );
  check(
    "No isVeg=true dish links to a non-veg base",
    vegViolations.length === 0,
    vegViolations.length ? vegViolations.map((d) => d.sku).join(", ") : "0 violations"
  );
  // Stronger form (BRD R6 / rule 3): isVeg == ALL linked bases are veg.
  // (Correct for multi-base dishes too, unlike per-base equality.)
  const mismatches = allDishes.filter(
    (d) =>
      d.basePreps.length > 0 &&
      d.isVeg !== d.basePreps.every((l) => l.basePrep.isVeg)
  );
  check("Every dish isVeg == (all linked bases veg) [R6/rule 3]", mismatches.length === 0,
    mismatches.length ? mismatches.map((d) => d.sku).join(", ") : "all match");
  check(
    "Every base belongs to a station [R5]",
    tenant.brands.flatMap((b) => b.dishes.flatMap((d) => d.basePreps)).every((l) => !!l.basePrep.stationId)
  );

  // 5. BRD Release 1.0 structure: kitchens, stations, logins, prices.
  const outletSlugs = tenant.outlets.map((o) => o.slug).sort();
  check(
    "Both kitchens exist (HSR + Whitefield) [R2]",
    outletSlugs.includes("hsr-layout") && outletSlugs.includes("whitefield"),
    `found: ${outletSlugs.join(", ")}`
  );
  const stationCodes = tenant.stations.map((s) => s.code).sort();
  check(
    "All 7 canonical stations exist [section 6]",
    ["BIRYANI", "COLD", "CURRY", "FRY", "GRILL", "TAWA", "WOK"].every((c) => stationCodes.includes(c)),
    `found: ${stationCodes.join(", ")}`
  );
  const roles = new Set(tenant.users.map((u) => u.role));
  check(
    "One seeded login per role [R1]",
    ["ADMINISTRATOR", "SHIFT_LEAD", "ORDER_DESK", "STATION", "PACKER", "HEAD_CHEF", "VIEWER"].every((r) =>
      roles.has(r as never)
    ),
    `roles: ${[...roles].sort().join(", ")}`
  );
  check(
    "No readable passwords stored [section 10]",
    tenant.users.length > 0 && tenant.users.every((u) => u.passwordHash.startsWith("$2")),
    `${tenant.users.length} users hashed`
  );
  check(
    "Every dish has own-site price, prep time and packaging [R4/R7]",
    allDishes.length > 0 &&
      allDishes.every(
        (d) => Number(d.priceOwnSite) > 0 && d.prepTimeMinutes > 0 && !!d.packagingCode
      ),
    allDishes.map((d) => d.sku).join(", ")
  );
  check(
    "Every brand offered at every kitchen [R2 baseline]",
    tenant.outlets.every((o) =>
      tenant.brands.every((b) =>
        tenant.outletBrands.some((ob) => ob.outletId === o.id && ob.brandId === b.id && ob.isActive)
      )
    ),
    `${tenant.outletBrands.length} OutletBrand rows`
  );

  // 6. Brand <-> base links (Ananya): ONE common VEG_MINI BasePrep record
  // with three separate BrandBasePrep rows (Bowlful/WrapStreet/Desi Dabba)
  // all pointing at it. Sold-out stays per outlet, not per brand - proven
  // at DB level in brd-verify.ts (BasePrepOutletAvailability has no brand).
  const vegMiniRows = await prisma.basePrep.findMany({
    where: { tenantId: tenant.id, code: "VEG_MINI" },
  });
  check(
    "Exactly ONE common VEG_MINI BasePrep record [Ananya]",
    vegMiniRows.length === 1 && vegMiniRows[0].isVeg === true,
    vegMiniRows.map((b) => `${b.code} (${b.name}, isVeg=${b.isVeg})`).join(", ") || "none found"
  );
  const vegMiniLinks = vegMiniRows.length === 1
    ? await prisma.brandBasePrep.findMany({
        where: { basePrepId: vegMiniRows[0].id },
        include: { brand: true },
      })
    : [];
  const vegMiniBrandSlugs = vegMiniLinks.map((l) => l.brand.slug).sort();
  check(
    "VEG_MINI has exactly 3 BrandBasePrep links: Bowlful, WrapStreet, Desi Dabba",
    vegMiniLinks.length === 3 &&
      JSON.stringify(vegMiniBrandSlugs) === JSON.stringify(["bowlful", "desi-dabba", "wrap-street"]) &&
      vegMiniLinks.every((l) => l.basePrepId === vegMiniRows[0].id),
    `links: ${vegMiniLinks.map((l) => `${l.brand.slug}->${l.basePrepId}`).join(", ") || "none"}`
  );

  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  if (failures > 0) process.exit(1);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

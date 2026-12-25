import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/**
 * Baseline seed (BRD Release 1.0 schema): bowlful-kitchens tenant, the
 * 2 kitchens (outlets), 3 original brands, 7 canonical stations, shared
 * BasePrep records, demo dishes, and one dev login per role (R1 - the
 * auth API must verify against User.passwordHash; hashes only, never
 * readable passwords, BRD section 10).
 *
 * This is a DEMO SUBSET for development/testing. It is NOT the client
 * menu load (R24): BOWLFUL_BRANDS_MENU_09DEC.xlsx (40 dishes / 24 bases)
 * is not in this workspace and must be loaded via POST /api/v1/imports/menu
 * with a row report once supplied. Idempotent: safe to run repeatedly.
 *
 * DEV LOGIN PASSWORD (local/test only, rotate before any real deploy):
 *   TableTurn@123
 */

const DEV_PASSWORD = "TableTurn@123";

async function main() {
  const tenant = await prisma.tenant.upsert({
    where: { slug: "bowlful-kitchens" },
    update: { name: "Bowlful Kitchens" },
    create: { slug: "bowlful-kitchens", name: "Bowlful Kitchens" },
  });

  // Kitchens = outlets (R2). Platform API addresses use outlet ids.
  const outlets = [
    { slug: "hsr-layout", name: "HSR Layout Kitchen" },
    { slug: "whitefield", name: "Whitefield Kitchen" },
  ];
  const outletBySlug = new Map<string, { id: string }>();
  for (const o of outlets) {
    const rec = await prisma.outlet.upsert({
      where: { tenantId_slug: { tenantId: tenant.id, slug: o.slug } },
      update: { name: o.name, isActive: true },
      create: { tenantId: tenant.id, slug: o.slug, name: o.name },
    });
    outletBySlug.set(o.slug, rec);
  }
  const hsr = outletBySlug.get("hsr-layout")!;

  const brands = [
    { slug: "bowlful", name: "Bowlful", colorHex: "#E65100" },
    { slug: "wrap-street", name: "WrapStreet", colorHex: "#6A1B9A" },
    { slug: "desi-dabba", name: "Desi Dabba", colorHex: "#AD1457" },
  ];
  const brandBySlug = new Map<string, { id: string }>();
  for (const b of brands) {
    const rec = await prisma.brand.upsert({
      where: { tenantId_slug: { tenantId: tenant.id, slug: b.slug } },
      update: { name: b.name, colorHex: b.colorHex },
      create: { tenantId: tenant.id, slug: b.slug, name: b.name, colorHex: b.colorHex },
    });
    brandBySlug.set(b.slug, rec);
    // R2: every brand is offered at both kitchens until stopped per outlet.
    for (const o of outlets) {
      await prisma.outletBrand.upsert({
        where: { outletId_brandId: { outletId: outletBySlug.get(o.slug)!.id, brandId: rec.id } },
        update: {},
        create: { tenantId: tenant.id, outletId: outletBySlug.get(o.slug)!.id, brandId: rec.id },
      });
    }
  }

  // Canonical stations (BRD section 6). File aliases map onto these codes
  // at import time (Gravy->CURRY, Chinese->WOK, Tandoor->GRILL, ...).
  const stations = [
    { code: "CURRY", name: "Curry", displayOrder: 1 },
    { code: "WOK", name: "Wok", displayOrder: 2 },
    { code: "GRILL", name: "Grill", displayOrder: 3 },
    { code: "FRY", name: "Fry", displayOrder: 4 },
    { code: "TAWA", name: "Tawa", displayOrder: 5 },
    { code: "BIRYANI", name: "Biryani", displayOrder: 6 },
    { code: "COLD", name: "Cold", displayOrder: 7 },
  ];
  const stationByCode = new Map<string, { id: string }>();
  for (const s of stations) {
    const rec = await prisma.station.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: s.code } },
      update: { name: s.name, displayOrder: s.displayOrder },
      create: { tenantId: tenant.id, code: s.code, name: s.name, displayOrder: s.displayOrder },
    });
    stationByCode.set(s.code, rec);
  }

  // Shared bases (R5): one station each, reused across brands.
  // VEG_MINI is the ONE common Veg Mini BasePrep record (Ananya): a single
  // row shared by Bowlful, WrapStreet and Desi Dabba via BrandBasePrep
  // links below - never duplicate it per brand. Station defaults to CURRY
  // (the existing demo bases are all curry-gravy bases at CURRY).
  const basePreps = [
    { code: "BUTTER_CHICKEN_GRAVY", name: "Butter Chicken Gravy", isVeg: false, stationCode: "CURRY" },
    { code: "PANEER_MAKHANI_GRAVY", name: "Paneer Makhani Gravy", isVeg: true, stationCode: "CURRY" },
    { code: "DAL_MAKHANI_GRAVY", name: "Dal Makhani Gravy", isVeg: true, stationCode: "CURRY" },
    { code: "VEG_MINI", name: "Veg Mini", isVeg: true, stationCode: "CURRY" },
  ];
  const baseByCode = new Map<string, { id: string; isVeg: boolean }>();
  for (const bp of basePreps) {
    const station = stationByCode.get(bp.stationCode);
    if (!station) throw new Error(`Missing station ${bp.stationCode}`);
    const rec = await prisma.basePrep.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: bp.code } },
      update: { name: bp.name, isVeg: bp.isVeg, stationId: station.id },
      create: { tenantId: tenant.id, code: bp.code, name: bp.name, isVeg: bp.isVeg, stationId: station.id },
    });
    baseByCode.set(bp.code, rec);
  }

  // Demo dishes with the section 8 price/prep/packaging shape (R4/R7).
  // isVeg is strictly derived from ALL linked bases (R6 / rule 3) - here
  // each demo dish has a single base, so it equals that base's isVeg.
  const dishes: Array<{
    brandSlug: string;
    sku: string;
    name: string;
    baseCode: string;
    priceOwnSite: number;
    priceApps: number;
    prepTimeMinutes: number;
    packagingCode: string;
  }> = [
    { brandSlug: "bowlful", sku: "B101", name: "Butter Chicken Bowl", baseCode: "BUTTER_CHICKEN_GRAVY", priceOwnSite: 279, priceApps: 289, prepTimeMinutes: 12, packagingCode: "BW-BOWL" },
    { brandSlug: "bowlful", sku: "B102", name: "Paneer Makhani Bowl", baseCode: "PANEER_MAKHANI_GRAVY", priceOwnSite: 249, priceApps: 259, prepTimeMinutes: 12, packagingCode: "BW-BOWL" },
    { brandSlug: "wrap-street", sku: "WS101", name: "Butter Chicken Wrap", baseCode: "BUTTER_CHICKEN_GRAVY", priceOwnSite: 209, priceApps: 219, prepTimeMinutes: 12, packagingCode: "WS-FOIL" },
    { brandSlug: "desi-dabba", sku: "DD101", name: "Dal Makhani Dabba", baseCode: "DAL_MAKHANI_GRAVY", priceOwnSite: 229, priceApps: 239, prepTimeMinutes: 12, packagingCode: "DD-3CP" },
  ];

  for (const d of dishes) {
    const brand = brandBySlug.get(d.brandSlug);
    const base = baseByCode.get(d.baseCode);
    if (!brand) throw new Error(`Missing brand ${d.brandSlug}`);
    if (!base) throw new Error(`Missing base prep ${d.baseCode}`);
    const dish = await prisma.dish.upsert({
      where: { brandId_sku: { brandId: brand.id, sku: d.sku } },
      update: {
        name: d.name,
        isVeg: base.isVeg,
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
        isVeg: base.isVeg,
        priceOwnSite: d.priceOwnSite,
        priceApps: d.priceApps,
        prepTimeMinutes: d.prepTimeMinutes,
        packagingCode: d.packagingCode,
        isLive: true,
      },
    });
    await prisma.dishBasePrep.upsert({
      where: {
        dishId_basePrepId_variant: { dishId: dish.id, basePrepId: base.id, variant: "REGULAR" },
      },
      update: {},
      create: { dishId: dish.id, basePrepId: base.id, variant: "REGULAR" },
    });
  }

  // Brand <-> base links (Ananya): three separate BrandBasePrep rows for
  // Bowlful, WrapStreet and Desi Dabba, ALL pointing at the SAME single
  // VEG_MINI BasePrep record above. Bowlful Fit is intentionally NOT
  // linked. Sold-out is not stored here or on BrandBasePrep - it stays
  // per outlet, not per brand, in BasePrepOutletAvailability.
  const vegMini = baseByCode.get("VEG_MINI");
  if (!vegMini) throw new Error("Missing base prep VEG_MINI");
  for (const slug of ["bowlful", "wrap-street", "desi-dabba"]) {
    const brand = brandBySlug.get(slug);
    if (!brand) throw new Error(`Missing brand ${slug}`);
    await prisma.brandBasePrep.upsert({
      where: { brandId_basePrepId: { brandId: brand.id, basePrepId: vegMini.id } },
      update: {},
      create: { brandId: brand.id, basePrepId: vegMini.id },
    });
  }

  // One dev login per role (R1; Annexure A.4 "test login per role").
  // Tenant-wide roles (Administrator/Head Chef/Viewer) have outletId=null;
  // kitchen roles are tied to HSR Layout in this demo seed.
  const passwordHash = bcrypt.hashSync(DEV_PASSWORD, 10);
  const users: Array<{
    email: string; fullName: string; role: Role; outletId: string | null; stationCode?: string;
  }> = [
    { email: "admin@bowlful.test", fullName: "Demo Administrator", role: "ADMINISTRATOR", outletId: null },
    { email: "shiftlead.hsr@bowlful.test", fullName: "Demo Shift Lead HSR", role: "SHIFT_LEAD", outletId: hsr.id },
    { email: "orderdesk.hsr@bowlful.test", fullName: "Demo Order Desk HSR", role: "ORDER_DESK", outletId: hsr.id },
    { email: "station.curry.hsr@bowlful.test", fullName: "Demo Curry Station HSR", role: "STATION", outletId: hsr.id, stationCode: "CURRY" },
    { email: "packer.hsr@bowlful.test", fullName: "Demo Packer HSR", role: "PACKER", outletId: hsr.id },
    { email: "headchef@bowlful.test", fullName: "Demo Head Chef", role: "HEAD_CHEF", outletId: null },
    { email: "viewer@bowlful.test", fullName: "Demo Viewer", role: "VIEWER", outletId: null },
  ];
  for (const u of users) {
    await prisma.user.upsert({
      where: { tenantId_email: { tenantId: tenant.id, email: u.email } },
      update: { fullName: u.fullName, role: u.role, outletId: u.outletId, passwordHash, isActive: true },
      create: {
        tenantId: tenant.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        outletId: u.outletId,
        stationId: u.stationCode ? stationByCode.get(u.stationCode)!.id : null,
        passwordHash,
      },
    });
  }

  console.log(`Baseline seed done for tenant ${tenant.slug} (dev password: ${DEV_PASSWORD})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

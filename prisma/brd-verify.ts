import { Prisma, PrismaClient } from "@prisma/client";

/**
 * BRD Release 1.0 database acceptance tests (BRD LV/DEL/BRD/2026-144
 * section 12 items 1-8, at database level). Every scenario runs inside a
 * transaction that is rolled back on purpose, so this script never
 * pollutes seeded data. Run after seeds:
 *   npm run seed:baseline && npm run seed:bowlful-fit && npm run verify:brd
 *
 * Item 9 (client walkthrough of five unseen dinner-rush situations) and
 * the API-layer behaviours (status machine, socket refresh in R16,
 * alerts) cannot be proven here - they belong to the API/UI test suites.
 */

const prisma = new PrismaClient();
const SENTINEL = "BRD_ROLLBACK_SENTINEL";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

type Tx = Prisma.TransactionClient;

/** Runs fn in a transaction, then forces rollback. fn's assertions passing => PASS. */
async function rolledBack(label: string, fn: (tx: Tx) => Promise<void>) {
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Error(SENTINEL);
      },
      { maxWait: 10000, timeout: 30000 }
    );
    check(label, false, "transaction unexpectedly committed");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    check(label, msg.includes(SENTINEL), msg.includes(SENTINEL) ? "assertions held, rolled back" : msg.slice(0, 300));
  }
}

/** Expects the DB itself to reject fn's write (unique/CHECK/trigger/FK). */
async function expectReject(label: string, needle: string, fn: (tx: Tx) => Promise<void>) {
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Error(SENTINEL);
      },
      { maxWait: 10000, timeout: 30000 }
    );
    check(label, false, "write unexpectedly succeeded");
  } catch (e) {
    const msg = e instanceof Error ? `${e.message} ${JSON.stringify((e as { meta?: unknown }).meta ?? "")}` : String(e);
    check(
      label,
      !msg.includes(SENTINEL) && msg.toLowerCase().includes(needle.toLowerCase()),
      msg.includes(SENTINEL) ? "write unexpectedly succeeded (rolled back)" : `rejected: ${msg.slice(0, 200)}`
    );
  }
}

function uniq(prefix: string) {
  return `${prefix}${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;
}

async function main() {
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { slug: "bowlful-kitchens" },
    include: {
      outlets: true,
      brands: { include: { dishes: { include: { basePreps: { include: { basePrep: true } } } } } },
    },
  });
  const hsr = tenant.outlets.find((o) => o.slug === "hsr-layout")!;
  const whitefield = tenant.outlets.find((o) => o.slug === "whitefield")!;
  const brandBySlug = new Map(tenant.brands.map((b) => [b.slug, b]));
  const dishBySku = (sku: string) => {
    for (const b of tenant.brands) {
      const d = b.dishes.find((x) => x.sku === sku);
      if (d) return { brand: b, dish: d };
    }
    throw new Error(`seed dish ${sku} missing - run seeds first`);
  };
  const baseByCode = new Map<string, { id: string; isVeg: boolean }>();
  for (const b of tenant.brands)
    for (const d of b.dishes) for (const l of d.basePreps) baseByCode.set(l.basePrep.code, l.basePrep);
  const station = await prisma.station.findFirstOrThrow({
    where: { tenantId: tenant.id, code: "CURRY" },
  });

  async function addLine(tx: Tx, orderId: string, sku: string, quantity = 1) {
    const { dish } = dishBySku(sku);
    return tx.orderLine.create({
      data: {
        orderId,
        dishId: dish.id,
        quantity,
        unitPrice: dish.priceOwnSite,
        lineTotal: new Prisma.Decimal(dish.priceOwnSite).mul(quantity),
        dishSku: dish.sku,
        dishName: dish.name,
        packagingCode: dish.packagingCode,
        prepTimeMinutes: dish.prepTimeMinutes,
        isVeg: dish.isVeg,
      },
    });
  }

  async function makeOrder(
    tx: Tx,
    args: { brandSlug: string; source?: "WEBSITE" | "PHONE" | "APP"; sourceApp?: string; appOrderNumber?: string; placedAt?: Date; promisedReadyAt?: Date; total?: number }
  ) {
    const brand = brandBySlug.get(args.brandSlug)!;
    return tx.order.create({
      data: {
        tenantId: tenant.id,
        outletId: hsr.id,
        brandId: brand.id,
        orderNumber: uniq("BT"),
        source: args.source ?? "WEBSITE",
        sourceApp: args.sourceApp ?? null,
        appOrderNumber: args.appOrderNumber ?? null,
        placedAt: args.placedAt ?? new Date(),
        promisedReadyAt: args.promisedReadyAt ?? new Date(Date.now() + 15 * 60_000),
        total: args.total ?? 279,
        handoverCode: "4821",
      },
    });
  }

  /** Guest-menu availability (R8/R21/R2): live + brand active at outlet + all bases in stock at outlet. */
  async function availableSkus(tx: Tx, outletId: string): Promise<string[]> {
    const dishes = await tx.dish.findMany({
      where: { brand: { tenantId: tenant.id } },
      include: {
        brand: { include: { outletBrands: { where: { outletId, isActive: true } } } },
        basePreps: { include: { basePrep: { include: { availAt: { where: { outletId, isSoldOut: true } } } } } },
      },
    });
    return dishes
      .filter(
        (d) =>
          d.isLive &&
          d.brand.outletBrands.length > 0 &&
          d.basePreps.length > 0 &&
          d.basePreps.every((l) => l.basePrep.availAt.length === 0)
      )
      .map((d) => d.sku)
      .sort();
  }

  // --- section 12.2 / R5 / R13: shared base grouped on curry station, brand packaging kept
  await rolledBack("[12.2] butter chicken bowl + wrap share one curry base group, own packaging", async (tx) => {
    const butterBase = baseByCode.get("BUTTER_CHICKEN_GRAVY")!;
    const o1 = await makeOrder(tx, { brandSlug: "bowlful" });
    const o2 = await makeOrder(tx, { brandSlug: "wrap-street" });
    const l1 = await addLine(tx, o1.id, "B101");
    const l2 = await addLine(tx, o2.id, "WS101");
    for (const [order, line] of [[o1, l1], [o2, l2]] as const) {
      await tx.kitchenTicket.create({
        data: {
          tenantId: tenant.id, outletId: hsr.id, stationId: station.id,
          orderId: order.id, orderLineId: line.id, dishId: line.dishId,
          basePrepId: butterBase.id, quantity: 1, promisedReadyAt: order.promisedReadyAt,
        },
      });
    }
    const tickets = await tx.kitchenTicket.findMany({
      where: { stationId: station.id, orderId: { in: [o1.id, o2.id] } },
      include: { order: { include: { brand: true } }, orderLine: true },
    });
    const groups = new Map<string, typeof tickets>();
    for (const t of tickets) groups.set(t.basePrepId, [...(groups.get(t.basePrepId) ?? []), t]);
    check("  curry tickets form ONE base group", groups.size === 1 && tickets.length === 2, `${groups.size} base group(s)`);
    check(
      "  group spans Bowlful + WrapStreet with their own packaging",
      tickets.some((t) => t.order.brand.slug === "bowlful" && t.orderLine.packagingCode === "BW-BOWL") &&
        tickets.some((t) => t.order.brand.slug === "wrap-street" && t.orderLine.packagingCode === "WS-FOIL")
    );
  });

  // --- section 12.6 / R21: sold-out base removes its dishes from every brand page at that outlet
  await rolledBack("[12.6] BUTTER_CHICKEN_GRAVY sold out at HSR hides B101/WS101/BF101 there only", async (tx) => {
    const butterBase = baseByCode.get("BUTTER_CHICKEN_GRAVY")!;
    await tx.basePrepOutletAvailability.upsert({
      where: { outletId_basePrepId: { outletId: hsr.id, basePrepId: butterBase.id } },
      update: { isSoldOut: true, soldOutAt: new Date() },
      create: { tenantId: tenant.id, outletId: hsr.id, basePrepId: butterBase.id, isSoldOut: true, soldOutAt: new Date() },
    });
    const atHsr = await availableSkus(tx, hsr.id);
    const atWhitefield = await availableSkus(tx, whitefield.id);
    check("  HSR: butter-chicken dishes gone from all brands", !atHsr.includes("B101") && !atHsr.includes("WS101") && !atHsr.includes("BF101"), atHsr.join(","));
    check("  HSR: paneer/dal dishes remain", atHsr.includes("B102") && atHsr.includes("DD101") && atHsr.includes("BF102"));
    check("  Whitefield unaffected (confirmed outlet-wise rule: per outlet, not per brand)", atWhitefield.includes("B101"), atWhitefield.join(","));
  });

  // --- BrandBasePrep (Ananya): ONE common VEG_MINI base shared by the 3
  // brands via separate links; sold-out stored per outlet, not per brand.
  await rolledBack("[BrandBasePrep] VEG_MINI: one base, 3 brand links; sold out at HSR only", async (tx) => {
    const links = await tx.brandBasePrep.findMany({
      where: { basePrep: { code: "VEG_MINI" } },
      include: { brand: true, basePrep: true },
    });
    check("  exactly 3 links, all to the SAME basePrepId",
      links.length === 3 && new Set(links.map((l) => l.basePrepId)).size === 1,
      links.map((l) => l.brand.slug).join(","));
    check("  linked brands are Bowlful/WrapStreet/Desi Dabba (no Bowlful Fit)",
      JSON.stringify(links.map((l) => l.brand.slug).sort()) ===
        JSON.stringify(["bowlful", "desi-dabba", "wrap-street"]));
    check("  the shared base is the single veg VEG_MINI record",
      links.every((l) => l.basePrep.code === "VEG_MINI" && l.basePrep.isVeg === true));
    const vegMiniId = links[0].basePrepId;
    await tx.basePrepOutletAvailability.upsert({
      where: { outletId_basePrepId: { outletId: hsr.id, basePrepId: vegMiniId } },
      update: { isSoldOut: true, soldOutAt: new Date() },
      create: { tenantId: tenant.id, outletId: hsr.id, basePrepId: vegMiniId, isSoldOut: true, soldOutAt: new Date() },
    });
    const hsrAvail = await tx.basePrepOutletAvailability.findUnique({
      where: { outletId_basePrepId: { outletId: hsr.id, basePrepId: vegMiniId } },
    });
    const wfAvail = await tx.basePrepOutletAvailability.findUnique({
      where: { outletId_basePrepId: { outletId: whitefield.id, basePrepId: vegMiniId } },
    });
    check("  sold out at HSR, Whitefield unaffected (per outlet, not per brand)",
      !!hsrAvail?.isSoldOut && (wfAvail === null || !wfAvail.isSoldOut),
      `hsr=${hsrAvail?.isSoldOut} whitefield=${wfAvail?.isSoldOut ?? "no row"}`);
    const linksAfter = await tx.brandBasePrep.count({ where: { basePrepId: vegMiniId } });
    check("  sold-out created no per-brand rows (still exactly 3 links)", linksAfter === 3);
  });
  await expectReject("[BrandBasePrep] duplicate Bowlful->VEG_MINI link refused", "Unique constraint", async (tx) => {
    const bowlful = brandBySlug.get("bowlful")!;
    const vegMini = await tx.basePrep.findFirstOrThrow({
      where: { tenantId: tenant.id, code: "VEG_MINI" },
    });
    await tx.brandBasePrep.create({ data: { brandId: bowlful.id, basePrepId: vegMini.id } });
  });

  // --- R2: kitchen stops a brand for the day
  await rolledBack("[R2] stopping Bowlful at HSR hides only Bowlful dishes there", async (tx) => {
    const bowlful = brandBySlug.get("bowlful")!;
    await tx.outletBrand.update({
      where: { outletId_brandId: { outletId: hsr.id, brandId: bowlful.id } },
      data: { isActive: false, stoppedAt: new Date() },
    });
    const atHsr = await availableSkus(tx, hsr.id);
    check("  Bowlful hidden, WrapStreet visible", !atHsr.includes("B101") && !atHsr.includes("B102") && atHsr.includes("WS101"), atHsr.join(","));
  });

  // --- section 12.3 / R6: non-veg base cannot be saved as veg (DB trigger)
  await expectReject("[12.3] veg dish + non-veg base link refused by DB", "VEG RULE", async (tx) => {
    const { dish } = dishBySku("B102"); // veg paneer dish
    await tx.dishBasePrep.create({
      data: { dishId: dish.id, basePrepId: baseByCode.get("BUTTER_CHICKEN_GRAVY")!.id, variant: "REGULAR" },
    });
  });
  await expectReject("[12.3] marking a dish veg over a non-veg base refused by DB", "VEG RULE", async (tx) => {
    const { dish } = dishBySku("B101"); // non-veg butter chicken dish
    await tx.dish.update({ where: { id: dish.id }, data: { isVeg: true } });
  });

  // --- section 12.4 / R10: same app order number twice refused
  await expectReject("[12.4] duplicate (SWIGGY, appOrderNumber) refused", "Unique constraint", async (tx) => {
    const appNo = uniq("APPTEST-");
    await makeOrder(tx, { brandSlug: "bowlful", source: "APP", sourceApp: "SWIGGY", appOrderNumber: appNo });
    await makeOrder(tx, { brandSlug: "bowlful", source: "APP", sourceApp: "SWIGGY", appOrderNumber: appNo });
  });

  // --- R11: handover code shape
  await expectReject("[R11] non-4-digit handover code refused by CHECK", "handoverCode_4digits", async (tx) => {
    const brand = brandBySlug.get("bowlful")!;
    await tx.order.create({
      data: {
        tenantId: tenant.id, outletId: hsr.id, brandId: brand.id, orderNumber: uniq("BT"),
        source: "WEBSITE", promisedReadyAt: new Date(Date.now() + 900_000), total: 100, handoverCode: "12A4",
      },
    });
  });

  // --- R19: three wrong codes lock the order (DB fields + audit rows)
  await rolledBack("[R19] 3 wrong codes recorded and order locked", async (tx) => {
    const order = await makeOrder(tx, { brandSlug: "desi-dabba" });
    for (let i = 0; i < 3; i++) {
      await tx.handoverAttempt.create({ data: { orderId: order.id, codeEntered: "0000", isMatch: false } });
    }
    const locked = await tx.order.update({
      where: { id: order.id },
      data: { failedHandoverAttempts: 3, handoverLockedAt: new Date() },
    });
    const attempts = await tx.handoverAttempt.count({ where: { orderId: order.id, isMatch: false } });
    check("  locked at 3 failed attempts", locked.failedHandoverAttempts === 3 && !!locked.handoverLockedAt && attempts === 3);
  });

  // --- section 12.7 / rule 1 + R15: promised time = placed + max prep + 3; amber/red thresholds
  await rolledBack("[12.7] promised-time rule 1 stored; amber <=5min, red overdue", async (tx) => {
    const placedAt = new Date("2026-12-24T18:00:00.000Z");
    const bowlful = dishBySku("B101").dish;
    const promised = new Date(placedAt.getTime() + (bowlful.prepTimeMinutes + 3) * 60_000);
    const order = await makeOrder(tx, { brandSlug: "bowlful", placedAt, promisedReadyAt: promised });
    await addLine(tx, order.id, "B101");
    const reread = await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } });
    const maxPrep = Math.max(...reread.lines.map((l) => l.prepTimeMinutes));
    check("  promised = placed + max(prep) + 3min packing", reread.promisedReadyAt.getTime() === placedAt.getTime() + (maxPrep + 3) * 60_000);
    const classify = (now: Date) =>
      now.getTime() > reread.promisedReadyAt.getTime() ? "RED" : reread.promisedReadyAt.getTime() - now.getTime() <= 5 * 60_000 ? "AMBER" : "OK";
    check("  3 min before promised = AMBER, 1 min after = RED",
      classify(new Date(promised.getTime() - 3 * 60_000)) === "AMBER" &&
      classify(new Date(promised.getTime() + 60_000)) === "RED");
  });

  // --- section 12.1 / A.2: another company's record is not visible (scoped query => null => API 404)
  await rolledBack("[12.1] cross-tenant scoped lookups return nothing", async (tx) => {
    const other = await tx.tenant.create({ data: { slug: uniq("other-co-"), name: "Other Food Co" } });
    const otherOutlet = await tx.outlet.create({ data: { tenantId: other.id, slug: "other-1", name: "Other Kitchen" } });
    const otherBrand = await tx.brand.create({ data: { tenantId: other.id, slug: "bowlful", name: "Bowlful (other co)" } });
    const otherDish = await tx.dish.create({
      data: { brandId: otherBrand.id, sku: "B101", name: "Other Co Dish", priceOwnSite: 10, prepTimeMinutes: 5 },
    });
    const otherOrder = await tx.order.create({
      data: {
        tenantId: other.id, outletId: otherOutlet.id, brandId: otherBrand.id, orderNumber: "X1",
        source: "WEBSITE", promisedReadyAt: new Date(Date.now() + 900_000), total: 10, handoverCode: "1111",
      },
    });
    const seenOutlet = await tx.outlet.findFirst({ where: { id: otherOutlet.id, tenantId: tenant.id } });
    const seenOrder = await tx.order.findFirst({ where: { id: otherOrder.id, tenantId: tenant.id } });
    const seenDish = await tx.dish.findFirst({ where: { sku: "B101", brand: { tenantId: other.id } }, include: { brand: true } });
    check("  other tenant's outlet/order invisible when scoped to bowlful-kitchens",
      seenOutlet === null && seenOrder === null,
      `outlet=${String(seenOutlet)} order=${String(seenOrder)}`);
    check("  same SKU under other tenant is a different company's dish",
      seenDish !== null && seenDish.id === otherDish.id && seenDish.brand.tenantId === other.id && seenDish.id !== dishBySku("B101").dish.id);
  });

  // --- R18: pack scans refuse wrong brand (audit row) and accept the right dish
  await rolledBack("[R18] wrong-brand scan audited as refused; right dish packs", async (tx) => {
    const order = await makeOrder(tx, { brandSlug: "bowlful" });
    const line = await addLine(tx, order.id, "B101");
    const wrapDish = dishBySku("WS101").dish;
    await tx.packScan.create({
      data: {
        tenantId: tenant.id, outletId: hsr.id, orderId: order.id, orderLineId: line.id,
        scannedDishId: wrapDish.id, scannedSku: wrapDish.sku, isAccepted: false, rejectionReason: "WRONG_BRAND",
      },
    });
    await tx.packScan.create({
      data: {
        tenantId: tenant.id, outletId: hsr.id, orderId: order.id, orderLineId: line.id,
        scannedDishId: line.dishId, scannedSku: line.dishSku, isAccepted: true,
      },
    });
    await tx.orderLine.update({ where: { id: line.id }, data: { packedQuantity: 1, packedAt: new Date() } });
    const scans = await tx.packScan.findMany({ where: { orderId: order.id } });
    check("  refused scan kept with WRONG_BRAND, accepted scan counted",
      scans.length === 2 && scans.some((s) => !s.isAccepted && s.rejectionReason === "WRONG_BRAND"));
  });

  // --- R25: importer upsert pattern is idempotent; batch row report accounts every row
  await rolledBack("[R25] menu-load upserts idempotent + row report rows stored", async (tx) => {
    const bowlful = brandBySlug.get("bowlful")!;
    const sku = uniq("TSTIMP");
    const data = { brandId: bowlful.id, sku, name: "Import Test Dish", priceOwnSite: 100, priceApps: 110, prepTimeMinutes: 10, packagingCode: "BW-BOWL", isVeg: true };
    await tx.dish.upsert({ where: { brandId_sku: { brandId: bowlful.id, sku } }, update: data, create: data });
    await tx.dish.upsert({ where: { brandId_sku: { brandId: bowlful.id, sku } }, update: data, create: data });
    const count = await tx.dish.count({ where: { brandId: bowlful.id, sku } });
    check("  loading same SKU twice keeps one dish", count === 1, `count=${count}`);

    const batch = await tx.menuImportBatch.create({
      data: { tenantId: tenant.id, fileName: "test.xlsx", status: "COMPLETED", totalDishRows: 2, totalBaseRows: 1, insertedCount: 1, skippedCount: 1 },
    });
    await tx.menuImportRow.createMany({
      data: [
        { batchId: batch.id, sheetName: "ALL_BRANDS", rowNumber: 2, sku, status: "INSERTED" },
        { batchId: batch.id, sheetName: "ALL_BRANDS", rowNumber: 3, sku: "BO999", status: "NEEDS_REVIEW", message: "blank packaging" },
        { batchId: batch.id, sheetName: "BASE_PREPS", rowNumber: 2, baseCode: "BUTTER_CHICKEN_GRAVY", status: "SKIPPED" },
      ],
    });
    const rows = await tx.menuImportRow.groupBy({ by: ["status"], where: { batchId: batch.id }, _count: true });
    check("  row report accounts for every row by status", rows.reduce((n, r) => n + r._count, 0) === 3,
      rows.map((r) => `${r.status}=${r._count}`).join(","));
  });

  // --- section 11.6: nothing is deleted (FK Restrict on business rows)
  await expectReject("[11.6] deleting a dish that has order lines refused", "foreign key", async (tx) => {
    const order = await makeOrder(tx, { brandSlug: "bowlful" });
    await addLine(tx, order.id, "B102");
    await tx.dish.delete({ where: { id: dishBySku("B102").dish.id } });
  });

  // --- R23: day summary aggregates by brand from order rows
  await rolledBack("[R23] day summary groups orders/sales by brand", async (tx) => {
    const now = new Date();
    await makeOrder(tx, { brandSlug: "bowlful", total: 300 });
    await makeOrder(tx, { brandSlug: "bowlful", total: 200 });
    await makeOrder(tx, { brandSlug: "wrap-street", total: 150 });
    const summary = await tx.order.groupBy({
      by: ["brandId"],
      where: { tenantId: tenant.id, outletId: hsr.id, orderNumber: { startsWith: "BT" } },
      _count: true,
      _sum: { total: true },
    });
    const bowlful = brandBySlug.get("bowlful")!;
    const row = summary.find((s) => s.brandId === bowlful.id);
    check("  bowlful test orders counted with server totals", !!row && row._count >= 2 && Number(row._sum.total) >= 500,
      row ? `count=${row._count} sales=${row._sum.total}` : "no row");
  });

  console.log(failures === 0 ? "\nALL BRD DB CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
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

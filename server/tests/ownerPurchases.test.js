import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { StockMovement } from "../src/models/StockMovement.js";
import { Variant } from "../src/models/Variant.js";
import { makeProduct, makeVariant } from "./helpers/catalog.js";
import {
  authHeader,
  clearDatabase,
  createUser,
  startTestDatabase,
  stopTestDatabase,
  testConfig,
} from "./helpers/testApp.js";

let app;
beforeAll(async () => {
  await startTestDatabase();
  app = createApp(testConfig());
});
afterAll(stopTestDatabase);
beforeEach(clearDatabase);

const post = (token, path, body) =>
  request(app).post(path).set(authHeader(token)).send(body);
const get = (token, path) => request(app).get(path).set(authHeader(token));

async function setup() {
  const admin = await createUser();
  const sup = await post(admin.token, "/api/owner/suppliers", {
    name: "Ravi Textiles",
    phone: "9999999999",
    openingBalancePaise: 100000,
  });
  const product = await makeProduct();
  const variant = await makeVariant(product._id, {
    currentStock: 5,
    costPaise: 30000,
  });
  return { admin, supplier: sup.body.supplier, variant };
}

test("only the admin can use suppliers and purchases", async () => {
  const cashier = await createUser({ username: "till1", role: "cashier" });
  expect((await get(cashier.token, "/api/owner/suppliers")).status).toBe(403);
  expect((await get(cashier.token, "/api/owner/purchases")).status).toBe(403);
  expect((await request(app).get("/api/owner/suppliers")).status).toBe(401);
});

test("a purchase adds stock, records a movement and sets what is owed", async () => {
  const { admin, supplier, variant } = await setup();
  expect(supplier.balancePaise).toBe(100000);

  const res = await post(admin.token, "/api/owner/purchases", {
    supplierId: supplier.id,
    date: "2026-11-20",
    billNo: "A-17",
    lines: [{ variantId: variant._id, quantity: 20, costPaise: 32000 }],
    paidPaise: 200000,
    method: "cash",
  });
  expect(res.status).toBe(201);
  expect(res.body.purchase).toMatchObject({
    totalPaise: 640000,
    paidPaise: 200000,
    duePaise: 440000,
  });

  expect((await Variant.findById(variant._id)).currentStock).toBe(25);
  const moves = await StockMovement.find({ referenceId: res.body.purchase.id });
  expect(moves).toHaveLength(1);
  expect(moves[0]).toMatchObject({
    type: "purchase",
    quantityChange: 20,
    stockAfter: 25,
  });
  // cost is NOT changed unless asked
  expect((await Variant.findById(variant._id)).costPaise).toBe(30000);

  const detail = await get(admin.token, `/api/owner/suppliers/${supplier.id}`);
  expect(detail.body.supplier.balancePaise).toBe(100000 + 440000);
  expect(await AuditLog.countDocuments({ action: "purchase.created" })).toBe(1);
});

test("updateCost changes the item's cost price", async () => {
  const { admin, supplier, variant } = await setup();
  await post(admin.token, "/api/owner/purchases", {
    supplierId: supplier.id,
    date: "2026-11-20",
    lines: [{ variantId: variant._id, quantity: 1, costPaise: 35000 }],
    updateCost: true,
  });
  expect((await Variant.findById(variant._id)).costPaise).toBe(35000);
});

test("meter items are priced per meter for the centimetres bought", async () => {
  const { admin, supplier } = await setup();
  const product = await makeProduct({ name: "Suiting" });
  const cloth = await makeVariant(product._id, {
    unit: "meter",
    currentStock: 0,
  });
  const res = await post(admin.token, "/api/owner/purchases", {
    supplierId: supplier.id,
    date: "2026-11-20",
    lines: [{ variantId: cloth._id, quantity: 250, costPaise: 40000 }],
  });
  expect(res.body.purchase.totalPaise).toBe(100000);
  expect((await Variant.findById(cloth._id)).currentStock).toBe(250);
});

test("bad purchases are refused and change nothing", async () => {
  const { admin, supplier, variant } = await setup();
  const ok = {
    supplierId: supplier.id,
    date: "2026-11-20",
    lines: [{ variantId: variant._id, quantity: 1, costPaise: 100 }],
  };
  for (const bad of [
    { ...ok, lines: [] },
    { ...ok, lines: [{ variantId: "nope", quantity: 1, costPaise: 100 }] },
    { ...ok, lines: [{ variantId: variant._id, quantity: 0, costPaise: 100 }] },
    { ...ok, paidPaise: 999999 },
    { ...ok, date: "2026-02-30" },
    { ...ok, supplierId: "missing" },
  ]) {
    const r = await post(admin.token, "/api/owner/purchases", bad);
    expect([400, 404]).toContain(r.status);
  }
  expect((await Variant.findById(variant._id)).currentStock).toBe(5);
});

test("a payment lowers the balance and can be cancelled", async () => {
  const { admin, supplier } = await setup();
  const pay = await post(
    admin.token,
    `/api/owner/suppliers/${supplier.id}/payments`,
    {
      date: "2026-11-21",
      amountPaise: 30000,
      method: "upi",
    },
  );
  expect(pay.status).toBe(201);
  expect(pay.body.balancePaise).toBe(70000);
  const cancel = await post(
    admin.token,
    `/api/owner/suppliers/payments/${pay.body.payment.id}/cancel`,
    { reason: "wrong entry" },
  );
  expect(cancel.status).toBe(200);
  expect(
    (await get(admin.token, `/api/owner/suppliers/${supplier.id}`)).body
      .supplier.balancePaise,
  ).toBe(100000);
  expect(
    (
      await post(
        admin.token,
        `/api/owner/suppliers/payments/${pay.body.payment.id}/cancel`,
        { reason: "again" },
      )
    ).status,
  ).toBe(409);
});

test("cancelling a purchase takes the stock back; refused if it was already sold", async () => {
  const { admin, supplier, variant } = await setup();
  const made = await post(admin.token, "/api/owner/purchases", {
    supplierId: supplier.id,
    date: "2026-11-20",
    lines: [{ variantId: variant._id, quantity: 10, costPaise: 30000 }],
  });
  const id = made.body.purchase.id;

  await Variant.updateOne({ _id: variant._id }, { $set: { currentStock: 3 } }); // 12 sold
  const refused = await post(admin.token, `/api/owner/purchases/${id}/cancel`, {
    reason: "mistake",
  });
  expect(refused.status).toBe(409);
  expect(
    (await get(admin.token, `/api/owner/purchases/${id}`)).body.purchase.status,
  ).toBe("active");

  await Variant.updateOne({ _id: variant._id }, { $set: { currentStock: 15 } });
  const ok = await post(admin.token, `/api/owner/purchases/${id}/cancel`, {
    reason: "mistake",
  });
  expect(ok.status).toBe(200);
  expect((await Variant.findById(variant._id)).currentStock).toBe(5);
  expect(
    (
      await post(admin.token, `/api/owner/purchases/${id}/cancel`, {
        reason: "again",
      })
    ).status,
  ).toBe(409);
  expect(
    (await get(admin.token, `/api/owner/suppliers/${supplier.id}`)).body
      .supplier.balancePaise,
  ).toBe(100000);
});

test("a supplier is made inactive, not deleted, and cannot take new purchases", async () => {
  const { admin, supplier, variant } = await setup();
  const r = await request(app)
    .patch(`/api/owner/suppliers/${supplier.id}`)
    .set(authHeader(admin.token))
    .send({ status: "inactive" });
  expect(r.status).toBe(200);
  expect(
    (await get(admin.token, "/api/owner/suppliers")).body.items,
  ).toHaveLength(0);
  expect(
    (await get(admin.token, "/api/owner/suppliers?status=all")).body.items,
  ).toHaveLength(1);
  const buy = await post(admin.token, "/api/owner/purchases", {
    supplierId: supplier.id,
    date: "2026-11-20",
    lines: [{ variantId: variant._id, quantity: 1, costPaise: 1 }],
  });
  expect(buy.status).toBe(409);
});

test("items can be found by barcode in any case, SKU or product name", async () => {
  const { admin, variant } = await setup();
  const byCode = await get(
    admin.token,
    `/api/owner/purchases/items/search?q=${variant.barcode.toLowerCase()}`,
  );
  expect(byCode.body.items.map((i) => i.variantId)).toEqual([variant._id]);
  const byName = await get(
    admin.token,
    "/api/owner/purchases/items/search?q=cotton",
  );
  expect(byName.body.items).toHaveLength(1);
  expect(byName.body.items[0]).toMatchObject({
    productName: "Cotton Shirt",
    currentStock: 5,
  });
  expect(
    (await get(admin.token, "/api/owner/purchases/items/search?q=zzz")).body
      .items,
  ).toEqual([]);
  expect(
    (await get(admin.token, "/api/owner/purchases/items/search?q=(")).status,
  ).toBe(200);
});

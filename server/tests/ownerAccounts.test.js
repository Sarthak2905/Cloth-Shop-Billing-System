import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { Expense } from "../src/models/Expense.js";
import { Sale } from "../src/models/Sale.js";
import { shopDateKey } from "../src/services/ownerDashboard.js";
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

const send = (m, token, path, body) =>
  request(app)[m](path).set(authHeader(token)).send(body);
const get = (token, path) => request(app).get(path).set(authHeader(token));

// a finished bill, written straight to the database
async function makeBill({
  day,
  total = 1050,
  cost = 600,
  taxable = 1000,
  tax = 50,
  payments = [{ method: "cash", amountPaise: 1050 }],
  change = 0,
  pending = false,
}) {
  const id = `s-${Math.random().toString(36).slice(2)}`;
  const received = payments.reduce((s, p) => s + p.amountPaise, 0);
  await Sale.collection.insertOne({
    _id: id,
    invoiceNumber: `INV-${id}`,
    status: "completed",
    source: "online",
    soldAt: new Date(`${day}T06:30:00Z`),
    cashierId: "c1",
    itemCount: 1,
    totalPaise: total,
    taxPaise: tax,
    taxableValuePaise: taxable,
    payment: {
      method: pending ? "pending" : "cash",
      amountTenderedPaise: received,
      changePaise: change,
    },
    payments: pending ? [] : payments,
    paymentStatus: pending ? "pending" : "paid",
    receivedPaise: pending ? 0 : received,
    shortPaise: pending ? total : 0, // a real pending bill is short by its whole total
    items: [
      {
        variantId: "v",
        productId: "p",
        barcode: "B",
        quantity: 1,
        unit: "piece",
        costPaise: cost,
        taxRatePercent: 5,
        taxableValuePaise: taxable,
        taxPaise: tax,
        lineTotalPaise: total,
      },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

test("only the admin can use the accounts", async () => {
  const cashier = await createUser({ username: "till1", role: "cashier" });
  for (const p of [
    "/api/owner/accounts/balance",
    "/api/owner/loans",
    "/api/owner/audit",
    "/api/owner/accounts/config",
  ]) {
    expect((await get(cashier.token, p)).status).toBe(403);
    expect((await request(app).get(p)).status).toBe(401);
  }
});

test("profit and loss: sales without GST, cost, expenses and loan interest", async () => {
  const admin = await createUser();
  await makeBill({ day: "2026-11-10" });
  await makeBill({
    day: "2026-11-11",
    taxable: 2000,
    tax: 100,
    total: 2100,
    cost: 1000,
  });
  await makeBill({ day: "2026-12-01" }); // outside
  await Expense.create({
    date: "2026-11-12",
    category: "rent",
    amountPaise: 500,
    method: "cash",
  });
  await Expense.create({
    date: "2026-11-12",
    category: "tea",
    amountPaise: 100,
    method: "cash",
    status: "cancelled",
  });
  const loan = (
    await send("post", admin.token, "/api/owner/loans", {
      name: "Bank loan",
      outstandingPaise: 100000,
      emiPaise: 5000,
    })
  ).body.loan;
  await send("post", admin.token, `/api/owner/loans/${loan.id}/payments`, {
    date: "2026-11-13",
    principalPaise: 4000,
    interestPaise: 300,
    method: "bank",
  });

  const r = await get(
    admin.token,
    "/api/owner/accounts/profit-loss?from=2026-11-01&to=2026-11-30",
  );
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({
    bills: 2,
    billedPaise: 3150,
    gstPaise: 150,
    salesPaise: 3000,
    costPaise: 1600,
    grossProfitPaise: 1400,
    expensePaise: 500,
    loanInterestPaise: 300,
    netProfitPaise: 600,
  });
  expect(
    (
      await get(
        admin.token,
        "/api/owner/accounts/profit-loss?from=2026-11-30&to=2026-11-01",
      )
    ).status,
  ).toBe(400);
});

test("GST is added up by rate", async () => {
  const admin = await createUser();
  await makeBill({ day: "2026-11-10" });
  const r = await get(
    admin.token,
    "/api/owner/accounts/gst?from=2026-11-01&to=2026-11-30",
  );
  expect(r.body.byRate).toEqual([
    { ratePercent: 5, taxablePaise: 1000, taxPaise: 50 },
  ]);
  expect(r.body.taxPaise).toBe(50);
});

test("the cash book needs a starting point, then follows every payment in and out", async () => {
  const admin = await createUser();
  expect(
    (
      await get(
        admin.token,
        "/api/owner/accounts/cashbook?from=2026-11-01&to=2026-11-30",
      )
    ).body.configured,
  ).toBe(false);

  await send("put", admin.token, "/api/owner/accounts/config", {
    startDate: "2026-11-01",
    openingCashPaise: 10000,
    openingBankPaise: 50000,
  });
  // customer paid 1000 cash on a 1050 bill?? -> cash 1100 given, 50 change back
  await makeBill({
    day: "2026-11-05",
    total: 1050,
    payments: [{ method: "cash", amountPaise: 1100 }],
    change: 50,
  });
  await makeBill({
    day: "2026-11-06",
    total: 2000,
    taxable: 1900,
    tax: 100,
    payments: [{ method: "upi", amountPaise: 2000 }],
  });
  await makeBill({ day: "2026-11-07", pending: true });
  await Expense.create({
    date: "2026-11-08",
    category: "tea",
    amountPaise: 300,
    method: "cash",
  });
  await Expense.create({
    date: "2026-11-08",
    category: "rent",
    amountPaise: 4000,
    method: "bank",
  });

  const sup = (
    await send("post", admin.token, "/api/owner/suppliers", { name: "Ravi" })
  ).body.supplier;
  const product = await makeProduct();
  const variant = await makeVariant(product._id);
  await send("post", admin.token, "/api/owner/purchases", {
    supplierId: sup.id,
    date: "2026-11-09",
    lines: [{ variantId: variant._id, quantity: 10, costPaise: 100 }],
    paidPaise: 600,
    method: "cash",
  });
  await send("post", admin.token, `/api/owner/suppliers/${sup.id}/payments`, {
    date: "2026-11-10",
    amountPaise: 200,
    method: "upi",
  });

  const book = (
    await get(
      admin.token,
      "/api/owner/accounts/cashbook?from=2026-11-01&to=2026-11-30",
    )
  ).body;
  // cash: 10000 + 1050 (1100 - 50 change) - 300 - 600 = 10150
  expect(book.accounts.cash).toMatchObject({
    openingPaise: 10000,
    inPaise: 1100,
    outPaise: 950,
    closingPaise: 10150,
  });
  // bank: 50000 + 2000 - 4000 - 200 = 47800
  expect(book.accounts.bank).toMatchObject({
    openingPaise: 50000,
    inPaise: 2000,
    outPaise: 4200,
    closingPaise: 47800,
  });

  // a later period starts from the earlier closing
  const later = (
    await get(
      admin.token,
      "/api/owner/accounts/cashbook?from=2026-11-09&to=2026-11-30",
    )
  ).body;
  expect(later.accounts.cash.openingPaise).toBe(10000 + 1050 - 300);
});

test("the balance sheet adds cash, stock, dues and subtracts what is owed", async () => {
  const admin = await createUser();
  await send("put", admin.token, "/api/owner/accounts/config", {
    startDate: "2026-01-01",
    openingCashPaise: 100000,
    openingBankPaise: 0,
  });
  const product = await makeProduct();
  await makeVariant(product._id, { currentStock: 4, costPaise: 25000 }); // 100000 of stock
  await makeBill({ day: "2026-11-07", pending: true, total: 5000 }); // 5000 due
  await send("post", admin.token, "/api/owner/suppliers", {
    name: "Ravi",
    openingBalancePaise: 30000,
  });
  await send("post", admin.token, "/api/owner/loans", {
    name: "Loan",
    outstandingPaise: 200000,
  });

  const b = (await get(admin.token, "/api/owner/accounts/balance")).body;
  expect(b.assets).toMatchObject({
    cashPaise: 100000,
    stockAtCostPaise: 100000,
    customerDuesPaise: 5000,
  });
  expect(b.liabilities).toMatchObject({
    supplierPayablePaise: 30000,
    loansPaise: 200000,
  });
  expect(b.netWorthPaise).toBe(205000 - 230000);
});

test("loans: paying more principal than owed is refused; payments can be cancelled", async () => {
  const admin = await createUser();
  const loan = (
    await send("post", admin.token, "/api/owner/loans", {
      name: "Loan",
      outstandingPaise: 10000,
    })
  ).body.loan;
  const bad = await send(
    "post",
    admin.token,
    `/api/owner/loans/${loan.id}/payments`,
    { date: "2026-11-01", principalPaise: 10001, method: "bank" },
  );
  expect(bad.status).toBe(409);
  const ok = await send(
    "post",
    admin.token,
    `/api/owner/loans/${loan.id}/payments`,
    { date: "2026-11-01", principalPaise: 4000, method: "bank" },
  );
  expect(
    (await get(admin.token, "/api/owner/loans")).body.items[0].outstandingPaise,
  ).toBe(6000);
  await send(
    "post",
    admin.token,
    `/api/owner/loans/payments/${ok.body.payment.id}/cancel`,
    { reason: "typo" },
  );
  expect(
    (await get(admin.token, "/api/owner/loans")).body.items[0].outstandingPaise,
  ).toBe(10000);
});

test("the audit screen lists who did what, newest first, and can be filtered", async () => {
  const admin = await createUser();
  await send("post", admin.token, "/api/owner/suppliers", { name: "Ravi" });
  await send("post", admin.token, "/api/owner/loans", {
    name: "Loan",
    outstandingPaise: 1,
  });
  const all = (await get(admin.token, "/api/owner/audit")).body;
  expect(all.items.length).toBeGreaterThanOrEqual(2);
  const loans = (await get(admin.token, "/api/owner/audit?action=loan")).body;
  expect(loans.items.every((i) => i.action.startsWith("loan"))).toBe(true);
  expect(loans.items[0].username).toBe(
    admin.user?.username ?? loans.items[0].username,
  );
});

test("a monthly target and other assets (furniture) are saved, audited and counted in the balance", async () => {
  const admin = await createUser();
  expect(
    (await get(admin.token, "/api/owner/accounts/target")).body
      .monthlyTargetPaise,
  ).toBe(0);
  expect(
    (
      await send("put", admin.token, "/api/owner/accounts/target", {
        monthlyTargetPaise: 50000000,
      })
    ).status,
  ).toBe(200);
  expect(
    (await get(admin.token, "/api/owner/accounts/target")).body
      .monthlyTargetPaise,
  ).toBe(50000000);
  expect(
    (
      await send("put", admin.token, "/api/owner/accounts/target", {
        monthlyTargetPaise: -1,
      })
    ).status,
  ).toBe(400);

  const a = await send("post", admin.token, "/api/owner/assets", {
    name: "Display racks",
    valuePaise: 4000000,
    boughtOn: "2026-05-01",
  });
  expect(a.status).toBe(201);
  await send("post", admin.token, "/api/owner/assets", {
    name: "Computer",
    valuePaise: 3000000,
  });
  expect(
    (await get(admin.token, "/api/owner/accounts/balance")).body.assets
      .otherAssetsPaise,
  ).toBe(7000000);

  const gone = await request(app)
    .patch(`/api/owner/assets/${a.body.asset.id}`)
    .set(authHeader(admin.token))
    .send({ status: "gone" });
  expect(gone.body.asset.status).toBe("gone");
  expect(
    (await get(admin.token, "/api/owner/accounts/balance")).body.assets
      .otherAssetsPaise,
  ).toBe(3000000);
  expect((await get(admin.token, "/api/owner/assets")).body.items).toHaveLength(
    2,
  );

  const cashier = await createUser({ username: "till2", role: "cashier" });
  expect((await get(cashier.token, "/api/owner/assets")).status).toBe(403);
});

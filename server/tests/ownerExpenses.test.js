import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Expense } from "../src/models/Expense.js";
import { shopDateKey } from "../src/services/ownerDashboard.js";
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

const base = "/api/owner/expenses";
const post = (token, body, path = base) =>
  request(app).post(path).set(authHeader(token)).send(body);
const get = (path, token) => request(app).get(path).set(authHeader(token));
const good = (over = {}) => ({
  date: "2026-11-10",
  category: "rent",
  amountPaise: 1200000,
  method: "bank",
  ...over,
});

test("the admin can add an expense, a cashier and a visitor cannot", async () => {
  const admin = await createUser();
  const cashier = await createUser({ username: "till1", role: "cashier" });

  const ok = await post(admin.token, good({ note: "November rent" }));
  expect(ok.status).toBe(201);
  expect(ok.body.expense).toMatchObject({
    date: "2026-11-10",
    category: "rent",
    amountPaise: 1200000,
    method: "bank",
    note: "November rent",
    status: "active",
  });

  expect((await post(cashier.token, good())).status).toBe(403);
  expect((await get(base, cashier.token)).status).toBe(403);
  expect((await request(app).get(base)).status).toBe(401);
  expect(await Expense.countDocuments()).toBe(1);
});

test("a wrong category, amount, date or extra field is refused", async () => {
  const admin = await createUser();
  for (const bad of [
    good({ category: "party" }),
    good({ amountPaise: 0 }),
    good({ amountPaise: 10.5 }),
    good({ date: "2026-02-30" }),
    good({ date: "10-11-2026" }),
    good({ method: "cheque" }),
    { ...good(), status: "cancelled" },
  ]) {
    expect((await post(admin.token, bad)).status).toBe(400);
  }
  expect(await Expense.countDocuments()).toBe(0);
});

test("totals by category cover the chosen days and leave out cancelled expenses", async () => {
  const admin = await createUser();
  await post(admin.token, good({ category: "rent", amountPaise: 1000000 }));
  await post(
    admin.token,
    good({ category: "tea", amountPaise: 5000, date: "2026-11-12" }),
  );
  await post(
    admin.token,
    good({ category: "tea", amountPaise: 3000, date: "2026-11-13" }),
  );
  await post(
    admin.token,
    good({ category: "tea", amountPaise: 9999, date: "2026-10-30" }),
  );
  const dropped = await post(
    admin.token,
    good({ category: "salary", amountPaise: 700000 }),
  );
  await post(
    admin.token,
    { reason: "entered twice" },
    `${base}/${dropped.body.expense.id}/cancel`,
  );

  const month = await get(
    `${base}/summary?from=2026-11-01&to=2026-11-31`,
    admin.token,
  );
  expect(month.status).toBe(200);
  expect(month.body.totalPaise).toBe(1008000);
  expect(month.body.count).toBe(3);
  expect(month.body.byCategory).toEqual([
    { category: "rent", totalPaise: 1000000, count: 1 },
    { category: "tea", totalPaise: 8000, count: 2 },
  ]);

  const day = await get(
    `${base}/summary?from=2026-11-12&to=2026-11-12`,
    admin.token,
  );
  expect(day.body.totalPaise).toBe(5000);
});

test("the list can show active, cancelled or all, newest day first", async () => {
  const admin = await createUser();
  await post(admin.token, good({ date: "2026-11-01" }));
  await post(
    admin.token,
    good({ date: "2026-11-05", category: "tea", amountPaise: 2000 }),
  );
  const gone = await post(
    admin.token,
    good({ date: "2026-11-03", category: "other" }),
  );
  await post(
    admin.token,
    { reason: "wrong shop" },
    `${base}/${gone.body.expense.id}/cancel`,
  );

  const active = await get(base, admin.token);
  expect(active.body.items.map((e) => e.date)).toEqual([
    "2026-11-05",
    "2026-11-01",
  ]);
  expect((await get(`${base}?status=cancelled`, admin.token)).body.total).toBe(
    1,
  );
  expect((await get(`${base}?status=all`, admin.token)).body.total).toBe(3);
  expect((await get(`${base}?category=tea`, admin.token)).body.total).toBe(1);
});

test("editing changes the expense and writes who changed what to the audit log", async () => {
  const admin = await createUser();
  const made = await post(admin.token, good());
  const id = made.body.expense.id;

  const res = await request(app)
    .patch(`${base}/${id}`)
    .set(authHeader(admin.token))
    .send({ amountPaise: 1250000, note: "rent + water" });

  expect(res.status).toBe(200);
  expect(res.body.expense.amountPaise).toBe(1250000);

  const log = await AuditLog.findOne({ action: "expense.updated" }).lean();
  expect(log.entityId).toBe(id);
  expect(log.details.changes.amountPaise).toEqual({
    from: 1200000,
    to: 1250000,
  });

  const empty = await request(app)
    .patch(`${base}/${id}`)
    .set(authHeader(admin.token))
    .send({});
  expect(empty.status).toBe(400);
});

test("cancelling needs a reason, is kept in the audit log, and cannot be edited or repeated", async () => {
  const admin = await createUser();
  const id = (await post(admin.token, good())).body.expense.id;

  expect((await post(admin.token, {}, `${base}/${id}/cancel`)).status).toBe(
    400,
  );
  expect(
    (await post(admin.token, { reason: "ab" }, `${base}/${id}/cancel`)).status,
  ).toBe(400);

  const cancelled = await post(
    admin.token,
    { reason: "entered twice" },
    `${base}/${id}/cancel`,
  );
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.expense).toMatchObject({
    status: "cancelled",
    cancelReason: "entered twice",
  });

  const log = await AuditLog.findOne({ action: "expense.cancelled" }).lean();
  expect(log.details.reason).toBe("entered twice");

  const edit = await request(app)
    .patch(`${base}/${id}`)
    .set(authHeader(admin.token))
    .send({ note: "x" });
  expect(edit.status).toBe(409);
  expect(
    (await post(admin.token, { reason: "again" }, `${base}/${id}/cancel`))
      .status,
  ).toBe(409);

  expect(await Expense.countDocuments()).toBe(1);
});

test("an expense can never be deleted", async () => {
  const admin = await createUser();
  const id = (await post(admin.token, good())).body.expense.id;
  const res = await request(app)
    .delete(`${base}/${id}`)
    .set(authHeader(admin.token));
  expect(res.status).toBe(404);
  expect(await Expense.countDocuments()).toBe(1);
});

test("the dashboard shows today's expenses and the net profit", async () => {
  const admin = await createUser();
  const today = shopDateKey(new Date(), 330);
  await post(
    admin.token,
    good({ date: today, category: "tea", amountPaise: 15000 }),
  );
  await post(admin.token, good({ date: "2020-01-01", amountPaise: 99999 }));

  const res = await get("/api/owner/dashboard", admin.token);
  expect(res.status).toBe(200);
  expect(res.body.today.expensePaise).toBe(15000);
  expect(res.body.today.netProfitPaise).toBe(
    res.body.today.profitPaise - 15000,
  );
  expect(res.body.month.expensePaise).toBeGreaterThanOrEqual(15000);
});

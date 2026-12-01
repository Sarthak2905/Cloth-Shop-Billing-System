import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { AuditLog } from "../src/models/AuditLog.js";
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

const post = (t, p, b) => request(app).post(p).set(authHeader(t)).send(b);
const get = (t, p) => request(app).get(p).set(authHeader(t));
const BASE = "/api/owner/old-udhari";
const entry = {
  customerName: "Ramesh",
  phone: "9876543210",
  amountPaise: 150000,
  date: "2026-03-10",
  note: "old khata",
};

test("only the admin can use old udhari", async () => {
  const cashier = await createUser({ username: "cash", role: "cashier" });
  expect((await get(cashier.token, BASE)).status).toBe(403);
  expect((await request(app).get(BASE)).status).toBe(401);
});

test("the address is saved, shown and searchable; it is optional", async () => {
  const admin = await createUser();
  const made = await post(admin.token, BASE, {
    ...entry,
    address: "Shivaji Nagar, Baramati",
  });
  expect(made.status).toBe(201);
  expect(made.body.oldDue.address).toBe("Shivaji Nagar, Baramati");
  await post(admin.token, BASE, {
    ...entry,
    customerName: "Sita",
    phone: "9000000001",
  });
  expect((await get(admin.token, `${BASE}?q=baramati`)).body.count).toBe(1);
  const all = (await get(admin.token, `${BASE}?status=all`)).body.items;
  expect(all.find((i) => i.customerName === "Sita").address).toBe("");
  expect(
    (await post(admin.token, BASE, { ...entry, address: "x".repeat(201) }))
      .status,
  ).toBe(400);
});

test("add an old udhari, receive part, then the rest", async () => {
  const admin = await createUser();
  const made = await post(admin.token, BASE, entry);
  expect(made.status).toBe(201);
  const id = made.body.oldDue.id;
  expect(made.body.oldDue).toMatchObject({
    duePaise: 150000,
    receivedPaise: 0,
  });

  let list = (await get(admin.token, BASE)).body;
  expect(list).toMatchObject({ count: 1, totalDuePaise: 150000 });

  let r = await post(admin.token, `${BASE}/${id}/receipts`, {
    amountPaise: 50000,
    method: "cash",
    date: "2026-11-02",
  });
  expect(r.status).toBe(201);
  expect(r.body.oldDue).toMatchObject({
    receivedPaise: 50000,
    duePaise: 100000,
  });

  // more than owed is refused
  expect(
    (
      await post(admin.token, `${BASE}/${id}/receipts`, {
        amountPaise: 100001,
        method: "cash",
        date: "2026-11-03",
      })
    ).status,
  ).toBe(400);

  r = await post(admin.token, `${BASE}/${id}/receipts`, {
    amountPaise: 100000,
    method: "upi",
    date: "2026-11-03",
  });
  expect(r.body.oldDue.duePaise).toBe(0);
  expect((await get(admin.token, BASE)).body).toMatchObject({
    count: 0,
    totalDuePaise: 0,
  });
  expect((await get(admin.token, `${BASE}?status=closed`)).body.count).toBe(1);
  expect(
    (
      await post(admin.token, `${BASE}/${id}/receipts`, {
        amountPaise: 1,
        method: "cash",
        date: "2026-11-04",
      })
    ).status,
  ).toBe(409);
  expect(await AuditLog.countDocuments({ action: "oldDue.received" })).toBe(2);
});

test("a wrong receipt can be cancelled and the money is owed again", async () => {
  const admin = await createUser();
  const id = (await post(admin.token, BASE, entry)).body.oldDue.id;
  const r = await post(admin.token, `${BASE}/${id}/receipts`, {
    amountPaise: 50000,
    method: "cash",
    date: "2026-11-02",
  });
  const rid = r.body.oldDue.receipts[0].id;
  expect(
    (
      await post(admin.token, `${BASE}/${id}/receipts/${rid}/cancel`, {
        reason: "typed wrong",
      })
    ).body.oldDue,
  ).toMatchObject({
    receivedPaise: 0,
    duePaise: 150000,
  });
  expect(
    (
      await post(admin.token, `${BASE}/${id}/receipts/${rid}/cancel`, {
        reason: "again",
      })
    ).status,
  ).toBe(409);
});

test("letting the rest go, and cancelling an entry made by mistake", async () => {
  const admin = await createUser();
  const a = (await post(admin.token, BASE, entry)).body.oldDue.id;
  await post(admin.token, `${BASE}/${a}/receipts`, {
    amountPaise: 50000,
    method: "cash",
    date: "2026-11-02",
  });
  // an entry with money received cannot be cancelled
  expect(
    (await post(admin.token, `${BASE}/${a}/cancel`, { reason: "mistake" }))
      .status,
  ).toBe(409);
  const w = await post(admin.token, `${BASE}/${a}/waive`, {
    reason: "customer cannot pay",
  });
  expect(w.body.oldDue).toMatchObject({
    duePaise: 0,
    waivedPaise: 100000,
    receivedPaise: 50000,
  });

  const b = (await post(admin.token, BASE, { ...entry, customerName: "Sita" }))
    .body.oldDue.id;
  expect(
    (await post(admin.token, `${BASE}/${b}/cancel`, { reason: "added twice" }))
      .body.oldDue.status,
  ).toBe("cancelled");
  const list = (await get(admin.token, `${BASE}?status=all`)).body;
  expect(list.items.map((i) => i.customerName)).toEqual(["Ramesh"]); // cancelled ones are hidden
});

test("search by name or number; bad input is refused", async () => {
  const admin = await createUser();
  await post(admin.token, BASE, entry);
  await post(admin.token, BASE, {
    ...entry,
    customerName: "Sita",
    phone: "9000000001",
  });
  expect((await get(admin.token, `${BASE}?q=ram`)).body.count).toBe(1);
  expect((await get(admin.token, `${BASE}?q=9000000001`)).body.count).toBe(1);
  expect(
    (await post(admin.token, BASE, { ...entry, amountPaise: 0 })).status,
  ).toBe(400);
  expect(
    (await post(admin.token, BASE, { ...entry, date: "2026-02-31" })).status,
  ).toBe(400);
  expect(
    (await post(admin.token, BASE, { ...entry, customerName: " " })).status,
  ).toBe(400);
  expect((await post(admin.token, BASE, { ...entry, extra: 1 })).status).toBe(
    400,
  );
});

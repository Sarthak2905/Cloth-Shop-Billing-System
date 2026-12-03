import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { Loan } from "../src/models/Loan.js";
import { LoanSchedule } from "../src/models/LoanSchedule.js";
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
async function admin() {
  return createUser({ role: "admin" });
}

const reducing = {
  category: "reducing_monthly",
  name: "Shop loan",
  lender: "Bank of Baramati",
  principalPaise: 10_000_000, // 1,00,000
  annualRatePercent: 12,
  installments: 12,
  loanTakenDate: "2026-12-01",
  firstDueDate: "2027-01-05",
  receivedMethod: "bank",
};

test("a monthly reducing loan is saved with its full schedule", async () => {
  const { token } = await admin();
  const res = await send("post", token, "/api/owner/loans", reducing);
  expect(res.status).toBe(201);
  expect(res.body.loan).toMatchObject({
    category: "reducing_monthly",
    principalPaise: 10_000_000,
    annualRateBp: 1200,
    outstandingPaise: 10_000_000,
    emiPaise: 888488,
    emiDay: 5,
    receivedMethod: "bank",
  });
  expect(res.body.schedule.totals.installments).toBe(12);
  expect(res.body.schedule.totals.totalPrincipalPaise).toBe(10_000_000);
  expect(res.body.schedule.rows[0]).toMatchObject({
    no: 1,
    dueDate: "2027-01-05",
    interestPaise: 100000,
    status: "pending",
  });
  expect(await LoanSchedule.countDocuments({ loanId: res.body.loan.id })).toBe(
    1,
  );
});

test("a flat-rate loan: interest on the original principal", async () => {
  const { token } = await admin();
  const res = await send("post", token, "/api/owner/loans", {
    ...reducing,
    category: "flat",
    principalPaise: 10_000_000,
    annualRatePercent: 10,
    installments: 36,
  });
  expect(res.status).toBe(201);
  expect(res.body.schedule.totals.totalInterestPaise).toBe(3_000_000);
  expect(res.body.schedule.totals.totalPayablePaise).toBe(13_000_000);
});

test("an interest-free borrowing has no schedule and no EMI", async () => {
  const { token } = await admin();
  const res = await send("post", token, "/api/owner/loans", {
    category: "interest_free",
    name: "From uncle",
    lender: "Uncle",
    principalPaise: 5_000_000,
    loanTakenDate: "2026-12-01",
    expectedClosureDate: "2027-06-01",
    receivedMethod: "cash",
  });
  expect(res.status).toBe(201);
  expect(res.body.loan).toMatchObject({
    category: "interest_free",
    annualRateBp: 0,
    installments: 0,
    expectedClosureDate: "2027-06-01",
  });
  expect(res.body.schedule).toBeNull();
  const bad = await send("post", token, "/api/owner/loans", {
    category: "interest_free",
    name: "x",
    principalPaise: 100,
    loanTakenDate: "2026-12-01",
    annualRatePercent: 5,
  });
  expect(bad.status).toBe(400);
  expect(bad.body.error.message).toMatch(/0% interest/);
  const bad2 = await send("post", token, "/api/owner/loans", {
    category: "interest_free",
    name: "x",
    principalPaise: 100,
    loanTakenDate: "2026-12-01",
    installments: 6,
  });
  expect(bad2.status).toBe(400);
});

test("a daily reducing loan gets only an estimated schedule", async () => {
  const { token } = await admin();
  const res = await send("post", token, "/api/owner/loans", {
    ...reducing,
    category: "reducing_daily",
    dayCount: "ACT/ACT",
  });
  expect(res.status).toBe(201);
  expect(res.body.loan).toMatchObject({
    dayCount: "ACT/ACT",
    scheduleIndicative: true,
  });
  const without = await send("post", token, "/api/owner/loans", {
    category: "reducing_daily",
    name: "Daily",
    principalPaise: 1_000_000,
    annualRatePercent: 12,
    installments: 6,
    loanTakenDate: "2026-12-01",
  });
  expect(without.status).toBe(201);
  expect(without.body.schedule).toBeNull();
});

test("the same request sent twice makes one loan", async () => {
  const { token } = await admin();
  const body = { ...reducing, requestId: "form-12345678" };
  const first = await send("post", token, "/api/owner/loans", body);
  const second = await send("post", token, "/api/owner/loans", body);
  expect(first.status).toBe(201);
  expect(second.status).toBe(200);
  expect(second.body.duplicate).toBe(true);
  expect(second.body.loan.id).toBe(first.body.loan.id);
  expect(await Loan.countDocuments()).toBe(1);
});

test("clear messages for wrong input", async () => {
  const { token } = await admin();
  const noDate = await send("post", token, "/api/owner/loans", {
    ...reducing,
    firstDueDate: undefined,
  });
  expect(noDate.status).toBe(400);
  expect(noDate.body.error.message).toMatch(/first EMI due date/);
  const early = await send("post", token, "/api/owner/loans", {
    ...reducing,
    firstDueDate: "2026-11-01",
  });
  expect(early.status).toBe(400);
  const badRate = await send("post", token, "/api/owner/loans", {
    ...reducing,
    annualRatePercent: 10.255,
  });
  expect(badRate.status).toBe(400);
  const weekly = await send("post", token, "/api/owner/loans", {
    ...reducing,
    frequency: "weekly",
  });
  expect(weekly.status).toBe(400);
  const unknown = await send("post", token, "/api/owner/loans", {
    ...reducing,
    surprise: 1,
  });
  expect(unknown.status).toBe(400);
  const tiny = await send("post", token, "/api/owner/loans", {
    ...reducing,
    emiPaise: 100,
  });
  expect(tiny.status).toBe(400);
  expect(tiny.body.error.message).toMatch(/too small/);
  expect(await Loan.countDocuments()).toBe(0);
});

test("the schedule can be read and filtered; overdue is worked out from today's date", async () => {
  const { token } = await admin();
  const made = await send("post", token, "/api/owner/loans", {
    ...reducing,
    loanTakenDate: "2024-01-10",
    firstDueDate: "2024-02-05",
  });
  const id = made.body.loan.id;
  const all = (await get(token, `/api/owner/loans/${id}/schedule`)).body;
  expect(all.rows).toHaveLength(12);
  expect(all.rows.every((r) => r.status === "overdue")).toBe(true); // long past, nothing paid
  expect(all.versions).toHaveLength(1);
  const march = (
    await get(token, `/api/owner/loans/${id}/schedule?month=2024-03`)
  ).body;
  expect(march.rows.map((r) => r.no)).toEqual([2]);
  const paid = (await get(token, `/api/owner/loans/${id}/schedule?status=paid`))
    .body;
  expect(paid.rows).toEqual([]);
  expect(paid.totals.installments).toBe(12); // totals are for the whole schedule
  const detail = (await get(token, `/api/owner/loans/${id}`)).body;
  expect(detail.loan.id).toBe(id);
  expect(detail.schedule.totals.remainingPaise).toBe(
    all.totals.totalPayablePaise,
  );
  expect((await get(token, "/api/owner/loans/nope")).status).toBe(404);
});

test("older loans are unchanged and their payments still work", async () => {
  const { token } = await admin();
  const old = await send("post", token, "/api/owner/loans", {
    name: "Old loan",
    outstandingPaise: 100000,
    emiPaise: 5000,
  });
  expect(old.status).toBe(201);
  expect(old.body.loan.category).toBe("simple");
  expect(Object.keys(old.body.loan)).not.toContain("annualRateBp");
  const pay = await send(
    "post",
    token,
    `/api/owner/loans/${old.body.loan.id}/payments`,
    { date: "2026-12-01", principalPaise: 5000, method: "bank" },
  );
  expect(pay.status).toBe(201);
  const detail = (await get(token, `/api/owner/loans/${old.body.loan.id}`))
    .body;
  expect(detail.loan.outstandingPaise).toBe(95000);
  expect(detail.schedule).toBeNull();
});



test("only the admin can use it", async () => {
  const cashier = await createUser({ role: "cashier" });
  const res = await send("post", cashier.token, "/api/owner/loans", reducing);
  expect(res.status).toBe(403);
});

test("delete: a loan with no payments is removed; a closed loan with payments is hidden and can be restored", async () => {
  const { token } = await admin();
  const a = (await send("post", token, "/api/owner/loans", reducing)).body.loan;
  const gone = await send("delete", token, `/api/owner/loans/${a.id}`);
  expect(gone.body).toEqual({ deleted: true, archived: false });
  expect(await Loan.countDocuments({ _id: a.id })).toBe(0);
  expect(await LoanSchedule.countDocuments({ loanId: a.id })).toBe(0);

  const b = (
    await send("post", token, "/api/owner/loans", {
      ...reducing,
      name: "Second",
    })
  ).body.loan;
  const pay = await send("post", token, `/api/owner/loans/${b.id}/payments`, {
    kind: "emi",
    amountPaise: 888488,
    method: "bank",
    date: "2026-12-04",
  });
  expect(pay.status).toBe(201);
  const early = await send("delete", token, `/api/owner/loans/${b.id}`);
  expect(early.status).toBe(409);
  expect(early.body.error.code).toBe("CLOSE_FIRST");

  const close = await send("post", token, `/api/owner/loans/${b.id}/payments`, {
    kind: "closure",
    method: "bank",
    date: "2026-12-04",
  });
  expect(close.status).toBe(201);
  const hid = await send("delete", token, `/api/owner/loans/${b.id}`);
  expect(hid.body).toEqual({ deleted: false, archived: true });
  expect((await get(token, "/api/owner/loans")).body.items).toHaveLength(0);
  expect(
    (await get(token, "/api/owner/loans?archived=1")).body.items,
  ).toHaveLength(1);
  expect(
    await send("post", token, `/api/owner/loans/${b.id}/restore`),
  ).toHaveProperty("status", 200);
  expect((await get(token, "/api/owner/loans")).body.items).toHaveLength(1);
});
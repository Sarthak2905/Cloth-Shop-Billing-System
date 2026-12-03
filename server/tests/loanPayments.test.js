import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { Loan, LoanPayment } from "../src/models/Loan.js";
import { LoanSchedule } from "../src/models/LoanSchedule.js";
import { authHeader, clearDatabase, createUser, startTestDatabase, stopTestDatabase, testConfig } from "./helpers/testApp.js";

let app;
beforeAll(async () => {
  await startTestDatabase();
  app = createApp(testConfig());
});
afterAll(stopTestDatabase);
beforeEach(clearDatabase);

const send = (m, token, path, body) => request(app)[m](path).set(authHeader(token)).send(body);
const get = (token, path) => request(app).get(path).set(authHeader(token));
const admin = () => createUser({ role: "admin" });

// a ₹1,00,000 loan, 12%, 12 monthly EMIs (EMI ₹8,884.88), taken long ago so every EMI date is past
const base = {
  category: "reducing_monthly",
  name: "Shop loan",
  principalPaise: 10_000_000,
  annualRatePercent: 12,
  installments: 12,
  loanTakenDate: "2025-12-01",
  firstDueDate: "2026-01-05",
};
const make = async (token, over = {}) => (await send("post", token, "/api/owner/loans", { ...base, ...over })).body.loan.id;
const pay = (token, id, body) => send("post", token, `/api/owner/loans/${id}/payments`, { kind: "emi", method: "bank", date: "2026-02-10", ...body });
const sched = async (token, id) => (await get(token, `/api/owner/loans/${id}/schedule`)).body;

test("a full EMI marks the first instalment paid and lowers the balance", async () => {
  const { token } = await admin();
  const id = await make(token);
  const res = await pay(token, id, { amountPaise: 888488, date: "2026-01-05", reference: "UTR1", requestId: "pay-00000001" });
  expect(res.status).toBe(201);
  expect(res.body.payment).toMatchObject({ principalPaise: 788488, interestPaise: 100000, totalPaise: 888488, receiptNo: "LR-000001", kind: "emi", balanceAfterPaise: 9_211_512 });
  expect(res.body.loan.outstandingPaise).toBe(9_211_512);
  const s = await sched(token, id);
  expect(s.rows[0]).toMatchObject({ status: "paid", remainingPaise: 0 });
  expect(s.rows[1].status).toBe("overdue");
  expect(s.totals.paidInstallments).toBe(1);
});

test("a part payment: interest first, then principal; the EMI stays part paid", async () => {
  const { token } = await admin();
  const id = await make(token);
  const res = await pay(token, id, { amountPaise: 500000, date: "2026-01-05" });
  expect(res.body.payment).toMatchObject({ interestPaise: 100000, principalPaise: 400000 });
  const row = (await sched(token, id)).rows[0];
  expect(row).toMatchObject({ status: "partially_paid", remainingPaise: 388488 });
  const more = await pay(token, id, { amountPaise: 388488, date: "2026-01-06" });
  expect(more.status).toBe(201);
  expect((await sched(token, id)).rows[0].status).toBe("paid");
});

test("principal first and manual allocation", async () => {
  const { token } = await admin();
  const id = await make(token);
  const a = await pay(token, id, { amountPaise: 500000, date: "2026-01-05", allocationMethod: "principal_first" });
  expect(a.body.payment).toMatchObject({ principalPaise: 500000, interestPaise: 0 });
  const b = await pay(token, id, { amountPaise: 300000, date: "2026-01-06", allocationMethod: "manual", manual: { principalPaise: 100000, interestPaise: 100000 } });
  expect(b.status).toBe(400); // 1,000 + 1,000 is not the 3,000 paid
  const c = await pay(token, id, { amountPaise: 100000, date: "2026-01-06", allocationMethod: "manual", manual: { principalPaise: 0, interestPaise: 100000 } });
  expect(c.status).toBe(201);
  expect(c.body.payment).toMatchObject({ principalPaise: 0, interestPaise: 100000 });
});

test("late fee is kept apart from principal and interest", async () => {
  const { token } = await admin();
  const id = await make(token, { lateFeeFlatPaise: 50000, graceDays: 3 });
  const prev = await get(token, `/api/owner/loans/${id}/payment-preview?kind=emi&amountPaise=888488&date=2026-02-10`);
  expect(prev.status).toBe(200);
  expect(prev.body.suggestedLateFeePaise).toBe(100000); // two EMIs are past due + grace
  const res = await pay(token, id, { amountPaise: 938488, lateFeePaise: 50000, date: "2026-02-10" });
  expect(res.body.payment).toMatchObject({ lateFeePaise: 50000, principalPaise: 788488, interestPaise: 100000, totalPaise: 938488 });
  expect(res.body.loan.outstandingPaise).toBe(9_211_512);
});

test("rules: more than the EMIs, future date, closed loan, wrong kind", async () => {
  const { token } = await admin();
  const id = await make(token);
  const tooMuch = await pay(token, id, { amountPaise: 99_999_999 });
  expect(tooMuch.status).toBe(400);
  expect(tooMuch.body.error.message).toMatch(/Extra principal/);
  const future = await pay(token, id, { amountPaise: 1000, date: "2999-01-01" });
  expect(future.status).toBe(400);
  const repay = await pay(token, id, { kind: "repayment", amountPaise: 1000 });
  expect(repay.status).toBe(400);
  expect(await LoanPayment.countDocuments()).toBe(0);
});

test("the same request twice records one payment; the same reference is refused", async () => {
  const { token } = await admin();
  const id = await make(token);
  const body = { amountPaise: 888488, date: "2026-01-05", requestId: "pay-dup-0001", reference: "UTR-77" };
  const first = await pay(token, id, body);
  const second = await pay(token, id, body);
  expect(first.status).toBe(201);
  expect(second.status).toBe(200);
  expect(second.body.duplicate).toBe(true);
  expect(second.body.payment.id).toBe(first.body.payment.id);
  const sameRef = await pay(token, id, { amountPaise: 888488, date: "2026-02-05", reference: "utr-77", requestId: "pay-dup-0002" });
  expect(sameRef.status).toBe(409);
  expect(sameRef.body.error.code).toBe("DUPLICATE_REFERENCE");
  expect(await LoanPayment.countDocuments()).toBe(1);
});

test("extra principal on a reducing loan makes a new schedule version (shorter tenure)", async () => {
  const { token } = await admin();
  const id = await make(token, { loanTakenDate: "2026-12-01", firstDueDate: "2027-01-05" });
  const res = await pay(token, id, { kind: "extra_principal", amountPaise: 2_000_000, date: "2026-12-04" });
  expect(res.status).toBe(201);
  expect(res.body.payment).toMatchObject({ principalPaise: 2_000_000, interestPaise: 0, balanceAfterPaise: 8_000_000 });
  expect(res.body.schedule.version).toBe(2);
  const s = await sched(token, id);
  expect(s.version).toBe(2);
  expect(s.rows.length).toBeLessThan(12); // same EMI, finishes sooner
  expect(s.rows.reduce((t, r) => t + r.principalPaise, 0)).toBe(8_000_000);
  expect(s.versions.map((v) => v.version)).toEqual([1, 2]);
  const old = await get(token, `/api/owner/loans/${id}/schedule?version=1`);
  expect(old.body.rows).toHaveLength(12); // history is untouched
  const lower = await pay(token, id, { kind: "extra_principal", amountPaise: 1_000_000, date: "2026-12-04", rescheduleOption: "reduce_emi" });
  expect(lower.status).toBe(201);
  expect(lower.body.loan.emiPaise).toBeLessThan(888488);
});

test("extra principal is refused while an EMI is already due", async () => {
  const { token } = await admin();
  const id = await make(token);
  const res = await pay(token, id, { kind: "extra_principal", amountPaise: 100000, date: "2026-02-10" });
  expect(res.status).toBe(400);
  expect(res.body.error.message).toMatch(/already due/);
});

test("early closure: quote, pay, remaining EMIs cancelled, loan closed", async () => {
  const { token } = await admin();
  const id = await make(token, { loanTakenDate: "2026-12-01", firstDueDate: "2027-01-05" });
  const quote = await get(token, `/api/owner/loans/${id}/payment-preview?kind=closure&date=2026-12-04&prepaymentChargeBp=200`);
  expect(quote.status).toBe(200);
  expect(quote.body.principalPaise).toBe(10_000_000);
  expect(quote.body.interestPaise).toBeGreaterThan(0); // 3 days of interest
  expect(quote.body.chargesPaise).toBe(200_000);
  expect(quote.body.closesLoan).toBe(true);
  const wrong = await pay(token, id, { kind: "closure", amountPaise: 1, date: "2026-12-04", prepaymentChargeBp: 200 });
  expect(wrong.status).toBe(409);
  expect(wrong.body.error.code).toBe("AMOUNT_CHANGED");
  const done = await pay(token, id, { kind: "closure", date: "2026-12-04", prepaymentChargeBp: 200 });
  expect(done.status).toBe(201);
  expect(done.body.payment.totalPaise).toBe(quote.body.totalPaise);
  expect(done.body.loan).toMatchObject({ status: "closed", outstandingPaise: 0 });
  const s = await sched(token, id);
  expect(s.rows.every((r) => r.status === "cancelled")).toBe(true);
  expect(s.totals.remainingPaise).toBe(0);
  const again = await pay(token, id, { amountPaise: 1000, date: "2026-12-04" });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("LOAN_CLOSED");
});

test("reversal restores the schedule exactly and keeps the payment on file", async () => {
  const { token } = await admin();
  const id = await make(token);
  const before = await sched(token, id);
  const p = await pay(token, id, { amountPaise: 1_200_000, date: "2026-02-10" });
  expect(p.status).toBe(201);
  const bad = await send("post", token, `/api/owner/loans/payments/${p.body.payment.id}/reverse`, { reason: "x" });
  expect(bad.status).toBe(400);
  const rev = await send("post", token, `/api/owner/loans/payments/${p.body.payment.id}/reverse`, { reason: "Wrong amount typed" });
  expect(rev.status).toBe(200);
  expect(rev.body.payment.status).toBe("reversed");
  expect(rev.body.loan.outstandingPaise).toBe(10_000_000);
  const after = await sched(token, id);
  expect(after.rows).toEqual(before.rows);
  expect(await LoanPayment.countDocuments()).toBe(1); // never deleted
  const list = (await get(token, `/api/owner/loans/${id}/payments`)).body.items;
  expect(list[0]).toMatchObject({ status: "reversed", cancelReason: "Wrong amount typed" });
  const twice = await send("post", token, `/api/owner/loans/payments/${p.body.payment.id}/reverse`, { reason: "again" });
  expect(twice.status).toBe(409);
});

test("reversing a closure brings the old schedule and the loan back", async () => {
  const { token } = await admin();
  const id = await make(token, { loanTakenDate: "2026-12-01", firstDueDate: "2027-01-05" });
  const done = await pay(token, id, { kind: "closure", date: "2026-12-04" });
  const rev = await send("post", token, `/api/owner/loans/payments/${done.body.payment.id}/reverse`, { reason: "Lender refused" });
  expect(rev.status).toBe(200);
  expect(rev.body.loan.status).toBe("active");
  const s = await sched(token, id);
  expect(s.version).toBe(1);
  expect(s.rows.every((r) => r.status === "pending")).toBe(true);
  expect(await LoanSchedule.countDocuments({ loanId: id })).toBe(2); // the closed version stays as history
});

test("a daily reducing loan: interest counted from real dates", async () => {
  const { token } = await admin();
  const id = (await send("post", token, "/api/owner/loans", {
    category: "reducing_daily", name: "Daily", principalPaise: 10_000_000, annualRatePercent: 12, installments: 6,
    loanTakenDate: "2026-01-01", receivedMethod: "none",
  })).body.loan.id;
  // 30 days at 12% ACT/365 on 1,00,000 = 986.30
  const prev = await get(token, `/api/owner/loans/${id}/payment-preview?kind=emi&amountPaise=1098630&date=2026-01-31`);
  expect(prev.body).toMatchObject({ interestPaise: 98630, principalPaise: 1_000_000 });
  const a = await pay(token, id, { amountPaise: 1098630, date: "2026-01-31" });
  expect(a.status).toBe(201);
  expect(a.body.loan.outstandingPaise).toBe(9_000_000);
  const early = await pay(token, id, { amountPaise: 1000, date: "2026-01-10" });
  expect(early.status).toBe(400);
  const tooMuchInterest = await pay(token, id, { kind: "interest_only", amountPaise: 5_000_000, date: "2026-02-10" });
  expect(tooMuchInterest.status).toBe(400);
  // close 10 days later: 10 days of interest on the 90,000 still owed
  const q = await get(token, `/api/owner/loans/${id}/payment-preview?kind=closure&date=2026-02-10`);
  expect(q.body.principalPaise).toBe(9_000_000);
  expect(q.body.interestPaise).toBe(Math.round((9_000_000 * 1200 * 10) / (365 * 10000)));
  const rev = await send("post", token, `/api/owner/loans/payments/${a.body.payment.id}/reverse`, { reason: "Mistake entry" });
  expect(rev.status).toBe(200);
  expect(rev.body.loan.outstandingPaise).toBe(10_000_000);
});

test("an interest-free borrowing: repay when you can, never more than owed", async () => {
  const { token } = await admin();
  const id = (await send("post", token, "/api/owner/loans", {
    category: "interest_free", name: "From uncle", principalPaise: 5_000_000, loanTakenDate: "2026-11-01",
  })).body.loan.id;
  const a = await pay(token, id, { kind: "repayment", amountPaise: 2_000_000, date: "2026-11-20" });
  expect(a.status).toBe(201);
  expect(a.body.loan.outstandingPaise).toBe(3_000_000);
  const over = await pay(token, id, { kind: "repayment", amountPaise: 3_000_001, date: "2026-11-25" });
  expect(over.status).toBe(400);
  const fee = await pay(token, id, { kind: "repayment", amountPaise: 1000, lateFeePaise: 100, date: "2026-11-25" });
  expect(fee.status).toBe(400);
  const last = await pay(token, id, { kind: "repayment", amountPaise: 3_000_000, date: "2026-11-30" });
  expect(last.body.loan).toMatchObject({ status: "closed", outstandingPaise: 0 });
});

test("a flat loan: EMI payments and the schedule stay in step", async () => {
  const { token } = await admin();
  const id = await make(token, { category: "flat", annualRatePercent: 10, installments: 36 });
  const first = (await sched(token, id)).rows[0];
  const res = await pay(token, id, { amountPaise: first.emiPaise, date: "2026-01-05" });
  expect(res.status).toBe(201);
  expect(res.body.payment.interestPaise).toBe(first.interestPaise);
  expect((await sched(token, id)).rows[0].status).toBe("paid");
});

test("the loan's last EMI closes it; old loans and the old cancel are unaffected", async () => {
  const { token } = await admin();
  const id = await make(token, { installments: 1, loanTakenDate: "2026-11-01", firstDueDate: "2026-12-01" });
  const row = (await sched(token, id)).rows[0];
  const done = await pay(token, id, { amountPaise: row.emiPaise, date: "2026-12-01" });
  expect(done.body.loan.status).toBe("closed");
  const old = (await send("post", token, "/api/owner/loans", { name: "Old", outstandingPaise: 100000 })).body.loan.id;
  const p = await send("post", token, `/api/owner/loans/${old}/payments`, { date: "2026-12-01", principalPaise: 5000, method: "cash" });
  expect(p.status).toBe(201);
  const c = await send("post", token, `/api/owner/loans/payments/${p.body.payment.id}/cancel`, { reason: "typo" });
  expect(c.status).toBe(200);
  const blocked = await send("post", token, `/api/owner/loans/payments/${done.body.payment.id}/cancel`, { reason: "typo" });
  expect(blocked.status).toBe(409);
  expect(blocked.body.error.code).toBe("USE_REVERSE");
  expect((await Loan.findById(old)).status).toBe("active");
});

test("the receipt, and only the admin can pay", async () => {
  const { token } = await admin();
  const id = await make(token);
  const p = await pay(token, id, { amountPaise: 888488, date: "2026-01-05" });
  const r = await get(token, `/api/owner/loans/payments/${p.body.payment.id}/receipt`);
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ receiptNo: "LR-000001", loan: { name: "Shop loan" } });
  const cashier = await createUser({ role: "cashier", username: "cash1" });
  expect((await pay(cashier.token, id, { amountPaise: 1000 })).status).toBe(403);
});
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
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

const loan = {
  category: "reducing_monthly", name: "Shop loan", principalPaise: 10_000_000, annualRatePercent: 12,
  installments: 12, loanTakenDate: "2026-11-10", firstDueDate: "2026-12-01", lateFeeFlatPaise: 50000,
};
async function setup(over = {}) {
  const { token } = await createUser({ role: "admin" });
  await send("put", token, "/api/owner/accounts/config", { startDate: "2026-11-01", openingCashPaise: 0, openingBankPaise: 0 });
  const made = await send("post", token, "/api/owner/loans", { ...loan, ...over });
  return { token, id: made.body.loan.id };
}
const book = async (token) => (await get(token, "/api/owner/accounts/cashbook?from=2026-11-01&to=2026-12-31")).body.accounts;
const pl = async (token) => (await get(token, "/api/owner/accounts/profit-loss?from=2026-11-01&to=2026-12-31")).body;
const payEmi = (token, id, body) => send("post", token, `/api/owner/loans/${id}/payments`, { kind: "emi", method: "bank", date: "2026-12-01", amountPaise: 888488, ...body });

test("borrowed money enters the bank; repaying principal is not an expense", async () => {
  const { token, id } = await setup({ receivedMethod: "bank" });
  expect((await book(token)).bank.inPaise).toBe(10_000_000);
  expect((await book(token)).bank.bySource["loan received"].inPaise).toBe(10_000_000);
  await payEmi(token, id, {});
  const b = await book(token);
  expect(b.bank.outPaise).toBe(888488); // principal 7,884.88 + interest 1,000
  expect(b.bank.closingPaise).toBe(10_000_000 - 888488);
  const p = await pl(token);
  expect(p.loanInterestPaise).toBe(100000); // only the interest is a cost
  expect(p.netProfitPaise).toBe(-100000);
  const bs = (await get(token, "/api/owner/accounts/balance")).body;
  expect(bs.liabilities.loansPaise).toBe(10_000_000 - 788488);
});

test("late fee and charges are costs and also leave the account", async () => {
  const { token, id } = await setup({ receivedMethod: "cash" });
  await payEmi(token, id, { amountPaise: 938488, lateFeePaise: 50000, method: "cash" });
  const b = await book(token);
  expect(b.cash.outPaise).toBe(938488);
  const p = await pl(token);
  expect(p).toMatchObject({ loanInterestPaise: 100000, loanFeesPaise: 50000, netProfitPaise: -150000 });
});

test("a reversed payment disappears from the cash book and the profit report", async () => {
  const { token, id } = await setup({ receivedMethod: "bank" });
  const paid = await payEmi(token, id, {});
  await send("post", token, `/api/owner/loans/payments/${paid.body.payment.id}/reverse`, { reason: "Entered twice" });
  expect((await book(token)).bank.outPaise).toBe(0);
  expect((await pl(token)).loanInterestPaise).toBe(0);
  const bs = (await get(token, "/api/owner/accounts/balance")).body;
  expect(bs.liabilities.loansPaise).toBe(10_000_000);
});

test("not added to the books: receivedMethod none, or a loan taken before the books start", async () => {
  const none = await setup({ receivedMethod: "none" });
  expect((await book(none.token)).bank.inPaise).toBe(0);
  await clearDatabase();
  const old = await setup({ receivedMethod: "bank", loanTakenDate: "2026-10-01", firstDueDate: "2026-11-05" });
  expect((await book(old.token)).bank.inPaise).toBe(0); // it is already inside the opening balance
});

test("the loan ledger lists every entry with its payment and receipt", async () => {
  const { token, id } = await setup({ receivedMethod: "bank" });
  const paid = await payEmi(token, id, { amountPaise: 938488, lateFeePaise: 50000 });
  const r = await get(token, `/api/owner/loans/ledger?from=2026-11-01&to=2026-12-31&loanId=${id}`);
  expect(r.status).toBe(200);
  expect(r.body.entries.map((e) => e.type)).toEqual(["loan_received", "principal_repaid", "interest_paid", "late_fee"]);
  const principal = r.body.entries.find((e) => e.type === "principal_repaid");
  expect(principal).toMatchObject({ paymentId: paid.body.payment.id, receiptNo: "LR-000001", expense: false, inCashBook: true });
  expect(r.body.entries.find((e) => e.type === "interest_paid").expense).toBe(true);
  expect(r.body.totals).toMatchObject({ receivedPaise: 10_000_000, principalRepaidPaise: 788488, interestPaise: 100000, lateFeesPaise: 50000, expensePaise: 150000, cashOutPaise: 938488 });
  await send("post", token, `/api/owner/loans/payments/${paid.body.payment.id}/reverse`, { reason: "Entered twice" });
  const after = await get(token, `/api/owner/loans/ledger?from=2026-11-01&to=2026-12-31`);
  expect(after.body.totals.cashOutPaise).toBe(0);
  expect(after.body.entries.filter((e) => e.status === "reversed").every((e) => e.counted === false && e.inCashBook === false)).toBe(true);
  expect((await get(token, "/api/owner/loans/ledger?from=2026-12-31&to=2026-11-01")).status).toBe(400);
});

test("older loans still count exactly as before", async () => {
  const { token } = await createUser({ role: "admin" });
  const old = (await send("post", token, "/api/owner/loans", { name: "Old", outstandingPaise: 100000 })).body.loan;
  await send("post", token, `/api/owner/loans/${old.id}/payments`, { date: "2026-11-13", principalPaise: 4000, interestPaise: 300, method: "bank" });
  const p = await pl(token);
  expect(p).toMatchObject({ loanInterestPaise: 300, loanFeesPaise: 0, netProfitPaise: -300 });
});
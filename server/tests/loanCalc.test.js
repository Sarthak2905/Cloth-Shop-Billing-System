import { describe, expect, test } from "vitest";
import { addDays, addMonths, daysBetween } from "../src/loans/dates.js";
import { mulDivRound, rateToBp } from "../src/loans/money.js";
import {
  allocatePayment,
  applyToRows,
  borrowingBalance,
  computeEmi,
  dailyLedger,
  flatSchedule,
  foreclosureQuote,
  interestForPeriod,
  isOverdue,
  reducingSchedule,
  removeFromRows,
  reschedule,
  rowRemainingPaise,
} from "../src/loans/loanCalc.js";

const rs = (n) => Math.round(n * 100); // rupees -> paise, for readable tests
const sum = (a) => a.reduce((s, x) => s + x, 0);

describe("dates", () => {
  test("a 31st stays on the 31st where the month has one", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });
  test("day counts across a leap year", () => {
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2025-02-28", "2025-03-01")).toBe(1);
    expect(daysBetween("2024-01-01", "2025-01-01")).toBe(366);
    expect(addDays("2024-02-28", 2)).toBe("2024-03-01");
  });
  test("a wrong date is refused", () => {
    expect(() => daysBetween("2026-02-30", "2026-03-01")).toThrow();
  });
});

describe("money helpers", () => {
  test("half-up whole-number rounding", () => {
    expect(mulDivRound(1, 1, 2)).toBe(1);
    expect(mulDivRound(1, 1, 3)).toBe(0);
    expect(mulDivRound(100000000000, 1250, 1200000)).toBe(104166667); // 104,166,666.67 rounds up
  });
  test("rates become basis points", () => {
    expect(rateToBp(12)).toBe(1200);
    expect(rateToBp(10.25)).toBe(1025);
    expect(() => rateToBp(10.255)).toThrow();
    expect(() => rateToBp(-1)).toThrow();
  });
});

describe("flat rate", () => {
  test("1,00,000 at 10% for 3 years: interest 30,000, EMI 3,611.11", () => {
    const s = flatSchedule({ principalPaise: rs(100000), annualRateBp: 1000, installments: 36, firstDueDate: "2027-01-05" });
    expect(s.totalInterestPaise).toBe(rs(30000));
    expect(s.totalPayablePaise).toBe(rs(130000));
    expect(s.rows).toHaveLength(36);
    expect(sum(s.rows.map((r) => r.principalPaise))).toBe(rs(100000));
    expect(sum(s.rows.map((r) => r.interestPaise))).toBe(rs(30000));
    expect(s.rows.every((r) => Math.abs(r.emiPaise - 361111) <= 1)).toBe(true);
    expect(s.rows.at(-1).closingPaise).toBe(0);
    expect(s.rows[0].dueDate).toBe("2027-01-05");
    expect(s.rows[35].dueDate).toBe("2029-12-05");
  });
  test("interest does not fall as the loan is repaid (it is on the original principal)", () => {
    const s = flatSchedule({ principalPaise: rs(120000), annualRateBp: 1200, installments: 12, firstDueDate: "2027-01-05" });
    expect(s.rows[0].interestPaise).toBe(rs(1200));
    expect(s.rows[11].interestPaise).toBe(rs(1200));
  });
});

describe("monthly reducing balance", () => {
  test("1,00,000 at 12% for 12 months: EMI 8,884.88", () => {
    expect(computeEmi({ principalPaise: rs(100000), annualRateBp: 1200, installments: 12 })).toBe(888488);
    const s = reducingSchedule({ principalPaise: rs(100000), annualRateBp: 1200, installments: 12, firstDueDate: "2027-01-05" });
    expect(s.rows[0].interestPaise).toBe(rs(1000)); // 1,00,000 x 1%
    expect(s.rows[0].principalPaise).toBe(888488 - 100000);
    expect(s.rows[0].closingPaise).toBe(rs(100000) - 788488);
  });
  test("5,00,000 at 10% for 60 months: EMI 10,623.52", () => {
    expect(computeEmi({ principalPaise: rs(500000), annualRateBp: 1000, installments: 60 })).toBe(1062352);
  });
  test("every row adds up and the last row clears the loan exactly", () => {
    const s = reducingSchedule({ principalPaise: rs(500000), annualRateBp: 1000, installments: 60, firstDueDate: "2027-01-05" });
    expect(s.rows).toHaveLength(60);
    expect(sum(s.rows.map((r) => r.principalPaise))).toBe(rs(500000));
    expect(s.rows.at(-1).closingPaise).toBe(0);
    for (const r of s.rows) {
      expect(r.principalPaise + r.interestPaise).toBe(r.emiPaise);
      expect(r.openingPaise - r.principalPaise).toBe(r.closingPaise);
    }
    // the final EMI only differs from the normal one by rounding, never by a lot
    expect(Math.abs(s.rows.at(-1).emiPaise - s.emiPaise)).toBeLessThan(100);
  });
  test("a loan with no interest splits evenly", () => {
    const s = reducingSchedule({ principalPaise: rs(10000), annualRateBp: 0, installments: 3, firstDueDate: "2027-01-05" });
    expect(sum(s.rows.map((r) => r.principalPaise))).toBe(rs(10000));
    expect(s.totalInterestPaise).toBe(0);
  });
  test("an EMI that cannot even pay the interest is refused", () => {
    expect(() =>
      reducingSchedule({ principalPaise: rs(100000), annualRateBp: 1200, installments: 12, firstDueDate: "2027-01-05", emiPaise: rs(500) }),
    ).toThrow(/too small/);
  });
  test("weekly repayment uses a weekly rate", () => {
    const s = reducingSchedule({ principalPaise: rs(52000), annualRateBp: 5200, installments: 10, firstDueDate: "2027-01-04", frequency: "weekly" });
    expect(s.rows[0].interestPaise).toBe(rs(520)); // 52% / 52 weeks = 1% a week
    expect(s.rows[1].dueDate).toBe("2027-01-11");
  });
});

describe("daily reducing balance", () => {
  test("30 days on 1,00,000 at 12% (365-day year) = 986.30", () => {
    expect(interestForPeriod({ principalPaise: rs(100000), annualRateBp: 1200, from: "2026-06-01", to: "2026-07-01", basis: "ACT/365" })).toBe(98630);
  });
  test("the 360-day convention gives a different, known figure", () => {
    expect(interestForPeriod({ principalPaise: rs(100000), annualRateBp: 1200, from: "2026-06-01", to: "2026-07-01", basis: "ACT/360" })).toBe(100000);
  });
  test("a leap year: 366 days", () => {
    const base = { principalPaise: rs(100000), annualRateBp: 1200, from: "2024-01-01", to: "2025-01-01" };
    expect(interestForPeriod({ ...base, basis: "ACT/ACT" })).toBe(rs(12000)); // exactly a year
    expect(interestForPeriod({ ...base, basis: "ACT/365" })).toBe(1203288); // 366 / 365 of a year
  });
  test("ACT/ACT across a year end mixes 366 and 365", () => {
    // 2024-12-17 .. 2025-01-16 = 15 days in 2024 (366) + 15 days in 2025 (365)
    const v = interestForPeriod({ principalPaise: rs(100000), annualRateBp: 1200, from: "2024-12-17", to: "2025-01-16", basis: "ACT/ACT" });
    const expected = Math.round(((15 / 366 + 15 / 365) * 12000) * 100);
    expect(Math.abs(v - expected)).toBeLessThanOrEqual(1);
  });
  test("a part payment lowers the interest from its own date", () => {
    const ledger = dailyLedger({
      principalPaise: rs(100000),
      annualRateBp: 1200,
      basis: "ACT/365",
      startDate: "2026-06-01",
      asOf: "2026-07-01",
      payments: [{ date: "2026-06-16", principalPaise: rs(40000) }],
    });
    // 15 days on 1,00,000 + 15 days on 60,000
    const expected = interestForPeriod({ principalPaise: rs(100000), annualRateBp: 1200, from: "2026-06-01", to: "2026-06-16" }) +
      interestForPeriod({ principalPaise: rs(60000), annualRateBp: 1200, from: "2026-06-16", to: "2026-07-01" });
    expect(ledger.accruedInterestPaise).toBe(expected);
    expect(ledger.accruedInterestPaise).toBe(49315 + 29589);
    expect(ledger.outstandingPrincipalPaise).toBe(rs(60000));
    expect(ledger.segments).toHaveLength(2);
  });
  test("a payment after the as-of date is ignored", () => {
    const ledger = dailyLedger({
      principalPaise: rs(1000),
      annualRateBp: 1200,
      startDate: "2026-06-01",
      asOf: "2026-06-10",
      payments: [{ date: "2026-06-20", principalPaise: rs(500) }],
    });
    expect(ledger.outstandingPrincipalPaise).toBe(rs(1000));
  });
  test("foreclosure: principal + unpaid interest + prepayment charge", () => {
    const q = foreclosureQuote({
      principalPaise: rs(100000),
      annualRateBp: 1200,
      startDate: "2026-06-01",
      valueDate: "2026-07-01",
      payments: [],
      interestPaidPaise: 0,
      prepaymentChargeBp: 200, // 2%
    });
    expect(q.interestDuePaise).toBe(98630);
    expect(q.prepaymentChargePaise).toBe(rs(2000));
    expect(q.totalPaise).toBe(rs(100000) + 98630 + rs(2000));
  });
});

describe("interest-free borrowing", () => {
  test("many part repayments", () => {
    const b = borrowingBalance({ borrowedPaise: rs(50000), repayments: [{ principalPaise: rs(10000) }, { principalPaise: rs(5000) }] });
    expect(b.outstandingPaise).toBe(rs(35000));
    expect(b.repaidPaise).toBe(rs(15000));
  });
  test("an overpayment is shown, not hidden", () => {
    const b = borrowingBalance({ borrowedPaise: rs(1000), repayments: [{ principalPaise: rs(1500) }] });
    expect(b.outstandingPaise).toBe(0);
    expect(b.overpaidPaise).toBe(rs(500));
  });
});

describe("payments on a schedule", () => {
  const make = () => reducingSchedule({ principalPaise: rs(100000), annualRateBp: 1200, installments: 12, firstDueDate: "2027-01-05" }).rows;
  const today = "2027-01-01";

  test("partial EMI: 10,000 against an EMI of 16,607 leaves 6,607 and is Partially Paid", () => {
    const rows = reducingSchedule({ principalPaise: rs(180000), annualRateBp: 1200, installments: 12, firstDueDate: "2027-01-05", emiPaise: rs(16607) }).rows;
    const split = allocatePayment({ amountPaise: rs(10000), method: "schedule", rows });
    const out = applyToRows(rows, split, today);
    expect(rowRemainingPaise(out.rows[0])).toBe(rs(6607));
    expect(out.rows[0].status).toBe("partially_paid");
    expect(out.rows[1].status).toBe("pending");
  });
  test("schedule order pays the interest of an EMI first, then its principal", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: 150000, method: "schedule", rows });
    expect(split.interestPaise).toBe(rows[0].interestPaise);
    expect(split.principalPaise).toBe(150000 - rows[0].interestPaise);
  });
  test("full EMI marks the row paid", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rows[0].emiPaise, method: "schedule", rows });
    const out = applyToRows(rows, split, today);
    expect(out.rows[0].status).toBe("paid");
    expect(rowRemainingPaise(out.rows[0])).toBe(0);
  });
  test("paying two EMIs at once clears two rows", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rows[0].emiPaise + rows[1].emiPaise, method: "schedule", rows });
    const out = applyToRows(rows, split, today);
    expect(out.rows.slice(0, 2).every((r) => r.status === "paid")).toBe(true);
    expect(out.rows[2].status).toBe("pending");
  });
  test("extra principal beyond the EMI is reported separately", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rows[0].emiPaise, method: "principal_first", rows });
    // principal first: all of it goes to principal
    expect(split.principalPaise).toBe(rows[0].emiPaise);
    expect(split.interestPaise).toBe(0);
  });
  test("interest first", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rs(500), method: "interest_first", rows });
    expect(split).toEqual({ lateFeePaise: 0, principalPaise: 0, interestPaise: rs(500) });
  });
  test("manual allocation must add up", () => {
    const rows = make();
    expect(() => allocatePayment({ amountPaise: rs(1000), method: "manual", rows, manual: { principalPaise: rs(500), interestPaise: rs(400) } })).toThrow(/add up/);
    const ok = allocatePayment({ amountPaise: rs(1000), method: "manual", rows, manual: { principalPaise: rs(600), interestPaise: rs(400) } });
    expect(ok.principalPaise).toBe(rs(600));
  });
  test("the late fee is taken out first and is not principal or interest", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rs(1000), lateFeePaise: rs(100), method: "interest_first", rows });
    expect(split.lateFeePaise).toBe(rs(100));
    expect(split.principalPaise + split.interestPaise).toBe(rs(900));
    expect(() => allocatePayment({ amountPaise: rs(100), lateFeePaise: rs(200), rows })).toThrow();
  });
  test("overdue: nothing paid and the date has passed", () => {
    const rows = make();
    expect(isOverdue(rows[0], "2027-01-06")).toBe(true);
    expect(isOverdue(rows[0], "2027-01-05")).toBe(false);
    const out = applyToRows(rows, allocatePayment({ amountPaise: rows[0].emiPaise, rows }), "2027-01-06");
    expect(isOverdue(out.rows[0], "2027-01-06")).toBe(false);
  });
  test("a reversal gives back exactly what the payment did", () => {
    const rows = make();
    const split = allocatePayment({ amountPaise: rows[0].emiPaise + rs(2000), method: "schedule", rows });
    const paid = applyToRows(rows, split, today);
    const back = removeFromRows(paid.rows, split, today);
    expect(back.rows).toEqual(rows);
    expect(back.notFoundPrincipalPaise).toBe(0);
  });
  test("the original rows are never changed", () => {
    const rows = make();
    const copy = JSON.parse(JSON.stringify(rows));
    applyToRows(rows, allocatePayment({ amountPaise: rs(5000), rows }), today);
    expect(rows).toEqual(copy);
  });
});

describe("prepayment", () => {
  const base = { outstandingPrincipalPaise: rs(60000), annualRateBp: 1200, remainingInstallments: 6, firstDueDate: "2027-06-05", frequency: "monthly" };
  test("reduce EMI keeps the number of installments", () => {
    const s = reschedule({ ...base, option: "reduce_emi" });
    expect(s.rows).toHaveLength(6);
    expect(s.rows.at(-1).closingPaise).toBe(0);
  });
  test("reduce tenure keeps the EMI and finishes sooner", () => {
    const keep = rs(16607);
    const s = reschedule({ ...base, option: "reduce_tenure", currentEmiPaise: keep });
    expect(s.rows.length).toBeLessThan(6);
    expect(s.rows.at(-1).closingPaise).toBe(0);
    expect(s.rows[0].emiPaise).toBe(keep);
  });
});
import { oldDueTotals } from "./oldDues.js";
import { Product } from "../models/Product.js";
import { Sale } from "../models/Sale.js";
import { Variant } from "../models/Variant.js";
import { Expense } from "../models/Expense.js";

const MINUTE = 60000;

// The shop's clock. India is UTC+5:30 = 330 minutes. Render runs in UTC, so
// "today" must be worked out from this offset, not from the server's clock.
export function shopOffsetMinutes() {
  const n = Number(process.env.SHOP_UTC_OFFSET_MINUTES);
  return Number.isFinite(n) ? n : 330;
}

export function tzString(offsetMin) {
  const sign = offsetMin < 0 ? "-" : "+";
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

// The shop's calendar day as "YYYY-MM-DD".
export function shopDateKey(now = new Date(), offsetMin = 330) {
  return new Date(now.getTime() + offsetMin * MINUTE)
    .toISOString()
    .slice(0, 10);
}

// Expenses for today, this month and last month in ONE query (a row per day, added up here).
async function expenseTotals(todayKey, monthKey, lastMonthKey) {
  const rows = await Expense.aggregate([
    {
      $match: {
        status: "active",
        date: { $gte: `${lastMonthKey}-01`, $lte: `${monthKey}-31` },
      },
    },
    { $group: { _id: "$date", totalPaise: { $sum: "$amountPaise" } } },
  ]);
  const sumWhere = (test) =>
    rows.filter((r) => test(r._id)).reduce((s, r) => s + r.totalPaise, 0);
  return {
    today: sumWhere((d) => d === todayKey),
    month: sumWhere((d) => d.startsWith(monthKey)),
    lastMonth: sumWhere((d) => d.startsWith(lastMonthKey)),
  };
}

// Start of today / yesterday / this month ... as real moments in time.
export function shopRanges(now = new Date(), offsetMin = 330) {
  const local = new Date(now.getTime() + offsetMin * MINUTE);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  const at = (yy, mm, dd) =>
    new Date(Date.UTC(yy, mm, dd) - offsetMin * MINUTE);
  return {
    todayStart: at(y, m, d),
    tomorrowStart: at(y, m, d + 1),
    yesterdayStart: at(y, m, d - 1),
    weekStart: at(y, m, d - 6),
    monthStart: at(y, m, 1),
    nextMonthStart: at(y, m + 1, 1),
    lastMonthStart: at(y, m - 1, 1),
  };
}

// Cost of everything on a bill = cost per unit x quantity (the cost was saved on the
// bill when it was sold, so later price changes never change old profit).
const billCost = {
  $sum: {
    $map: {
      input: "$items",
      as: "i",
      in: { $multiply: ["$$i.costPaise", "$$i.quantity"] },
    },
  },
};

async function summarize(from, to) {
  const [row] = await Sale.aggregate([
    { $match: { status: "completed", soldAt: { $gte: from, $lt: to } } },
    {
      $project: {
        totalPaise: 1,
        taxPaise: 1,
        netPaise: { $sum: "$items.taxableValuePaise" },
        costPaise: billCost,
        noCostLines: {
          $size: {
            $filter: {
              input: "$items",
              as: "i",
              cond: { $eq: ["$$i.costPaise", 0] },
            },
          },
        },
      },
    },
    {
      $group: {
        _id: null,
        bills: { $sum: 1 },
        totalPaise: { $sum: "$totalPaise" },
        taxPaise: { $sum: "$taxPaise" },
        netPaise: { $sum: "$netPaise" },
        costPaise: { $sum: "$costPaise" },
        noCostLines: { $sum: "$noCostLines" },
      },
    },
  ]);
  const r = row ?? {};
  const netPaise = r.netPaise ?? 0;
  const costPaise = r.costPaise ?? 0;
  return {
    bills: r.bills ?? 0,
    totalPaise: r.totalPaise ?? 0, // what customers paid, GST included
    taxPaise: r.taxPaise ?? 0,
    netPaise, // sales without GST
    costPaise,
    profitPaise: netPaise - costPaise, // profit before expenses, GST left out
    noCostLines: r.noCostLines ?? 0,
  };
}

async function lastSevenDays(from, to, offsetMin) {
  const rows = await Sale.aggregate([
    { $match: { status: "completed", soldAt: { $gte: from, $lt: to } } },
    {
      $group: {
        _id: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: "$soldAt",
            timezone: tzString(offsetMin),
          },
        },
        totalPaise: { $sum: "$totalPaise" },
        bills: { $sum: 1 },
      },
    },
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r]));
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const dayStart = new Date(from.getTime() + i * 24 * 60 * MINUTE);
    const key = new Date(dayStart.getTime() + offsetMin * MINUTE)
      .toISOString()
      .slice(0, 10);
    days.push({
      date: key,
      totalPaise: byDay.get(key)?.totalPaise ?? 0,
      bills: byDay.get(key)?.bills ?? 0,
    });
  }
  return days;
}

async function customerDues() {
  const [[row], old] = await Promise.all([
    Sale.aggregate([
      {
        $match: {
          status: "completed",
          $or: [{ paymentStatus: "pending" }, { keepDue: true }],
        },
      },
      {
        $project: {
          due: { $subtract: ["$totalPaise", { $ifNull: ["$receivedPaise", 0] }] },
        },
      },
      { $match: { due: { $gt: 0 } } },
      { $group: { _id: null, count: { $sum: 1 }, totalPaise: { $sum: "$due" } } },
    ]),
    // old udhari (from before the software) is money owed by customers too
    oldDueTotals(),
  ]);
  return {
    count: (row?.count ?? 0) + old.count,
    totalPaise: (row?.totalPaise ?? 0) + old.totalPaise,
  };
}

async function stockSummary() {
  // Added up per product first, so the product (category) is looked up once per product
  // and not once per size. This keeps the dashboard fast when there are thousands of sizes.
  const qty = { $max: ["$currentStock", 0] };
   const byCategoryQuery = Variant.aggregate([
    { $match: { status: "active" } },
    {
      $group: {
        _id: "$productId",
        variants: { $sum: 1 },
        pieces: { $sum: qty },
        costValuePaise: { $sum: { $multiply: [qty, "$costPaise"] } },
        sellValuePaise: { $sum: { $multiply: [qty, "$sellingPricePaise"] } },
        lowStock: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gt: ["$reorderThreshold", 0] },
                  { $lte: ["$currentStock", "$reorderThreshold"] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
    {
      $lookup: {
        from: Product.collection.name,
        localField: "_id",
        foreignField: "_id",
        pipeline: [{ $project: { category: 1 } }],
        as: "p",
      },
    },
    {
      $set: {
        category: { $ifNull: [{ $arrayElemAt: ["$p.category", 0] }, "Other"] },
      },
    },
    {
      $group: {
        _id: "$category",
        variants: { $sum: "$variants" },
        pieces: { $sum: "$pieces" },
        costValuePaise: { $sum: "$costValuePaise" },
        sellValuePaise: { $sum: "$sellValuePaise" },
        lowStock: { $sum: "$lowStock" },
      },
    },
    { $sort: { costValuePaise: -1 } },
  ]);

  // Only the first 20 items need their product name, so only those are looked up.
    const noCostQuery = Variant.aggregate([
    { $match: { status: "active", costPaise: 0, currentStock: { $gt: 0 } } },
    { $sort: { currentStock: -1 } },
    {
      $facet: {
        count: [{ $count: "n" }],
        items: [
          { $limit: 20 },
          {
            $lookup: {
              from: Product.collection.name,
              localField: "productId",
              foreignField: "_id",
              pipeline: [{ $project: { name: 1 } }],
              as: "p",
            },
          },
          {
            $project: {
              _id: 0,
              name: { $ifNull: [{ $arrayElemAt: ["$p.name", 0] }, ""] },
              size: 1,
              barcode: 1,
              stock: "$currentStock",
            },
          },
        ],
      },
    },
  ]);

    const [byCategory, noCost] = await Promise.all([byCategoryQuery, noCostQuery]);
  const sum = (key) => byCategory.reduce((total, c) => total + c[key], 0);
  return {
    totalCostValuePaise: sum("costValuePaise"),
    totalSellValuePaise: sum("sellValuePaise"),
    totalPieces: sum("pieces"),
    lowStockCount: sum("lowStock"),
    byCategory: byCategory.map((c) => ({
      category: c._id,
      variants: c.variants,
      pieces: c.pieces,
      costValuePaise: c.costValuePaise,
      sellValuePaise: c.sellValuePaise,
      lowStock: c.lowStock,
    })),
    noCost: {
      count: noCost[0]?.count[0]?.n ?? 0,
      items: noCost[0]?.items ?? [],
    },
  };
}

export async function buildDashboard(now = new Date()) {
  const offset = shopOffsetMinutes();
  const r = shopRanges(now, offset);
  const todayKey = shopDateKey(now, offset);
  const monthKey = todayKey.slice(0, 7);
  const lastMonthKey = shopDateKey(r.lastMonthStart, offset).slice(0, 7);

   const [
    today,
    yesterday,
    month,
    lastMonth,
    last7Days,
    dues,
    stock,
    expenses,
  ] = await Promise.all([
    summarize(r.todayStart, r.tomorrowStart),
    summarize(r.yesterdayStart, r.todayStart),
    summarize(r.monthStart, r.nextMonthStart),
    summarize(r.lastMonthStart, r.monthStart),
    lastSevenDays(r.weekStart, r.tomorrowStart, offset),
    customerDues(),
    stockSummary(),
    expenseTotals(todayKey, monthKey, lastMonthKey),
  ]);

  // Net profit = profit before expenses minus the shop's expenses.
  const withExpense = (summary, expensePaise) => ({
    ...summary,
    expensePaise,
    netProfitPaise: summary.profitPaise - expensePaise,
  });

  return {
    generatedAt: now.toISOString(),
       today: withExpense(today, expenses.today),
    yesterday,
    month: withExpense(month, expenses.month),
    lastMonth: withExpense(lastMonth, expenses.lastMonth),
    last7Days,
    customerDues: dues,
    stock,
  };
}

// The owner often opens the dashboard again within seconds. A recent answer is reused for
// a short time, and two requests at the same moment share one calculation. "Refresh" asks
// for fresh numbers (fresh: true). Switched off when testing (DASHBOARD_CACHE_MS=0).
const cacheMs = () => {
  const n = Number(process.env.DASHBOARD_CACHE_MS);
  if (Number.isFinite(n)) return n;
  return process.env.NODE_ENV === "test" ? 0 : 20000;
};
let cached = null; // { at, data }
let inflight = null;

export async function buildDashboardCached({ fresh = false } = {}) {
  const ttl = cacheMs();
  if (!fresh && ttl > 0 && cached && Date.now() - cached.at < ttl) {
    return { data: cached.data, source: "cache", ms: 0 };
  }
  if (!inflight) {
    const started = performance.now();
    inflight = buildDashboard()
      .then((data) => {
        cached = { at: Date.now(), data };
        return { data, source: "database", ms: Math.round(performance.now() - started) };
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function clearDashboardCache() {
  cached = null;
  inflight = null;
}
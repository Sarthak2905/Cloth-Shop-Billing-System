import { Purchase } from "../models/Purchase.js";
import { Supplier } from "../models/Supplier.js";
import { SupplierPayment } from "../models/SupplierPayment.js";

// What the shop owes each supplier:
//   opening balance + (purchase total - paid at purchase) - later payments.
// Cancelled purchases and payments are left out.
export async function supplierBalances(ids = null) {
  const match = {
    status: "active",
    ...(ids ? { supplierId: { $in: ids } } : {}),
  };
  const [bought, paid] = await Promise.all([
    Purchase.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$supplierId",
          due: { $sum: { $subtract: ["$totalPaise", "$paidPaise"] } },
        },
      },
    ]),
    SupplierPayment.aggregate([
      { $match: match },
      { $group: { _id: "$supplierId", paid: { $sum: "$amountPaise" } } },
    ]),
  ]);
  const map = new Map();
  for (const r of bought) map.set(r._id, (map.get(r._id) ?? 0) + r.due);
  for (const r of paid) map.set(r._id, (map.get(r._id) ?? 0) - r.paid);
  const suppliers = await Supplier.find(
    ids ? { _id: { $in: ids } } : {},
    "openingBalancePaise",
  );
  const out = new Map();
  for (const s of suppliers)
    out.set(s._id, (s.openingBalancePaise ?? 0) + (map.get(s._id) ?? 0));
  return out;
}

export async function totalPayable() {
  const balances = await supplierBalances();
  let sum = 0;
  for (const v of balances.values()) if (v > 0) sum += v;
  return sum;
}

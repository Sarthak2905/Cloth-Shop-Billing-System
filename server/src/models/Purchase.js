import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

export const PAY_METHODS = ["cash", "upi", "bank"];
const int = {
  validator: Number.isInteger,
  message: "{PATH} must be a whole number",
};

// Stock bought from a supplier. Saving one adds the stock (through the stock service).
// It is never deleted: a mistake is cancelled with a reason, which takes the stock back out.
const lineSchema = new mongoose.Schema(
  {
    variantId: { type: String, required: true },
    barcode: { type: String, default: "" },
    productName: { type: String, default: "" },
    size: { type: String, default: "" },
    unit: { type: String, enum: ["piece", "meter"], default: "piece" },
    quantity: { type: Number, required: true, min: 1, validate: int },
    costPaise: { type: Number, required: true, min: 0, validate: int },
    lineTotalPaise: { type: Number, required: true, min: 0, validate: int },
  },
  { _id: false },
);

const purchaseSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    supplierId: { type: String, required: true, index: true },
    supplierName: { type: String, default: "" },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    billNo: { type: String, default: "", trim: true, maxlength: 50 },
    lines: { type: [lineSchema], validate: (v) => v.length > 0 },
    totalPaise: { type: Number, required: true, min: 0, validate: int },
    paidPaise: { type: Number, default: 0, min: 0, validate: int },
    method: { type: String, enum: PAY_METHODS, default: "cash" },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);
purchaseSchema.index({ date: -1, createdAt: -1 });

export const Purchase =
  mongoose.models.Purchase ?? mongoose.model("Purchase", purchaseSchema);

export function publicPurchase(p) {
  return {
    id: p._id,
    supplierId: p.supplierId,
    supplierName: p.supplierName,
    date: p.date,
    billNo: p.billNo ?? "",
    lines: p.lines.map((l) => ({
      variantId: l.variantId,
      barcode: l.barcode,
      productName: l.productName,
      size: l.size,
      unit: l.unit,
      quantity: l.quantity,
      costPaise: l.costPaise,
      lineTotalPaise: l.lineTotalPaise,
    })),
    totalPaise: p.totalPaise,
    paidPaise: p.paidPaise,
    duePaise: p.totalPaise - p.paidPaise,
    method: p.method,
    note: p.note ?? "",
    status: p.status,
    cancelledAt: p.cancelledAt ?? null,
    cancelReason: p.cancelReason ?? "",
    createdByName: p.createdByName ?? "",
    createdAt: p.createdAt,
  };
}

import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

// A supplier (wholesaler / company the shop buys from). Never deleted: a supplier you no
// longer use is made "inactive", so old purchases keep their name.
// openingBalancePaise = what the shop already owed this supplier when it started using the app.
const supplierSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, default: "", trim: true, maxlength: 20 },
    address: { type: String, default: "", trim: true, maxlength: 200 },
    gstin: {
      type: String,
      default: "",
      trim: true,
      uppercase: true,
      maxlength: 20,
    },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    openingBalancePaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
      index: true,
    },
  },
  { timestamps: true },
);

export const Supplier =
  mongoose.models.Supplier ?? mongoose.model("Supplier", supplierSchema);

export function publicSupplier(s, balancePaise = null) {
  return {
    id: s._id,
    name: s.name,
    phone: s.phone ?? "",
    address: s.address ?? "",
    gstin: s.gstin ?? "",
    note: s.note ?? "",
    openingBalancePaise: s.openingBalancePaise ?? 0,
    status: s.status,
    balancePaise,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

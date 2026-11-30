import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

// Things the shop owns that are not stock: furniture, a computer, a signboard.
// Never deleted: when sold or thrown away it is marked "gone".
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    valuePaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    boughtOn: { type: String, default: "", match: /^(\d{4}-\d{2}-\d{2})?$/ },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    status: {
      type: String,
      enum: ["active", "gone"],
      default: "active",
      index: true,
    },
  },
  { timestamps: true },
);
export const Asset = mongoose.models.Asset ?? mongoose.model("Asset", schema);
export const publicAsset = (a) => ({
  id: a._id,
  name: a.name,
  valuePaise: a.valuePaise,
  boughtOn: a.boughtOn ?? "",
  note: a.note ?? "",
  status: a.status,
});

import mongoose from "mongoose";

// The starting point of the cash and bank books. One document, id "accounts".
// Money moves before `startDate` are ignored by the books.
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: "accounts" },
    startDate: { type: String, default: "", match: /^(\d{4}-\d{2}-\d{2})?$/ },
    openingCashPaise: { type: Number, default: 0, validate: Number.isInteger },
    openingBankPaise: { type: Number, default: 0, validate: Number.isInteger },
    monthlyTargetPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
  },
  { timestamps: true },
);
export const AccountConfig =
  mongoose.models.AccountConfig ?? mongoose.model("AccountConfig", schema);

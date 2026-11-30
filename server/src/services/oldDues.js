import { OldDue, dueOf } from "../models/OldDue.js";

// Total of all old udhari still to be received.
export async function oldDueTotals() {
  const docs = await OldDue.find({ status: "active" });
  let count = 0;
  let totalPaise = 0;
  for (const d of docs) {
    const due = dueOf(d);
    if (due > 0) {
      count += 1;
      totalPaise += due;
    }
  }
  return { count, totalPaise };
}

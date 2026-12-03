import { Router } from "express";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { buildDashboardCached } from "../services/ownerDashboard.js";
import { ownerBackupRouter } from "./ownerBackup.js";
import { ownerExpensesRouter } from "./ownerExpenses.js";
import { ownerAccountsRouter } from "./ownerAccounts.js";
import { ownerLoansRouter } from "./ownerLoans.js";
import { ownerPurchasesRouter } from "./ownerPurchases.js";
import { ownerSuppliersRouter } from "./ownerSuppliers.js";
import { ownerOldDuesRouter } from "./ownerOldDues.js";

// Everything in the owner area is for the admin only. A cashier gets a 403.
export function ownerRouter(config) {
  const router = Router();
  router.use(requireAuth(config));
  router.use(requireRole("admin"));

  router.get(
    "/dashboard",
    asyncHandler(async (req, res) => {
            const { data, source, ms } = await buildDashboardCached({
              fresh: req.query.fresh === "1",
            });
            // Shown in the browser (Network tab > Timing), to tell the database time from the network time.
            res.setHeader("Server-Timing", `db;dur=${ms};desc="${source}"`);
            res.json(data);
    }),
  );

  router.use("/expenses", ownerExpensesRouter());
  router.use("/suppliers", ownerSuppliersRouter());
  router.use("/purchases", ownerPurchasesRouter());
  router.use("/old-udhari", ownerOldDuesRouter());
  router.use("/backup", ownerBackupRouter());
    router.use("/loans", ownerLoansRouter());
  router.use("/", ownerAccountsRouter());

  return router;
}

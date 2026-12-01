import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { Expense } from "../src/models/Expense.js";
import { clearDashboardCache } from "../src/services/ownerDashboard.js";
import { shopDateKey } from "../src/services/ownerDashboard.js";
import { authHeader, clearDatabase, createUser, startTestDatabase, stopTestDatabase, testConfig } from "./helpers/testApp.js";

let app;
beforeAll(async () => {
  await startTestDatabase();
  app = createApp(testConfig());
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearDatabase();
  clearDashboardCache();
  process.env.DASHBOARD_CACHE_MS = "60000";
});
afterAll(() => {
  delete process.env.DASHBOARD_CACHE_MS;
});

test("a repeat visit is answered from memory, Refresh (fresh=1) reads the database again", async () => {
  const admin = await createUser();
  const get = (path) => request(app).get(path).set(authHeader(admin.token));

  const first = await get("/api/owner/dashboard");
  expect(first.status).toBe(200);
  expect(first.headers["server-timing"]).toContain("database");
  expect(first.body.today.expensePaise).toBe(0);

  await Expense.create({ date: shopDateKey(), category: "tea", amountPaise: 500, method: "cash" });

  const second = await get("/api/owner/dashboard");
  expect(second.headers["server-timing"]).toContain("cache");
  expect(second.body.today.expensePaise).toBe(0); // the saved answer

  const fresh = await get("/api/owner/dashboard?fresh=1");
  expect(fresh.headers["server-timing"]).toContain("database");
  expect(fresh.body.today.expensePaise).toBe(500);
  expect(fresh.body.month.expensePaise).toBe(500);
});
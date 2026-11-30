import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { makeProduct, makeVariant } from "./helpers/catalog.js";
import {
  authHeader,
  clearDatabase,
  createUser,
  startTestDatabase,
  stopTestDatabase,
  testConfig,
} from "./helpers/testApp.js";

let app;
beforeAll(async () => {
  await startTestDatabase();
  app = createApp(testConfig());
});
afterAll(stopTestDatabase);
beforeEach(clearDatabase);

test("the admin downloads one file with everything except accounts, and it is logged", async () => {
  const admin = await createUser();
  const cashier = await createUser({ username: "till1", role: "cashier" });
  const product = await makeProduct({ name: "कुर्ता" });
  const variant = await makeVariant(product._id);

  expect(
    (
      await request(app)
        .get("/api/owner/backup/download")
        .set(authHeader(cashier.token))
    ).status,
  ).toBe(403);
  expect((await request(app).get("/api/owner/backup/status")).status).toBe(401);

  const before = await request(app)
    .get("/api/owner/backup/status")
    .set(authHeader(admin.token));
  expect(before.body.lastBackupAt).toBeNull();

  const res = await request(app)
    .get("/api/owner/backup/download")
    .set(authHeader(admin.token))
    .buffer(true)
    .parse((r, cb) => {
      let data = "";
      r.setEncoding("utf8");
      r.on("data", (c) => (data += c));
      r.on("end", () => cb(null, data));
    });
  expect(res.status).toBe(200);
  expect(res.headers["content-disposition"]).toContain("pos-backup-");
  const file = JSON.parse(res.body);
  expect(file.counts.products).toBe(1);
  expect(file.collections.products[0].name).toBe("कुर्ता");
  expect(file.collections.variants[0].barcode).toBe(variant.barcode);
  expect(file.collections.users).toBeUndefined();
  expect(JSON.stringify(file)).not.toContain("passwordHash");

  await new Promise((r) => setTimeout(r, 100));
  const after = await request(app)
    .get("/api/owner/backup/status")
    .set(authHeader(admin.token));
  expect(after.body.lastBackupAt).not.toBeNull();
});

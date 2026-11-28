"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const express = require("express");
const createUsageRouter = require("../routes/usageEvents");

test("collects bounded batches and serves only a protected aggregate report", async () => {
  process.env.USAGE_EVENTS_ENABLED = "true";
  process.env.USAGE_DASHBOARD_TOKEN = "local-test-token";
  process.env.environment = "pro";
  const app = express();
  app.set("views", path.join(__dirname, "../views"));
  app.set("view engine", "jade");
  const totals = {};
  const writes = [];
  app.use("/uso", createUsageRouter({
    async increment(date, platform, counts) {
      writes.push({ date, platform, counts: { ...counts } });
      const byPlatform = totals[platform] || (totals[platform] = {});
      for (const [event, count] of Object.entries(counts)) {
        byPlatform[event] = (byPlatform[event] || 0) + count;
      }
    },
    async read(from, to) {
      assert.match(from, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(from < to);
      return [totals];
    },
  }));

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const root = `http://127.0.0.1:${server.address().port}/uso`;
  const send = (payload) => fetch(`${root}/eventos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const login = { Authorization: `Basic ${Buffer.from("loteriapp:local-test-token").toString("base64")}` };

  try {
    assert.equal((await fetch(root)).status, 401);
    assert.equal((await fetch(root, { headers: { Authorization: "Basic bG90ZXJpYXBwOmJhZA==" } })).status, 401);
    assert.equal((await send({ platform: "android", events: ["attributes_opened", "attributes_opened"] })).status, 204);
    assert.equal((await send({ platform: "ios", events: ["attribute_gift_saved"] })).status, 204);
    assert.equal((await send({ platform: "android", events: ["ticket_saved"], number: "00661" })).status, 400);
    assert.equal((await send({ platform: "ios", events: ["unknown_action"] })).status, 400);
    assert.equal((await send({ platform: "web", events: ["attributes_opened"] })).status, 400);
    assert.equal((await send({ platform: "ios", events: Array(21).fill("attributes_opened") })).status, 400);
    assert.deepEqual(writes.map(({ platform, counts }) => ({ platform, counts })), [
      { platform: "android", counts: { attributes_opened: 2 } },
      { platform: "ios", counts: { attribute_gift_saved: 1 } },
    ]);

    const report = await fetch(`${root}?dias=7`, { headers: login });
    assert.equal(report.status, 200);
    assert.equal(report.headers.get("cache-control"), "no-store");
    const html = await report.text();
    assert.match(html, /Abrir Más atributos<\/th><td>2<\/td><td>0<\/td>/);
    assert.match(html, /Guardar con Regalo de<\/th><td>0<\/td><td>1<\/td>/);

    process.env.USAGE_EVENTS_ENABLED = "false";
    assert.equal((await fetch(root, { headers: login })).status, 404);
    assert.equal((await send({ platform: "ios", events: ["ticket_saved"] })).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

"use strict";

const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const sendPrizePush = require("../services/lottery/sendPrizePush");

beforeEach((t) => {
  const settings = {
    PUSH_NOTIFICATIONS_ENABLED: "true",
    ONESIGNAL_APP_ID: "test-app",
    ONESIGNAL_APP_AUTH_KEY: "test-key",
    ONESIGNAL_TEST_PLAYER_IDS: "",
    environment: "pro",
  };
  const original = Object.fromEntries(
    Object.keys(settings).map((name) => [name, process.env[name]])
  );
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
});

test("envía el premio a los suscriptores push de producción con una clave de app", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: "message-id" })
  );

  assert.equal(await sendPrizePush("El Gordo", "Número 00123"), "message-id");
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, "https://api.onesignal.com/notifications?c=push");
  assert.equal(options.headers.Authorization, "Key test-key");
  assert.deepEqual(JSON.parse(options.body), {
    app_id: "test-app",
    target_channel: "push",
    headings: { en: "El Gordo" },
    contents: { en: "Número 00123" },
    included_segments: ["Subscribed Users"],
  });
});

test("el simulador solo puede avisar a los dispositivos de prueba configurados", async (t) => {
  process.env.environment = "dev";
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: "message-id" })
  );

  assert.equal(await sendPrizePush("Prueba", "00123"), null);
  assert.equal(fetchMock.mock.callCount(), 0);

  process.env.ONESIGNAL_TEST_PLAYER_IDS = "device-a, device-b";
  await sendPrizePush("Prueba", "00123");
  const body = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
  assert.deepEqual(body.include_subscription_ids, ["device-a", "device-b"]);
  assert.equal(body.included_segments, undefined);
});

test("respeta el interruptor y detecta un envío rechazado o sin destinatarios", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}, { status: 401 })
  );
  process.env.PUSH_NOTIFICATIONS_ENABLED = "false";
  assert.equal(await sendPrizePush("El Gordo", "00123"), null);
  assert.equal(fetchMock.mock.callCount(), 0);

  process.env.PUSH_NOTIFICATIONS_ENABLED = "true";
  await assert.rejects(sendPrizePush("El Gordo", "00123"), /HTTP 401/);
  fetchMock.mock.mockImplementation(async () => Response.json({ id: "" }));
  await assert.rejects(sendPrizePush("El Gordo", "00123"), /no creó el aviso/);
});

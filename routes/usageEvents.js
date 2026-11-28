"use strict";

const crypto = require("node:crypto");
const express = require("express");
const bodyParser = require("body-parser");

const actions = new Map([
  ["attributes_opened", "Abrir Más atributos"],
  ["attribute_shared_saved", "Guardar con Repartido a"],
  ["attribute_gift_saved", "Guardar con Regalo de"],
  ["add_ticket_opened", "Abrir Nuevo décimo"],
  ["ticket_saved", "Guardar décimo nuevo"],
  ["ticket_edited", "Guardar edición de un décimo"],
  ["ticket_amount_added", "Añadir importe a un décimo"],
  ["scanner_opened", "Pulsar Escanear"],
  ["check_pressed", "Pulsar Comprobar décimos"],
  ["prizes_opened", "Abrir Premios"],
  ["search_opened", "Abrir Buscar"],
  ["terminations_toggled", "Pulsar Finales"],
  ["order_pressed", "Pulsar Ordenar"],
  ["delete_all_opened", "Abrir Vaciar"],
  ["stats_opened", "Abrir Estadísticas"],
  ["settings_opened", "Abrir Ajustes"],
  ["export_opened", "Pulsar Exportar"],
  ["import_opened", "Pulsar Importar"],
]);

const nativePlatforms = [
  { key: "android", name: "Android" },
  { key: "ios", name: "iPhone" },
];
const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });
const periodOptions = [7, 30, 90];
const numberFormat = new Intl.NumberFormat("es-ES");

function privateDashboard(req, res, next) {
  const token = process.env.USAGE_DASHBOARD_TOKEN;
  if (!token) return res.status(503).send("El acceso al panel aún no está configurado.");

  const authorization = req.get("Authorization") || "";
  const expected = Buffer.from(`loteriapp:${token}`);
  const provided = Buffer.from(authorization.replace(/^Basic\s+/i, ""), "base64");
  if (
    !/^Basic\s/i.test(authorization) ||
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(provided, expected)
  ) {
    res.set("WWW-Authenticate", 'Basic realm="Uso de Loteriapp", charset="UTF-8"');
    return res.status(401).send("Acceso privado al panel.");
  }
  next();
}

function createUsageRouter(storage) {
  const router = express.Router();
  let activeWrites = 0;

  router.use((req, res, next) => {
    if (process.env.USAGE_EVENTS_ENABLED !== "true") return res.status(404).end();
    res.set("Cache-Control", "no-store");
    next();
  });

  const platforms = () => process.env.environment === "local"
    ? [...nativePlatforms, { key: "web", name: "Web de prueba" }]
    : nativePlatforms;

  router.post("/eventos", bodyParser.json({ limit: "2kb" }), async (req, res) => {
    const { platform, events } = req.body || {};
    if (
      !platforms().some(({ key }) => key === platform) ||
      !Array.isArray(events) ||
      events.length === 0 ||
      events.length > 20 ||
      !events.every((event) => actions.has(event)) ||
      Object.keys(req.body).length !== 2
    ) {
      return res.status(400).end();
    }

    if (activeWrites >= 16) return res.status(503).end();
    const counts = Object.create(null);
    for (const event of events) counts[event] = (counts[event] || 0) + 1;

    activeWrites += 1;
    try {
      await storage.increment(dateFormat.format(new Date()), platform, counts);
      res.status(204).end();
    } catch (error) {
      console.error("No se han podido registrar los eventos de uso:", error.code || error.name);
      res.status(503).end();
    } finally {
      activeWrites -= 1;
    }
  });

  router.get("/", privateDashboard, async (req, res) => {
    const requestedDays = Number(req.query.dias);
    const days = periodOptions.includes(requestedDays) ? requestedDays : 30;
    const to = dateFormat.format(new Date());
    const start = new Date(`${to}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const from = start.toISOString().slice(0, 10);
    const columns = platforms();

    try {
      const documents = await storage.read(from, to);
      const rows = Array.from(actions, ([event, label]) => ({
        label,
        counts: columns.map(({ key }) => {
          const total = documents.reduce((sum, document) => sum + (document[key]?.[event] || 0), 0);
          return numberFormat.format(total);
        }),
      }));
      res.render("usageEvents", { days, periodOptions, columns, rows });
    } catch (error) {
      console.error("No se han podido consultar los eventos de uso:", error.code || error.name);
      res.status(503).send("Las estadísticas de uso no están disponibles ahora.");
    }
  });

  return router;
}

module.exports = createUsageRouter;

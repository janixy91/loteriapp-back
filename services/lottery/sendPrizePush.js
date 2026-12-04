"use strict";

async function sendPrizePush(heading, message) {
  if (process.env.PUSH_NOTIFICATIONS_ENABLED !== "true" || !message) {
    return null;
  }

  const appId = process.env.ONESIGNAL_APP_ID;
  const appKey = process.env.ONESIGNAL_APP_AUTH_KEY;
  if (!appId || !appKey) {
    throw new Error("Faltan el ID y la clave de la app de OneSignal");
  }

  let audience;
  if (process.env.environment === "pro") {
    audience = { included_segments: ["Subscribed Users"] };
  } else {
    const testSubscriptionIds = (process.env.ONESIGNAL_TEST_PLAYER_IDS || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (testSubscriptionIds.length === 0) return null;
    audience = { include_subscription_ids: testSubscriptionIds };
  }

  const response = await fetch("https://api.onesignal.com/notifications?c=push", {
    method: "POST",
    headers: {
      Authorization: `Key ${appKey}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      app_id: appId,
      target_channel: "push",
      headings: { en: heading },
      contents: { en: message },
      ...audience,
    }),
  });

  if (!response.ok) {
    throw new Error(`OneSignal devolvió HTTP ${response.status}`);
  }
  const result = await response.json();
  if (!result.id) {
    throw new Error("OneSignal no creó el aviso. Comprueba los destinatarios");
  }
  return result.id;
}

module.exports = sendPrizePush;

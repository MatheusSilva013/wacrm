#!/bin/sh
# Points the Evolution instance's webhook at the CRM. Run it once, after
# creating the instance.
set -e
cd "$(dirname "$0")"
docker compose exec -T app node -e '
const e = process.env
fetch(`${e.EVOLUTION_URL}/webhook/set/${e.EVOLUTION_INSTANCE}`, {
  method: "POST",
  headers: { apikey: e.EVOLUTION_API_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ webhook: {
    enabled: true,
    url: "http://app:3000/api/whatsapp/webhook/evolution",
    headers: { "x-webhook-secret": e.EVOLUTION_WEBHOOK_SECRET },
    byEvents: false,
    base64: false,
    events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE"],
  } }),
}).then(async (r) => {
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  console.log("Webhook ativo em", e.EVOLUTION_INSTANCE)
}).catch((err) => { console.error("Falhou:", err.message); process.exit(1) })
'

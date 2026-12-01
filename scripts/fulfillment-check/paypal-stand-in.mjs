// Stand-in PayPal sandbox for the fulfillment report. Loaded into the test
// server with `node --import`, it answers the Orders API calls that
// lib/paypal.ts makes, so the paid journey runs with no PayPal account and no
// network. It never reaches PayPal: a request to the live host throws, and any
// other request to a PayPal host that this file does not model gets HTTP 501.
//
// Order IDs choose the capture outcome, so the journey can test refusals:
//   ...WRONGAMOUNT... -> captured for less than the tier price
//   ...WRONGTIER...   -> captured under a different tier
//   ...PENDING...     -> capture not completed
//   anything else     -> captured in full for the tier it was created for

const SANDBOX = "https://api-m.sandbox.paypal.com";
const LIVE = "https://api-m.paypal.com";
const realFetch = globalThis.fetch;
const orders = new Map();
let nextOrder = 1;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function captureFor(orderId) {
  const created = orders.get(orderId) ?? { tierId: "sprint", value: "10.00" };
  let { tierId, value } = created;
  let status = "COMPLETED";
  if (orderId.includes("WRONGAMOUNT")) value = "0.01";
  if (orderId.includes("WRONGTIER")) tierId = tierId === "pro" ? "sprint" : "pro";
  if (orderId.includes("PENDING")) status = "PENDING";
  return {
    id: orderId,
    status: status === "COMPLETED" ? "COMPLETED" : "APPROVED",
    payer: { email_address: "buyer@example.test" },
    purchase_units: [
      {
        custom_id: tierId,
        payments: {
          captures: [
            {
              id: `CAP${orderId}`.slice(0, 36),
              status,
              amount: { currency_code: "USD", value },
            },
          ],
        },
      },
    ],
  };
}

globalThis.fetch = async function standInFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(LIVE)) {
    throw new Error("Fulfillment report refused a live PayPal request.");
  }
  if (!url.startsWith(SANDBOX)) return realFetch(input, init);

  const path = url.slice(SANDBOX.length);
  const method = (init.method ?? "GET").toUpperCase();

  if (path === "/v1/oauth2/token" && method === "POST") {
    return json(200, { access_token: "stand-in-token", expires_in: 3600 });
  }
  if (path === "/v2/checkout/orders" && method === "POST") {
    const unit = JSON.parse(String(init.body)).purchase_units?.[0] ?? {};
    const id = `STANDIN${String(nextOrder++).padStart(6, "0")}`;
    orders.set(id, { tierId: unit.custom_id, value: unit.amount?.value });
    return json(201, { id, status: "CREATED" });
  }
  const capture = path.match(/^\/v2\/checkout\/orders\/([A-Z0-9]{1,36})\/capture$/);
  if (capture && method === "POST") {
    return json(201, captureFor(capture[1]));
  }
  return json(501, { name: "NOT_MODELED", message: `Stand-in has no ${method} ${path}` });
};

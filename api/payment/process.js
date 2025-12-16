import { Client, Environment } from "square";

const isProd =
  process.env.VERCEL_ENV === "production" ||
  process.env.NODE_ENV === "production";

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

function makeSquareClient() {
  const accessToken = requireEnv("SQUARE_ACCESS_TOKEN");

  if (isProd && accessToken.toLowerCase().includes("sandbox")) {
    throw new Error("SANDBOX Square token detected in Production. Fix env vars.");
  }

  return new Client({
    accessToken,
    environment: isProd ? Environment.Production : Environment.Sandbox,
  });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  let squareClient;
  try {
    squareClient = makeSquareClient();
  } catch (e) {
    return res.status(500).json({
      success: false,
      error: "Square not configured",
      message: e.message,
      vercelEnv: process.env.VERCEL_ENV,
    });
  }

  let locationId;
  try {
    locationId = requireEnv("SQUARE_LOCATION_ID");
  } catch (e) {
    return res.status(500).json({ success: false, error: "Missing SQUARE_LOCATION_ID" });
  }

  const { sourceId, amount, idempotencyKey, planName } = req.body || {};

  if (!sourceId) return res.status(400).json({ success: false, error: "Missing sourceId" });

  const amt = Number(amount);
  if (!amt || Number.isNaN(amt) || amt <= 0) {
    return res.status(400).json({ success: false, error: "Invalid amount" });
  }

  console.log("Square env check:", {
    vercelEnv: process.env.VERCEL_ENV,
    isProd,
  });

  try {
    const { result } = await squareClient.paymentsApi.createPayment({
      sourceId,
      amountMoney: { amount: Math.round(amt * 100), currency: "USD" },
      idempotencyKey:
        idempotencyKey || `pay_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      locationId,
    });

    const payment = result.payment;
    if (!payment) {
      return res.status(400).json({ success: false, error: "Payment failed", errors: result.errors || [] });
    }

    return res.status(200).json({
      success: true,
      payment: {
        id: payment.id,
        status: payment.status,
        amount: (payment.amountMoney?.amount || Math.round(amt * 100)) / 100,
        currency: payment.amountMoney?.currency || "USD",
        planName: planName || null,
        environment: isProd ? "production" : "sandbox",
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Payment processing failed",
      message: error.message,
    });
  }
}


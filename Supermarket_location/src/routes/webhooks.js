import express from "express";
import crypto from "crypto";

const router = express.Router();
const processedEvents = new Set(); // Use UNIQUE column in Postgres in production

// Note: uses express.raw so we verify HMAC against the exact bytes sent
router.post(
  "/delivery-status",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const secret = process.env.WEBHOOK_SECRET;
    const signature = req.get("X-Webhook-Signature") || "";
    const timestamp = req.get("X-Webhook-Timestamp") || "";

    if (!secret || !signature || !timestamp) {
      return res.status(401).json({ error: "WEBHOOK_AUTH_MISSING" });
    }

    // 1. Replay window check (±5 minutes)
    const nowSec = Math.floor(Date.now() / 1000);
    const tsSec = Number(timestamp);
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > 300) {
      return res.status(401).json({ error: "WEBHOOK_STALE_TIMESTAMP" });
    }

    // 2. Verify HMAC-SHA256 over "<timestamp>.<rawBody>"
    const signedPayload = `${timestamp}.${req.body.toString("utf8")}`;
    const expected = crypto.createHmac("sha256", secret).update(signedPayload).digest("hex");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(401).json({ error: "WEBHOOK_INVALID_SIGNATURE" });
    }

    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.status(400).json({ error: "INVALID_JSON" });
    }

    if (!event.event_id) {
      return res.status(400).json({ error: "MISSING_EVENT_ID" });
    }

    // 3. Idempotent event deduplication
    if (processedEvents.has(event.event_id)) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    processedEvents.add(event.event_id);
    console.log(`[webhook] Processed ${event.event_id}:`, event.status || "updated");
    return res.status(200).json({ received: true, duplicate: false });
  }
);

export default router;
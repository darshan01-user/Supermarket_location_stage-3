import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { autocompleteAddress } from "./src/providers/geocoding.js";
import { BRANCHES, evaluateDelivery } from "./src/domain/deliveryRules.js";
import { issueCsrfCookie, verifyCsrf, requireIdempotency } from "./src/middleware/security.js";
import webhookRouter from "./src/routes/webhooks.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const savedAddresses = [];

// Mount webhooks BEFORE express.json() so raw body stays intact for HMAC
app.use("/api/webhooks", webhookRouter);

app.use(cookieParser());
app.use(express.json());
app.use(issueCsrfCookie);
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/csrf-token", (req, res) => {
  res.json({ csrfToken: req.cookies.csrf_token || req.csrfTokenGenerated });
});

app.get("/api/branches", (_req, res) => {
  res.json({ branches: BRANCHES });
});

app.get("/api/location/autocomplete", async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 3) return res.json({ results: [] });

  try {
    const results = await autocompleteAddress(q);
    res.json({ results });
  } catch (err) {
    console.error("[autocomplete]", err.message);
    res.status(503).json({
      error: "GEOCODING_UNAVAILABLE",
      message: "Address search is temporarily unavailable. Try again or click on the map."
    });
  }
});

app.get("/api/location/check-delivery", (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: "INVALID_COORDS" });
  }
  res.json(evaluateDelivery(lat, lng));
});

// Protected write endpoint: CSRF + Idempotency-Key
app.post("/api/location/save-address", verifyCsrf, requireIdempotency, (req, res) => {
  const { label, lat, lng } = req.body || {};
  if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: "INVALID_ADDRESS" });
  }

  const check = evaluateDelivery(lat, lng);
  const record = {
    id: crypto.randomUUID(),
    label,
    lat,
    lng,
    deliveryStatus: check.status,
    assignedBranch: check.nearest?.id || null,
    createdAt: new Date().toISOString()
  };
  savedAddresses.push(record);
  res.status(201).json({ saved: record, totalSaved: savedAddresses.length });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
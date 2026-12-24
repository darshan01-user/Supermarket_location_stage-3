import crypto from "crypto";

// Replace with PostgreSQL/Redis table in production
const idempotencyStore = new Map();

export function issueCsrfCookie(req, res, next) {
  if (!req.cookies.csrf_token) {
    const token = crypto.randomBytes(24).toString("hex");
    res.cookie("csrf_token", token, {
      httpOnly: false, // readable by frontend JS to send in X-CSRF-Token
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/"
    });
    req.csrfTokenGenerated = token;
  }
  next();
}

export function verifyCsrf(req, res, next) {
  const cookieToken = req.cookies.csrf_token;
  const headerToken = req.get("X-CSRF-Token");

  if (!cookieToken || !headerToken) {
    return res.status(403).json({ error: "CSRF_MISSING", message: "Missing CSRF token." });
  }

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: "CSRF_INVALID", message: "Invalid CSRF token." });
  }
  next();
}

export function requireIdempotency(req, res, next) {
  const key = req.get("Idempotency-Key");
  if (!key || key.length < 8) {
    return res.status(400).json({ error: "IDEMPOTENCY_KEY_REQUIRED", message: "Provide a unique Idempotency-Key header." });
  }

  const payloadHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(req.body || {}))
    .digest("hex");

  const storeKey = `${req.method}:${req.originalUrl}:${key}`;
  const existing = idempotencyStore.get(storeKey);

  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      return res.status(409).json({
        error: "IDEMPOTENCY_CONFLICT",
        message: "Idempotency-Key already used with a different payload."
      });
    }
    res.set("X-Idempotent-Replay", "true");
    return res.status(existing.status).json(existing.body);
  }

  // Intercept res.json to cache the first response
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 500) {
      idempotencyStore.set(storeKey, {
        payloadHash,
        status: res.statusCode,
        body
      });
    }
    return originalJson(body);
  };

  next();
}
import { rateLimiter } from "./rateLimiter.js";

// Shared rate-limit presets for authentication endpoints.
// Each preset uses a distinct key prefix (endpoint + IP) so counters are
// independent in the shared MongoDB store across Vercel serverless instances.

export const registerLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `register:${req.ip || "unknown"}`,
  message: "Too many registration attempts. Try again later.",
});

export const loginLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `login:${req.ip || "unknown"}`,
  message: "Too many login attempts. Try again later.",
});

export const passwordChangeLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `password-change:${req.ip || "unknown"}`,
  message: "Too many password change attempts. Try again later.",
});

export const passwordSetupLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `password-setup:${req.ip || "unknown"}`,
  message: "Too many password setup attempts. Try again later.",
});

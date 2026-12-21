import asyncHandler from "express-async-handler";
import RateLimit from "../models/rateLimitModel.js";

// Fixed-window rate limiter. By default keyed by client IP, but each preset
// supplies a keyGenerator that includes the endpoint so register/login/
// password-change maintain independent counters in the shared MongoDB store.
// This keeps limits consistent across all Vercel serverless instances.
export const rateLimiter = ({
  windowMs,
  max,
  message,
  keyGenerator = (req) => req.ip || "unknown",
}) => {
  return asyncHandler(async (req, res, next) => {
    const key = keyGenerator(req);
    const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
    const resetAt = new Date(windowStart + windowMs);
    // MongoDB's built-in unique _id index prevents concurrent initialization
    // from creating separate counters, even before secondary indexes exist.
    const _id = JSON.stringify([key, windowStart]);

    let doc;
    try {
      doc = await RateLimit.findOneAndUpdate(
        { _id },
        { $inc: { count: 1 }, $setOnInsert: { key, resetAt } },
        { upsert: true, new: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      // Another request created this window first. Count this request once.
      doc = await RateLimit.findOneAndUpdate(
        { _id }, { $inc: { count: 1 } }, { new: true }
      );
    }

    if (doc && doc.count > max) {
      return res.status(429).json({
        status: false,
        message,
      });
    }

    next();
  });
};

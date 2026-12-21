import mongoose, { Schema } from "mongoose";

// Fixed-window rate-limit counter stored in MongoDB so it is shared across
// all Vercel serverless instances (no separate infrastructure required).
// Documents self-delete via the TTL index on resetAt once the window elapses.
const rateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    key: { type: String, required: true, index: true },
    count: { type: Number, required: true, default: 1 },
    resetAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: false }
);

const RateLimit = mongoose.model("RateLimit", rateLimitSchema);

export default RateLimit;

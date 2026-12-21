export const validateServerEnvironment = (env = process.env) => {
  const missing = [];
  const nodeEnv = env.NODE_ENV || "development";

  if (nodeEnv !== "test") {
    if (!env.MONGODB_URI) missing.push("MONGODB_URI");
    if (!env.JWT_SECRET) missing.push("JWT_SECRET");
    if (nodeEnv === "production" && !env.ALLOWED_ORIGINS) {
      missing.push("ALLOWED_ORIGINS");
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required server environment variable${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`
    );
  }

  if (
    nodeEnv !== "test" &&
    env.JWT_SECRET &&
    env.JWT_SECRET.length < 32
  ) {
    throw new Error("JWT_SECRET must be at least 32 characters.");
  }
};

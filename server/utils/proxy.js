// Trust only the known deployment topology. Direct local servers ignore
// forwarded headers unless an operator explicitly configures trusted proxies.
export const resolveTrustProxy = (env = process.env) => {
  const configured = env.TRUST_PROXY;
  if (!configured) return env.VERCEL === "1" ? 1 : false;
  if (configured === "false") return false;
  if (/^\d+$/.test(configured)) return Number(configured);
  if (configured === "true") {
    throw new Error("TRUST_PROXY must specify a hop count or trusted proxy addresses");
  }
  return configured.split(",").map((address) => address.trim());
};

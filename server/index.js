import cookieParser from "cookie-parser";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import morgan from "morgan";
import { errorHandler, routeNotFound } from "./middlewares/errorMiddleware.js";
import routes from "./routes/index.js";
import { dbConnection } from "./utils/index.js";
import { resolveTrustProxy } from "./utils/proxy.js";
import { validateServerEnvironment } from "./utils/env.js";

// Initialize environment variables
dotenv.config();
validateServerEnvironment();

const PORT = process.env.PORT || 8800;

// Create Express app
const app = express();
app.set("trust proxy", resolveTrustProxy());

app.disable("x-powered-by");

// Security headers for API responses. The CSP is API-only and does not affect
// the separately hosted frontend document.
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
  }
  next();
});

// Middleware
// CORS allowlist from a comma-separated ALLOWED_ORIGINS env var.
// Non-production defaults to the Vite dev server origin.
// Requests without an Origin header (curl, health checks) are allowed so
// serverless invocations and local testing are not blocked.
const defaultOrigins =
  process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:3000", "http://localhost:5173"];
const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = [...defaultOrigins, ...configuredOrigins];

// CORS alone does not prevent simple cross-origin form submissions from
// reaching login/register. Reject explicitly unapproved origins before routing.
app.use((req, res, next) => {
  const origin = req.get("Origin");
  if (origin !== undefined && !allowedOrigins.includes(origin)) {
    return res.status(403).json({ status: false, message: "Origin not allowed." });
  }
  next();
});

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no Origin header (non-browser clients).
    if (!origin) {
      return callback(null, true);
    }
    if (allowedOrigins.includes(origin)) {
      return callback(null, origin);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
    "X-CSRF-Token",
  ],
  preflightContinue: false,
  optionsSuccessStatus: 204,
};
app.use(cors(corsOptions));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Logging in development
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// Root route
app.get("/", (req, res) => {
  res.json({
    project: "Assign-It API",
    description: "Task Management API",
    author: { name: "Hardik" },
    version: "1.0.0",
    status: "running",
    port: `console.log("Server running on port" ${PORT})`,
  });
});

export { app };

// API routes
app.use("/api", routes);

// Error handling
app.use(routeNotFound);
app.use(errorHandler);

const handler = async (req, res) => {
  try {
    await dbConnection();
    return app(req, res);
  } catch (error) {
    console.error("Serverless handler error:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

// Local development server
if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") {
  await dbConnection()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
      });
    })
    .catch((err) => {
      console.error("Database connection failed:", err);
      process.exit(1);
    });
}

export default handler;

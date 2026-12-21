import asyncHandler from "express-async-handler";

// CSRF protection for cookie-based authentication (double-submit pattern).
//
// State-changing requests (POST/PUT/DELETE) on authenticated routes must
// include an X-CSRF-Token header whose value matches the csrf_token cookie.
// The SPA obtains the matching token through authenticated GET /user/csrf,
// whose response is readable only by origins permitted by the CORS allowlist.
//
// GET/HEAD/OPTIONS are exempt (safe methods). Login/register establish the
// session and are protected by the application's explicit Origin allowlist.
const csrfProtection = asyncHandler(async (req, res, next) => {
  const safeMethods = ["GET", "HEAD", "OPTIONS"];

  if (safeMethods.includes(req.method)) {
    return next();
  }

  const cookieToken = req.cookies.csrf_token;
  const headerToken = req.headers["x-csrf-token"];

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return res.status(403).json({
      status: false,
      message: "CSRF token missing or invalid.",
    });
  }

  next();
});

export { csrfProtection };

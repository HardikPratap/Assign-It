import crypto from "crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

const isProduction = process.env.NODE_ENV === "production";

// Single source of truth for session lifetime (24 hours).
// Both the JWT and the session cookie use this value so they expire together.
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;

const sessionCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "None" : "Lax",
  path: "/",
};

export const dbConnection = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("DB connection established");
};

export const createJWT = (res, userId) => {
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: SESSION_TTL_SECONDS,
  });

  res.cookie("token", token, {
    ...sessionCookieOptions,
    maxAge: SESSION_TTL_MS,
  });
};

export const clearJWT = (res) => {
  res.clearCookie("token", sessionCookieOptions);
};

// Generates the cookie half of a double-submit CSRF token. The authenticated
// /user/csrf endpoint also delivers it to frontends hosted on another domain.
export const setCsrfCookie = (res) => {
  const token = crypto.randomBytes(32).toString("hex");

  res.cookie("csrf_token", token, {
    httpOnly: false,
    secure: isProduction,
    sameSite: isProduction ? "None" : "Lax",
    maxAge: SESSION_TTL_MS,
    path: "/",
  });

  return token;
};

export const clearCsrfCookie = (res) => {
  res.cookie("csrf_token", "", {
    httpOnly: false,
    secure: isProduction,
    sameSite: isProduction ? "None" : "Lax",
    expires: new Date(0),
    path: "/",
  });
};

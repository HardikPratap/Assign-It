import asyncHandler from "express-async-handler";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/userModel.js";

// A cookie only represents an active session if the JWT is valid and its
// associated account still exists. Database failures propagate to the caller.
export const getSessionUser = async (token) => {
  if (!token) return null;

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }

  if (!mongoose.isObjectIdOrHexString(decoded?.userId)) return null;
  const user = await User.findById(decoded.userId).select("isAdmin email isActive +passwordSetupRequired");
  return user && user.isActive && !user.passwordSetupRequired ? { email: user.email, isAdmin: user.isAdmin, userId: user.id } : null;
};

const protectRoute = asyncHandler(async (req, res, next) => {
  const user = await getSessionUser(req.cookies?.token);
  if (!user) {
    return res
      .status(401)
      .json({ status: false, message: "Not authorized. Try login again." });
  }
  req.user = user;
  next();
});

const isAdminRoute = (req, res, next) => {
  if (req.user && req.user.isAdmin) {
    next();
  } else {
    return res.status(401).json({
      status: false,
      message: "Not authorized as admin. Try login as admin.",
    });
  }
};

export { isAdminRoute, protectRoute };

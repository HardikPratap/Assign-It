import express from "express";
import {
  activateUserProfile,
  changeUserPassword,
  deleteUserProfile,
  getNotificationsList,
  getTeamList,
  getUserTaskStatus,
  loginUser,
  logoutUser,
  markNotificationRead,
  registerUser,
  setupUserPassword,
  updateUserProfile,
} from "../controllers/userControllers.js";
import { isAdminRoute, protectRoute } from "../middlewares/authMiddleware.js";
import { csrfProtection } from "../middlewares/csrfMiddleware.js";
import { setCsrfCookie } from "../utils/index.js";
import {
  registerLimiter,
  loginLimiter,
  passwordChangeLimiter,
  passwordSetupLimiter,
} from "../middlewares/rateLimiterPresets.js";
import {
  validateScalarQuery,
  validateSetupToken,
  validateNotificationQuery,
  validateBody,
  validateEmail,
  validatePassword,
  validateObjectIds,
  validateBoolean,
  validateStringLengths,
  validateOptionalBodyObjectId,
} from "../middlewares/validationMiddleware.js";

const router = express.Router();

router.get("/csrf", protectRoute, (req, res) => {
  res.set("Cache-Control", "no-store");
  const csrfToken = req.cookies.csrf_token || setCsrfCookie(res);
  res.json({ csrfToken });
});

router.post(
  "/register",
  registerLimiter,
  validateBody({
    required: ["name", "email", "role", "title"],
    optional: ["password"],
  }),
  validateEmail,
  validateStringLengths({
    name: { min: 1, max: 100 },
    role: { min: 1, max: 100 },
    title: { min: 1, max: 100 },
  }),
  registerUser
);
router.post(
  "/login",
  loginLimiter,
  validateBody({ required: ["email", "password"], optional: [] }),
  validateEmail,
  validateStringLengths({ password: { min: 1, max: 1024 } }),
  loginUser
);
router.post(
  "/setup-password",
  passwordSetupLimiter,
  validateBody({ required: ["token", "password"] }),
  validateSetupToken,
  validatePassword(),
  setupUserPassword
);
router.post("/logout", protectRoute, csrfProtection, logoutUser);

router.get("/get-team", protectRoute, isAdminRoute, validateScalarQuery("search"), getTeamList);
router.get("/notifications", protectRoute, getNotificationsList);
router.get("/get-status", protectRoute, isAdminRoute, getUserTaskStatus);

router.put(
  "/profile",
  protectRoute,
  csrfProtection,
  validateBody({
    required: [],
    optional: ["_id", "name", "title"],
  }),
  validateOptionalBodyObjectId("_id"),
  validateStringLengths({name: {min: 1, max:100}, title: {min:1,max:100}}),
  updateUserProfile
);
router.put(
  "/read-noti",
  protectRoute,
  csrfProtection,
  validateBody({ required: [], optional: ["isReadType", "id", "type"] }),
  validateScalarQuery("isReadType", "id"),
  validateNotificationQuery,
  markNotificationRead
);
router.put(
  "/change-password",
  protectRoute,
  csrfProtection,
  passwordChangeLimiter,
  validateBody({
    required: ["currentPassword", "password"],
    optional: ["cpass"],
  }),
  validatePassword(),
  validateStringLengths({currentPassword: {min:1,max:1024}}),
  changeUserPassword
);

router
  .route("/:id")
  .put(
    protectRoute,
    isAdminRoute,
    csrfProtection,
    validateObjectIds("id"),
    validateBody({ required: ["isActive"], optional: [] }),
    validateBoolean("isActive"),
    activateUserProfile
  )
  .delete(
    protectRoute,
    isAdminRoute,
    csrfProtection,
    validateObjectIds("id"),
    deleteUserProfile
  );

export default router;

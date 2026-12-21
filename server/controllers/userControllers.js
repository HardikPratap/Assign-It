import asyncHandler from "express-async-handler";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import User from "../models/userModel.js";
import { createJWT, clearJWT, setCsrfCookie, clearCsrfCookie } from "../utils/index.js";
import { getSessionUser } from "../middlewares/authMiddleware.js";
import Notice from "../models/Notification.js";
import { escapeRegex } from "../middlewares/validationMiddleware.js";

// POST request - login user
const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res
      .status(400)
      .json({ status: false, message: "Email and password are required." });
  }

  const user = await User.findOne({ email }).select(
    "+passwordSetupRequired +passwordSetupTokenHash +passwordSetupExpires"
  );

  if (!user) {
    return res
      .status(401)
      .json({ status: false, message: "Invalid email or password." });
  }

  if (!user.isActive) {
    return res.status(401).json({ status: false, message: "Invalid email or password." });
  }

  if (user.passwordSetupRequired) {
    return res.status(403).json({
      status: false,
      message: "Password setup is required before login.",
    });
  }

  const isMatch = await user.matchPassword(password);

  if (user && isMatch) {
    setCsrfCookie(res);
    createJWT(res, user._id);

    user.password = undefined;
    user.passwordSetupRequired = undefined;
    user.passwordSetupTokenHash = undefined;
    user.passwordSetupExpires = undefined;

    res.status(200).json(user);
  } else {
    return res
      .status(401)
      .json({ status: false, message: "Invalid email or password." });
  }
});

// POST - Register a new user
const registerUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, title } = req.body;

  const userExists = await User.findOne({ email });

  if (userExists) {
    return res
      .status(400)
      .json({ status: false, message: "Email address already exists" });
  }

  const existingSession = await getSessionUser(req.cookies?.token);
  if (existingSession && !existingSession.isAdmin) {
    return res.status(403).json({
      status: false,
      message: "Only admins can provision member accounts.",
    });
  }

  let provisionedPassword = password;
  let setupToken;
  let passwordSetupExpires;
  let passwordSetupRequired = false;

  if (existingSession?.isAdmin) {
    provisionedPassword = crypto.randomBytes(32).toString("hex");
    setupToken = crypto.randomBytes(32).toString("base64url");
    passwordSetupExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
    passwordSetupRequired = true;
  } else if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    return res.status(400).json({
      status: false,
      message: "Password is required.",
    });
  }

  const user = await User.create({
    name,
    email,
    password: provisionedPassword,
    isAdmin: false,
    role,
    title,
    passwordSetupRequired,
    passwordSetupTokenHash: setupToken
      ? crypto.createHash("sha256").update(setupToken).digest("hex")
      : undefined,
    passwordSetupExpires,
  });

  if (user) {
    setCsrfCookie(res);
    // Adding a team member must not replace the caller's session.
    if (!existingSession) {
      createJWT(res, user._id);
    }

    user.password = undefined;
    user.passwordSetupRequired = undefined;
    user.passwordSetupTokenHash = undefined;
    user.passwordSetupExpires = undefined;

    res.status(201).json({
      ...user.toObject(),
      ...(setupToken
        ? {
            passwordSetupToken: setupToken,
            passwordSetupExpires,
          }
        : {}),
    });
  } else {
    return res
      .status(400)
      .json({ status: false, message: "Invalid user data" });
  }
});

const setupUserPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  if (typeof token !== "string" || !token) return res.status(400).json({ status: false, message: "Invalid token." });
  const passwordHash = await bcrypt.hash(password, 10);
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = await User.findOneAndUpdate({
    passwordSetupTokenHash: tokenHash,
    passwordSetupRequired: true,
    passwordSetupExpires: { $gt: new Date() },
    isActive: true,
  }, { $set: { password: passwordHash, passwordSetupRequired: false },
       $unset: { passwordSetupTokenHash: 1, passwordSetupExpires: 1 } },
  { returnDocument: "before", runValidators: true });

  if (!user) {
    return res.status(400).json({
      status: false,
      message: "Password setup link is invalid or expired.",
    });
  }

  res.set("Cache-Control", "no-store");
  res.status(200).json({
    status: true,
    message: "Password setup completed successfully.",
  });
});

// POST -  Logout user / clear cookie
const logoutUser = (req, res) => {
  clearJWT(res);
  clearCsrfCookie(res);
  res.status(200).json({ message: "Logged out successfully" });
};

const getTeamList = asyncHandler(async (req, res) => {
  const { search } = req.query;
  let query = {};

  if (search) {
    const escapedSearch = escapeRegex(search);
    const searchQuery = {
      $or: [
        { title: { $regex: escapedSearch, $options: "i" } },
        { name: { $regex: escapedSearch, $options: "i" } },
        { role: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ],
    };
    query = { ...query, ...searchQuery };
  }

  const user = await User.find(query).select("name title role email isActive");

  res.status(201).json(user);
});

// @GET  - get user notifications
const getNotificationsList = asyncHandler(async (req, res) => {
  const { userId } = req.user;

  const notice = await Notice.find({
    team: userId,
    isRead: { $nin: [userId] },
  })
    .populate("task", "title")
    .sort({ _id: -1 });

  res.status(200).json(notice);
});

// @GET  - get user task status
const getUserTaskStatus = asyncHandler(async (req, res) => {
  const tasks = await User.find()
    .select("-password")
    .populate("tasks", "title stage")
    .sort({ _id: -1 });

  res.status(200).json(tasks);
});

// @GET  - get user notifications
const markNotificationRead = asyncHandler(async (req, res) => {
  try {
    const { userId } = req.user;
    const { isReadType, id } = req.query;

    if (isReadType === "all") {
      await Notice.updateMany(
        { team: userId, isRead: { $nin: [userId] } },
        { $push: { isRead: userId } },
        { new: true }
      );
    } else {
      await Notice.findOneAndUpdate(
        { _id: id, team: userId, isRead: { $nin: [userId] } },
        { $push: { isRead: userId } },
        { new: true }
      );
    }
    res.status(201).json({ status: true, message: "Done" });
  } catch (error) {
    throw error;
  }
});

// PUT - Update user profile
const updateUserProfile = asyncHandler(async (req, res) => {
  const { userId, isAdmin } = req.user;
  const { _id } = req.body;

  const id = isAdmin ? _id : userId;

  if (!isAdmin && _id && _id !== userId) {
    return res
      .status(403)
      .json({ status: false, message: "Not authorized to update this profile" });
  }

  const user = await User.findById(id);

  if (!user) {
    return res.status(404).json({ status: false, message: "User not found" });
  }

  user.name = req.body.name || user.name;
  user.title = req.body.title || user.title;

  const updatedUser = await user.save();

  updatedUser.password = undefined;

  res.status(201).json({
    status: true,
    message: "Profile Updated Successfully.",
    user: updatedUser,
  });
});

// PUT - active/disactivate user profile
const activateUserProfile = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const user = await User.findById(id);

  if (user) {
    user.isActive = req.body.isActive;

    await user.save();

    user.password = undefined;

    res.status(201).json({
      status: true,
      message: `User account has been ${
        user?.isActive ? "activated" : "disabled"
      }`,
    });
  } else {
    res.status(404).json({ status: false, message: "User not found" });
  }
});

const changeUserPassword = asyncHandler(async (req, res) => {
  const { userId } = req.user;
  const { currentPassword, password } = req.body;

  if (!currentPassword || !password) {
    return res.status(400).json({
      status: false,
      message: "Current password and new password are required.",
    });
  }

  // Keep existing demo-account protection (see security notes / tech debt).
  if (userId === "65ff94c7bb2de638d0c73f63") {
    return res.status(404).json({
      status: false,
      message: "This is a test user. You can not change password. Thank you!!!",
    });
  }

  const user = await User.findById(userId);

  if (!user) {
    return res.status(404).json({ status: false, message: "User not found" });
  }

  const isMatch = await user.matchPassword(currentPassword);

  if (!isMatch) {
    return res.status(401).json({
      status: false,
      message: "Current password is incorrect.",
    });
  }

  user.password = password;

  await user.save();

  user.password = undefined;

  res.status(201).json({
    status: true,
    message: "Password changed successfully.",
  });
});

// DELETE - delete user account
const deleteUserProfile = asyncHandler(async (req, res) => {
  const { id } = req.params;

  await User.findByIdAndDelete(id);

  res.status(200).json({ status: true, message: "User deleted successfully" });
});

export {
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
};

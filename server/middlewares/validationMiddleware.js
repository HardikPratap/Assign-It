import mongoose from "mongoose";

const invalid = (res, message = "Invalid request data.") =>
  res.status(400).json({ status: false, message });

export const validateBody = ({ required = [], optional = [], allowed = required }) =>
  (req, res, next) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return invalid(res);
    }

    for (const field of required) {
      if (req.body[field] === undefined || req.body[field] === null ||
          (typeof req.body[field] === "string" && req.body[field].trim() === "")) {
        return invalid(res, `${field} is required.`);
      }
    }

    const permitted = new Set([...required, ...optional, ...allowed]);
    const unexpected = Object.keys(req.body).filter((field) => !permitted.has(field));
    if (unexpected.length > 0) {
      return invalid(res, "Request contains unsupported fields.");
    }

    next();
  };

export const validateObjectIds = (...names) =>
  (req, res, next) => {
    for (const name of names) {
      const value = req.params[name];
      if (!mongoose.isObjectIdOrHexString(value)) {
        return invalid(res, `Invalid ${name}.`);
      }
    }
    next();
  };

export const validateOptionalObjectId = (name) =>
  (req, res, next) => {
    const value = req.params[name];
    if (value !== undefined && !mongoose.isObjectIdOrHexString(value)) {
      return invalid(res, `Invalid ${name}.`);
    }
    next();
  };

export const validateOptionalBodyObjectId = (field) =>
  (req, res, next) => {
    const value = req.body?.[field];
    if (value !== undefined && !mongoose.isObjectIdOrHexString(value)) {
      return invalid(res, `Invalid ${field}.`);
    }
    next();
  };

export const validateEnum = (field, values, source = "body") =>
  (req, res, next) => {
    const value = source === "body" ? req.body?.[field] : req.query?.[field];
    if (value !== undefined && (typeof value !== "string" || (!values.includes(value.toLowerCase()) &&
        !values.includes(value)))) {
      return invalid(res, `Invalid ${field}.`);
    }
    next();
  };

export const validateStringLengths = (limits) =>
  (req, res, next) => {
    for (const [field, { min = 0, max }] of Object.entries(limits)) {
      const value = req.body?.[field];
      if (value === undefined) continue;
      if (typeof value !== "string") return invalid(res, `Invalid ${field}.`);
      if (value.length < min || (max && value.length > max)) {
        return invalid(res, `Invalid ${field}.`);
      }
    }
    next();
  };

export const validateEmail = (req, res, next) => {
  const email = req.body?.email;
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return invalid(res, "Invalid email address.");
  }
  next();
};

export const validatePassword = (field = "password") =>
  (req, res, next) => {
    const password = req.body?.[field];
    if (typeof password !== "string" || password.length < 12 || password.length > 128) {
      return invalid(res, "Password must be between 12 and 128 characters.");
    }
    next();
  };

export const validateBoolean = (field) =>
  (req, res, next) => {
    if (typeof req.body?.[field] !== "boolean") {
      return invalid(res, `Invalid ${field}.`);
    }
    next();
  };

export const validateTeamIds = (req, res, next) => {
  const team = req.body?.team;
  if (team !== undefined && (!Array.isArray(team) ||
      team.some((id) => !mongoose.isObjectIdOrHexString(id)))) {
    return invalid(res, "Invalid team members.");
  }
  next();
};

export const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const validateScalarQuery = (...names) => (req, res, next) => {
  for (const name of names) {
    if (req.query[name] !== undefined && typeof req.query[name] !== "string") return invalid(res, `Invalid ${name}.`);
  }
  next();
};

export const validateNotificationQuery = (req, res, next) => {
  const { isReadType, id } = req.query;
  if (typeof isReadType !== "string" || (isReadType !== "all" && !mongoose.isObjectIdOrHexString(id))) return invalid(res, "Invalid notification.");
  next();
};

export const validateSetupToken = (req, res, next) => {
  if (typeof req.body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(req.body.token)) {
    return invalid(res, "Invalid setup token.");
  }
  next();
};

import express from "express";
import {
  createSubTask,
  createTask,
  dashboardStatistics,
  deleteRestoreTask,
  duplicateTask,
  getTask,
  getTasks,
  postTaskActivity,
  trashTask,
  updateSubTaskStage,
  updateTask,
  updateTaskStage,
} from "../controllers/taskController.js";
import { isAdminRoute, protectRoute } from "../middlewares/authMiddleware.js";
import { csrfProtection } from "../middlewares/csrfMiddleware.js";
import {
  validateScalarQuery,
  validateBody,
  validateEnum,
  validateObjectIds,
  validateTeamIds,
  validateStringLengths,
  validateBoolean,
  validateOptionalObjectId,
} from "../middlewares/validationMiddleware.js";

const router = express.Router();

router.post(
  "/create",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateBody({
    required: ["title", "team", "stage", "date", "priority"],
    optional: ["assets", "links", "description"],
  }),
  validateStringLengths({ title: { min: 1, max: 200 }, description: { max: 5000 } }),
  validateTeamIds,
  validateEnum("stage", ["todo", "in progress", "completed"]),
  validateEnum("priority", ["high", "medium", "normal", "low"]),
  createTask
);
router.post(
  "/duplicate/:id",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateObjectIds("id"),
  duplicateTask
);
router.post(
  "/activity/:id",
  protectRoute,
  csrfProtection,
  validateObjectIds("id"),
  validateBody({
    required: ["type", "activity"],
    optional: [],
  }),
  validateEnum("type", ["assigned", "started", "in progress", "bug", "completed", "commented"]),
  postTaskActivity
);

router.get("/dashboard", protectRoute, dashboardStatistics);
router.get(
  "/",
  protectRoute,
  validateScalarQuery("stage", "isTrashed", "search"),
  validateEnum("stage", ["", "todo", "in progress", "completed"], "query"),
  getTasks
);
router.get("/:id", protectRoute, validateObjectIds("id"), getTask);

router.put(
  "/create-subtask/:id",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateObjectIds("id"),
  validateBody({ required: ["title"], optional: ["tag", "date"] }),
  createSubTask
);
router.put(
  "/update/:id",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateObjectIds("id"),
  validateBody({
    required: ["title", "team", "stage", "date", "priority"],
    optional: ["assets", "links", "description"],
  }),
  validateTeamIds,
  validateEnum("stage", ["todo", "in progress", "completed"]),
  validateEnum("priority", ["high", "medium", "normal", "low"]),
  updateTask
);
router.put(
  "/change-stage/:id",
  protectRoute,
  csrfProtection,
  validateObjectIds("id"),
  validateBody({ required: ["stage"], optional: [] }),
  validateEnum("stage", ["todo", "in progress", "completed"]),
  updateTaskStage
);
router.put(
  "/change-status/:taskId/:subTaskId",
  protectRoute,
  csrfProtection,
  validateObjectIds("taskId", "subTaskId"),
  validateBody({ required: ["status"], optional: [] }),
  validateBoolean("status"),
  updateSubTaskStage
);
router.put(
  "/:id",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateObjectIds("id"),
  trashTask
);

router.delete(
  "/delete-restore/:id?",
  protectRoute,
  isAdminRoute,
  csrfProtection,
  validateOptionalObjectId("id"),
  validateEnum("actionType", ["delete", "deleteAll", "restore", "restoreAll"], "query"),
  deleteRestoreTask
);

export default router;

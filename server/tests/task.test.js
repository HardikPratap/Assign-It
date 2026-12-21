import supertest from "supertest";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";
import Task from "../models/taskModel.js";

const request = supertest(app);

const extractCsrfToken = (cookieArray) => {
  const cookieString = Array.isArray(cookieArray)
    ? cookieArray.join("; ")
    : cookieArray;
  const match = cookieString.match(/csrf_token=([^;]+)/);
  return match ? match[1] : null;
};

let adminCookie = "";
let adminCsrf = "";
let memberCookie = "";
let memberCsrf = "";
let adminId = "";
let memberId = "";
let taskId = "";

const login = async (email, password) => {
  const res = await request
    .post("/api/user/login")
    .send({ email, password });
  return {
    cookie: res.headers["set-cookie"] || [],
    csrf: extractCsrfToken(res.headers["set-cookie"]),
  };
};

describe("Task-Level Authorization Boundaries", () => {
  beforeAll(async () => {
    await setupTestDB();

    const adminUser = await User.create({
      name: "Admin User",
      email: "admintask@example.com",
      password: "password12345",
      role: "Admin",
      title: "Administrator",
      isAdmin: true,
    });
    adminId = adminUser._id.toString();
    const adminSession = await login("admintask@example.com", "password12345");
    adminCookie = adminSession.cookie;
    adminCsrf = adminSession.csrf;

    const memberUser = await User.create({
      name: "Member User",
      email: "membertask@example.com",
      password: "password12345",
      role: "Developer",
      title: "Developer",
      isAdmin: false,
    });
    memberId = memberUser._id.toString();
    const memberSession = await login("membertask@example.com", "password12345");
    memberCookie = memberSession.cookie;
    memberCsrf = memberSession.csrf;

    const task = await Task.create({
      title: "Test Task",
      team: [adminId, memberId],
      stage: "todo",
      priority: "normal",
      date: new Date(),
      description: "Test description",
      activities: [{ type: "assigned", activity: "Test", by: adminId }],
    });
    taskId = task._id.toString();
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  describe("Task read access", () => {
    it("should allow a team member to read a task they are assigned to", async () => {
      const res = await request
        .get(`/api/task/${taskId}`)
        .set("Cookie", memberCookie)
        .expect(200);

      expect(res.body.status).toBe(true);
      expect(res.body.task._id).toBe(taskId);
    });

    it("should reject a user who is not on the task team from reading the task", async () => {
      await User.create({
        name: "Outsider",
        email: "outsider@example.com",
        password: "password12345",
        role: "Developer",
        title: "Dev",
        isAdmin: false,
      });
      const outsiderSession = await login(
        "outsider@example.com",
        "password12345"
      );

      await request
        .get(`/api/task/${taskId}`)
        .set("Cookie", outsiderSession.cookie)
        .expect(403);
    });

    it("should return 404 for non-existent task", async () => {
      const fakeId = "000000000000000000000000";
      await request
        .get(`/api/task/${fakeId}`)
        .set("Cookie", memberCookie)
        .expect(404);
    });
  });

  describe("Task list access", () => {
    it("should filter tasks by team for non-admin users", async () => {
      const res = await request
        .get("/api/task")
        .set("Cookie", memberCookie)
        .expect(200);

      expect(res.body.status).toBe(true);
      res.body.tasks.forEach((task) => {
        const hasMember = task.team.some(
          (t) => (t._id || t).toString() === memberId
        );
        expect(hasMember).toBe(true);
      });
    });

    it("should return all tasks for admin users", async () => {
      const res = await request
        .get("/api/task")
        .set("Cookie", adminCookie)
        .expect(200);

      expect(res.body.status).toBe(true);
    });
  });

  describe("Task assignment updates", () => {
    it("should preserve assignments and allow an empty team", async () => {
      await request
        .put(`/api/task/update/${taskId}`)
        .set("Cookie", adminCookie)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Test Task",
          date: new Date(),
          team: [memberId],
          stage: "todo",
          priority: "normal",
          assets: [],
          links: "",
          description: "Test description",
        })
        .expect(200);

      let task = await Task.findById(taskId);
      expect(task.team.map((id) => id.toString())).toEqual([memberId]);

      await request
        .put(`/api/task/update/${taskId}`)
        .set("Cookie", adminCookie)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Test Task",
          date: new Date(),
          team: [],
          stage: "todo",
          priority: "normal",
          assets: [],
          links: "",
          description: "Test description",
        })
        .expect(200);

      task = await Task.findById(taskId);
      expect(task.team).toEqual([]);

      task.team = [adminId, memberId];
      await task.save();
    });
  });

  describe("Task stage change authorization", () => {
    it("should allow a team member to change the stage of their task", async () => {
      const res = await request
        .put(`/api/task/change-stage/${taskId}`)
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({ stage: "in progress" })
        .expect(200);

      expect(res.body.status).toBe(true);
    });

    it("should allow admin to change the stage of any task", async () => {
      const res = await request
        .put(`/api/task/change-stage/${taskId}`)
        .set("Cookie", adminCookie)
        .set("X-CSRF-Token", adminCsrf)
        .send({ stage: "completed" })
        .expect(200);

      expect(res.body.status).toBe(true);
    });
  });

  describe("Sub-task status change authorization", () => {
    it("should allow a team member to update sub-task status", async () => {
      await Task.findByIdAndUpdate(taskId, {
        $push: {
          subTasks: { title: "Sub 1", isCompleted: false },
        },
      });

      const task = await Task.findById(taskId);
      const subTaskId = task.subTasks[0]._id.toString();

      const res = await request
        .put(`/api/task/change-status/${taskId}/${subTaskId}`)
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({ status: true })
        .expect(200);

      expect(res.body.status).toBe(true);
    });
  });

  describe("Task activity authorization", () => {
    it("should allow a team member to post activity to their task", async () => {
      const res = await request
        .post(`/api/task/activity/${taskId}`)
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({ type: "commented", activity: "Test comment" })
        .expect(200);

      expect(res.body.status).toBe(true);
    });
  });

  it("rejects outsider task mutations even with a valid CSRF token", async () => {
    const outsider = await User.create({ name: "Mutation Outsider", email: "mutation-outsider@example.com",
      password: "password12345", role: "Developer", title: "Dev" });
    const session = await login(outsider.email, "password12345");
    const task = await Task.findById(taskId);
    const subTaskId = task.subTasks[0]._id;
    const mutations = [
      ["put", `/api/task/change-stage/${taskId}`, { stage: "todo" }],
      ["put", `/api/task/change-status/${taskId}/${subTaskId}`, { status: false }],
      ["post", `/api/task/activity/${taskId}`, { type: "commented", activity: "Unauthorized" }],
    ];
    for (const [method, path, body] of mutations) {
      await request[method](path).set("Cookie", session.cookie)
        .set("X-CSRF-Token", session.csrf).send(body).expect(403);
    }
    const updated = await Task.findById(taskId);
    expect(updated.stage).toBe(task.stage);
    expect(updated.subTasks[0].isCompleted).toBe(task.subTasks[0].isCompleted);
    expect(updated.activities).toHaveLength(task.activities.length);
  });

  describe("Dashboard statistics access", () => {
    it("should return empty users list in dashboard for non-admin", async () => {
      const res = await request
        .get("/api/task/dashboard")
        .set("Cookie", memberCookie)
        .expect(200);

      expect(res.body.status).toBe(true);
      expect(res.body.users).toEqual([]);
    });

    it("should return all stats and users for admin", async () => {
      const res = await request
        .get("/api/task/dashboard")
        .set("Cookie", adminCookie)
        .expect(200);

      expect(res.body.status).toBe(true);
      expect(Array.isArray(res.body.users)).toBe(true);
    });
  });
});

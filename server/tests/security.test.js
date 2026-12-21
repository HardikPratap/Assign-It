import supertest from "supertest";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";
import Task from "../models/taskModel.js";
import RateLimit from "../models/rateLimitModel.js";

const request = supertest(app);

describe("Security - Error Disclosures & Credential Logging", () => {
  let admin;
  let member;
  let cookies;
  let csrf;
  beforeAll(async () => {
    await setupTestDB();
    admin = await User.create({ name: "Audit Admin", title: "Admin", role: "Admin",
      email: "audit-admin@example.test", password: "password12345", isAdmin: true });
    member = await User.create({ name: "Audit Member", title: "Dev", role: "Dev",
      email: "audit-member@example.test", password: "password12345" });
    const login = await request.post("/api/user/login")
      .send({ email: admin.email, password: "password12345" }).expect(200);
    cookies = login.headers["set-cookie"];
    csrf = cookies.find(value => value.startsWith("csrf_token=")).split(";")[0].slice("csrf_token=".length);
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  describe("Error responses", () => {
    it("should not include stack traces in error responses", async () => {
      const res = await request
        .get("/api/task/invalid-id")
        .set("Cookie", cookies)
        .expect(400);

      expect(res.body.stack).toBeUndefined();
      expect(res.body.message).toBe("Invalid id.");
    });

    it("should return generic message for invalid ObjectId", async () => {
      const res = await request
        .delete("/api/user/invalid-id")
        .set("Cookie", cookies)
        .set("X-CSRF-Token", csrf)
        .expect(400)
        .expect(({ body }) => expect(body.message).toBe("Invalid id."));
    });
  });

  it.each(["https://unapproved.example", "null"])("rejects auth forms from %s before processing", async (origin) => {
    const before = await RateLimit.countDocuments();
    const login = await request.post("/api/user/login").set("Origin", origin).type("form")
      .send({ email: member.email, password: "password12345" }).expect(403);
    expect(login.headers["set-cookie"]).toBeUndefined();
    expect(login.headers["access-control-allow-origin"]).toBeUndefined();
    const email = "forged@example.test";
    const register = await request.post("/api/user/register").set("Origin", origin).type("form")
      .send({ name: "Forged", title: "Dev", role: "Dev", email, password: "password12345" }).expect(403);
    expect(register.headers["set-cookie"]).toBeUndefined();
    expect(await User.exists({ email })).toBeNull();
    expect(await RateLimit.countDocuments()).toBe(before);
  });

  it("accepts the signup payload from the approved frontend and establishes a session", async () => {
    const agent = supertest.agent(app);
    const input = { name: "New Signup", role: "Dev", title: "Designer",
      email: "new-signup@example.test", password: "password12345" };
    const response = await agent.post("/api/user/register").set("Origin", "http://localhost:3000")
      .send(input).expect(201);
    expect(response.body).toMatchObject({ name: input.name, title: input.title, isAdmin: false });
    expect(response.body.password).toBeUndefined();
    await agent.get("/api/user/notifications").expect(200);
  });

  it("excludes password hashes from all user list and dashboard projections", async () => {
    for (const path of ["/api/user/get-team", "/api/user/get-status", "/api/task/dashboard"]) {
      const response = await request.get(path).set("Cookie", cookies);
      expect(response.status).toBeLessThan(300);
      const users = path.endsWith("dashboard") ? response.body.users : response.body;
      expect(users).toEqual(expect.arrayContaining([expect.objectContaining({ name: admin.name })]));
      for (const user of users) expect(user.password).toBeUndefined();
    }
    const persisted = await User.findById(admin._id);
    expect(await persisted.matchPassword("password12345")).toBe(true);
  });

  it("rejects missing CSRF on every authenticated mutation route", async () => {
    const task = await Task.create({ title: "Audit task", team: [member._id],
      subTasks: [{ title: "Subtask" }] });
    const id = task._id;
    const mutations = [
      ["post", "/api/user/logout"], ["put", "/api/user/profile"],
      ["put", "/api/user/read-noti"], ["put", "/api/user/change-password"],
      ["put", `/api/user/${member._id}`], ["delete", `/api/user/${member._id}`],
      ["post", "/api/task/create"], ["post", `/api/task/duplicate/${id}`],
      ["post", `/api/task/activity/${id}`], ["put", `/api/task/create-subtask/${id}`],
      ["put", `/api/task/update/${id}`], ["put", `/api/task/change-stage/${id}`],
      ["put", `/api/task/change-status/${id}/${task.subTasks[0]._id}`],
      ["put", `/api/task/${id}`], ["delete", `/api/task/delete-restore/${id}?actionType=delete`],
    ];
    for (const [method, path] of mutations) {
      const res = await request[method](path).set("Cookie", cookies).send({}).expect(403);
      expect(res.body.message).toBe("CSRF token missing or invalid.");
    }
  });

  it("provisions member accounts with a single-use expiring setup token", async () => {
    const provision = await request.post("/api/user/register")
      .set("Cookie", cookies)
      .set("Origin", "http://localhost:3000")
      .send({
        name: "Provisioned Member",
        email: "provisioned@example.test",
        role: "Developer",
        title: "Engineer",
      })
      .expect(201);

    expect(provision.body.password).toBeUndefined();
    expect(provision.body.passwordSetupToken).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(provision.body.passwordSetupExpires).toBeDefined();

    await request.post("/api/user/login")
      .set("Origin", "http://localhost:3000")
      .send({ email: "provisioned@example.test", password: "unused-random-password" })
      .expect(403);

    await request.post("/api/user/setup-password")
      .set("Origin", "http://localhost:3000")
      .send({ token: provision.body.passwordSetupToken, password: "SecureSetup123!" })
      .expect(200);

    await request.post("/api/user/login")
      .set("Origin", "http://localhost:3000")
      .send({ email: "provisioned@example.test", password: "SecureSetup123!" })
      .expect(200);

    await request.post("/api/user/setup-password")
      .set("Origin", "http://localhost:3000")
      .send({ token: provision.body.passwordSetupToken, password: "AnotherSetup123!" })
      .expect(400);
  });

  it("rejects unauthorized registration fields and malformed task ids", async () => {
    await request.post("/api/user/register")
      .set("Origin", "http://localhost:3000")
      .send({
        name: "Rejected", email: "rejected-fields@example.test",
        role: "Dev", title: "Dev", password: "password12345",
        isAdmin: true,
      })
      .expect(400);

    await request.get("/api/task/not-an-object-id")
      .set("Cookie", cookies)
      .expect(400);

    const response = await request.get("/")
      .set("Origin", "http://localhost:3000")
      .expect(200);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  describe("Login - no credential logging in response", () => {
    beforeEach(async () => {
      await User.create({
        name: "Sec User",
        email: "sec@example.com",
        password: "secret123",
        role: "Developer",
        title: "Dev",
        isAdmin: false,
      });
    });

    it("should not echo back the password in any response field", async () => {
      const res = await request
        .post("/api/user/login")
        .send({ email: "sec@example.com", password: "secret123" })
        .expect(200);

      const responseString = JSON.stringify(res.body);
      expect(responseString).not.toContain("secret123");
      expect(responseString).not.toContain("password");
    });
  });
});

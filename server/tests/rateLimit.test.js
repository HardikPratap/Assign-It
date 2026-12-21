import supertest from "supertest";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";
import RateLimit from "../models/rateLimitModel.js";

const request = supertest(app);

describe("Rate limiting", () => {
  beforeAll(async () => {
    await setupTestDB();
  });

  afterAll(async () => {
    await teardownTestDB();
  });
  beforeEach(async () => { await RateLimit.deleteMany({}); });

  it("limits password-change attempts to five per window", async () => {
    const user = await User.create({ name: "Password Test", title: "Dev", role: "Dev",
      email: "password-rate@example.test", password: "password12345" });
    const agent = supertest.agent(app);
    await agent.post("/api/user/login").send({ email: user.email, password: "password12345" }).expect(200);
    const token = (await agent.get("/api/user/csrf").expect(200)).body.csrfToken;
    for (let i = 0; i < 6; i++) {
      await agent.put("/api/user/change-password").set("X-CSRF-Token", token)
        .send({ currentPassword: "incorrect", password: "newPassword123" }).expect(i < 5 ? 401 : 429);
    }
    expect(await (await User.findById(user._id)).matchPassword("password12345")).toBe(true);
  });

  describe("Login rate limit", () => {
    it("should allow up to 10 attempts then return 429", async () => {
      const max = 10;

      for (let i = 0; i < max; i++) {
        const res = await request
          .post("/api/user/login")
          .send({ email: "ratelimit@example.com", password: "wrong" });
        expect(res.status).not.toBe(429);
      }

      const res = await request
        .post("/api/user/login")
        .send({ email: "ratelimit@example.com", password: "wrong" });

      expect(res.status).toBe(429);
      expect(res.body.status).toBe(false);
      expect(res.body.message).toContain("Too many login attempts");
    });
  });

  describe("Registration rate limit", () => {
    it("should allow up to 5 attempts then return 429", async () => {
      const max = 5;

      for (let i = 0; i < max; i++) {
        const res = await request.post("/api/user/register").send({
          name: `User ${i}`,
          email: `ratereg${i}@example.com`,
          password: "password12345",
          role: "Developer",
          title: "Dev",
        });
        expect(res.status).not.toBe(429);
      }

      const res = await request.post("/api/user/register").send({
        name: "Blocked User",
        email: "ratereg_blocked@example.com",
        password: "password12345",
        role: "Developer",
        title: "Dev",
      });

      expect(res.status).toBe(429);
      expect(res.body.status).toBe(false);
      expect(res.body.message).toContain("Too many registration attempts");
    });
  });
});

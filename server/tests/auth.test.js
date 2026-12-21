import supertest from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";
import RateLimit from "../models/rateLimitModel.js";

const request = supertest(app);

describe("Auth Security Boundaries", () => {
  beforeAll(async () => {
    await setupTestDB();
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await RateLimit.deleteMany({});
  });

  describe("Registration - session handling", () => {
    it("should preserve the admin session when adding a team member", async () => {
      const admin = await User.create({
        name: "Team Admin",
        email: "teamadmin@example.com",
        password: "password12345",
        role: "Admin",
        title: "Administrator",
        isAdmin: true,
      });
      const agent = supertest.agent(app);

      await agent
        .post("/api/user/login")
        .send({ email: admin.email, password: "password12345" })
        .expect(200);

      const res = await agent
        .post("/api/user/register")
        .send({
          name: "New Team Member",
          email: "newmember@example.com",
          role: "Developer",
          title: "Dev",
        })
        .expect(201);
      expect(res.body.password).toBeUndefined();
      expect(res.body.passwordSetupToken).toBeDefined();

      // A CSRF cookie is issued, but no new session token (admin session preserved).
      const setCookie = res.headers["set-cookie"] || [];
      expect(setCookie.some((c) => c.startsWith("csrf_token="))).toBe(true);
      expect(setCookie.some((c) => c.startsWith("token="))).toBe(false);

      expect(res.body.isAdmin).toBe(false);
      expect(res.body.password).toBeUndefined();

      const team = await agent.get("/api/user/get-team").expect(201);
      expect(team.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ _id: res.body._id }),
        ])
      );
    });

    it("should sign in a new user registering without a session", async () => {
      const agent = supertest.agent(app);
      const res = await agent
        .post("/api/user/register")
        .send({
          name: "New Signup",
          email: "newsignup@example.com",
          password: "password12345",
          role: "Developer",
          title: "Dev",
        })
        .expect(201);

      const setCookie = res.headers["set-cookie"] || [];
      expect(setCookie.some((c) => c.startsWith("token="))).toBe(true);
      expect(setCookie.some((c) => c.startsWith("csrf_token="))).toBe(true);

      await agent.get("/api/user/notifications").expect(200);
    });

    it.each(["expired", "invalid signature", "deleted account", "invalid subject"])(
      "replaces a stale session cookie during signup (%s)", async (kind) => {
        const previousUser = await User.create({
          name: "Previous User", email: `old-${kind.replaceAll(" ", "-")}@example.test`,
          password: "password12345", role: "Developer", title: "Dev",
        });
        const userId = kind === "invalid subject" ? "not-an-object-id" : previousUser.id;
        const stale = jwt.sign({ userId },
          kind === "invalid signature" ? "different-test-secret" : process.env.JWT_SECRET,
          { expiresIn: kind === "expired" ? -1 : 3600 });
        if (kind === "deleted account") await User.findByIdAndDelete(previousUser.id);

        const res = await request.post("/api/user/register")
          .set("Cookie", `token=${stale}`)
          .send({ name: "New User", email: `new-${kind.replaceAll(" ", "-")}@example.test`,
            password: "password12345", role: "Developer", title: "Dev" })
          .expect(201);

        const session = res.headers["set-cookie"].find(cookie => cookie.startsWith("token="));
        expect(session).toBeDefined();
        const token = session.split(";")[0].slice("token=".length);
        expect(jwt.verify(token, process.env.JWT_SECRET).userId).toBe(res.body._id);
        expect(token).not.toBe(stale);
        await request.get("/api/user/notifications").set("Cookie", `token=${token}`).expect(200);
      }
    );
  });

  describe("Registration - self-assigned admin prevention", () => {
    it("should not allow self-assigned admin via registration body", async () => {
      const res = await request
        .post("/api/user/register")
        .send({
          name: "Test User",
          email: "regtest@example.com",
          password: "password12345",
          role: "Developer",
          title: "Dev",
          isAdmin: true,
        })
        .expect(400);

      expect(await User.findOne({ email: "regtest@example.com" })).toBeNull();
    });

    it("should register a normal user without isAdmin field", async () => {
      const res = await request
        .post("/api/user/register")
        .send({
          name: "Normal User",
          email: "regnormal@example.com",
          password: "password12345",
          role: "Developer",
          title: "Dev",
        })
        .expect(201);

      expect(res.body.isAdmin).toBe(false);

      const user = await User.findOne({ email: "regnormal@example.com" });
      expect(user.isAdmin).toBe(false);
    });

    it("should not return password in registration response", async () => {
      const res = await request
        .post("/api/user/register")
        .send({
          name: "No Pass User",
          email: "regnopass@example.com",
          password: "password12345",
          role: "Developer",
          title: "Dev",
        })
        .expect(201);

      expect(res.body.password).toBeUndefined();
    });
  });

  describe("Login - credential logging prevention", () => {
    beforeEach(async () => {
      await User.deleteMany({ email: "login@example.com" });
      await User.create({
        name: "Login User",
        email: "login@example.com",
        password: "password12345",
        role: "Developer",
        title: "Dev",
        isAdmin: false,
      });
    });

    it("should not return password in login response", async () => {
      const res = await request
        .post("/api/user/login")
        .send({ email: "login@example.com", password: "password12345" })
        .expect(200);

      expect(res.body.password).toBeUndefined();
      expect(res.body.isAdmin).toBe(false);
    });

    it("should reject invalid credentials without revealing which field is wrong", async () => {
      const res = await request
        .post("/api/user/login")
        .send({ email: "login@example.com", password: "wrongpassword" })
        .expect(401);

      expect(res.body.message).toBe("Invalid email or password.");
    });

    it("should reject unknown email with same generic message", async () => {
      const res = await request
        .post("/api/user/login")
        .send({ email: "unknown@example.com", password: "password12345" })
        .expect(401);

      expect(res.body.message).toBe("Invalid email or password.");
    });
  });
});

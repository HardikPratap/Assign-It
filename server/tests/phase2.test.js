import supertest from "supertest";
import jwt from "jsonwebtoken";
import { execFileSync } from "node:child_process";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";

const request = supertest(app);

const parseCsrfToken = (setCookieHeader) => {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader];
  const csrf = cookies.find((c) => c.startsWith("csrf_token="));
  return csrf ? csrf.split(";")[0].split("=")[1] : null;
};

describe("Phase 2 Security Remediation", () => {
  let agent;
  let memberId;
  let csrfToken;

  beforeAll(async () => {
    await setupTestDB();
    agent = supertest.agent(app);

    const user = await User.create({
      name: "Member",
      email: "member@example.com",
      password: "password12345",
      role: "Developer",
      title: "Developer",
      isAdmin: false,
    });
    memberId = user._id.toString();

    // Establish a session and capture the CSRF token for later tests.
    const res = await agent
      .post("/api/user/login")
      .send({ email: "member@example.com", password: "password12345" })
      .expect(200);
    csrfToken = parseCsrfToken(res.headers["set-cookie"]);
    expect(csrfToken).toBeDefined();
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  describe("Session lifetime alignment", () => {
    it("uses secure cookies with the same 24-hour lifetime in production", () => {
      const script = `
        import jwt from 'jsonwebtoken';
        import { createJWT, setCsrfCookie } from './utils/index.js';
        const cookies = {};
        const res = { cookie(name, value, options) { cookies[name] = { value, options }; } };
        createJWT(res, 'test-user');
        setCsrfCookie(res);
        const payload = jwt.decode(cookies.token.value);
        console.log(JSON.stringify({ ttl: payload.exp - payload.iat,
          session: cookies.token.options, csrf: cookies.csrf_token.options }));
      `;
      const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, NODE_ENV: "production", JWT_SECRET: "test-only-production-cookie-secret" },
        encoding: "utf8",
      });
      const { ttl, session, csrf } = JSON.parse(output);
      expect(ttl).toBe(86400);
      expect(session).toMatchObject({ secure: true, httpOnly: true, sameSite: "None", maxAge: 86400000 });
      expect(csrf).toMatchObject({ secure: true, sameSite: "None", maxAge: 86400000 });
    });
    it("should issue a token and cookie that both expire in 24h", async () => {
      const res = await agent
        .post("/api/user/login")
        .send({ email: "member@example.com", password: "password12345" })
        .expect(200);

      expect(res.body.password).toBeUndefined();

      const setCookie = res.headers["set-cookie"] || [];
      const tokenCookie = setCookie.find((c) => c.startsWith("token="));
      const csrfCookie = setCookie.find((c) => c.startsWith("csrf_token="));

      expect(tokenCookie).toBeDefined();
      expect(csrfCookie).toBeDefined();

      // maxAge is expressed in seconds (86400 = 24h) in the Set-Cookie header.
      expect(tokenCookie).toContain("Max-Age=86400");
      expect(csrfCookie).toContain("Max-Age=86400");
      const payload = jwt.verify(tokenCookie.split(";")[0].slice("token=".length), process.env.JWT_SECRET);
      expect(payload.exp - payload.iat).toBe(86400);

      csrfToken = parseCsrfToken(setCookie);
    });
  });

  describe("CSRF protection", () => {
    it("should reject a state-changing request without a CSRF token", async () => {
      await agent
        .put("/api/user/profile")
        .send({ _id: memberId, name: "Hacked" })
        .expect(403);
    });

    it("should reject a state-changing request with an invalid CSRF token", async () => {
      await agent
        .put("/api/user/profile")
        .set("X-CSRF-Token", "invalid-token")
        .send({ _id: memberId, name: "Hacked" })
        .expect(403);
    });

    it("should allow a state-changing request with a valid CSRF token", async () => {
      const res = await agent
        .put("/api/user/profile")
        .set("X-CSRF-Token", csrfToken)
        .send({ _id: memberId, name: "Updated Member" })
        .expect(201);

      expect(res.body.status).toBe(true);
    });

    it("should not require CSRF on safe GET methods", async () => {
      await agent.get("/api/user/notifications").expect(200);
    });
  });

  describe("Expired session rejection", () => {
    it("should reject a request with an expired JWT", async () => {
      const expiredToken = jwt.sign(
        { userId: memberId },
        process.env.JWT_SECRET,
        { expiresIn: -1 }
      );

      await request
        .get("/api/task")
        .set("Cookie", `token=${expiredToken}`)
        .expect(401);
    });

    it("should reject a request with no session cookie", async () => {
      await request.get("/api/task").expect(401);
    });
  });

  describe("Current password verification", () => {
    it("should reject a password change with an incorrect current password", async () => {
      const res = await agent
        .put("/api/user/change-password")
        .set("X-CSRF-Token", csrfToken)
        .send({
          currentPassword: "wrongcurrent",
          password: "newPassword123",
        })
        .expect(401);

      expect(res.body.message).toBe("Current password is incorrect.");
    });

    it("should reject a password change missing currentPassword", async () => {
      await agent
        .put("/api/user/change-password")
        .set("X-CSRF-Token", csrfToken)
        .send({ password: "newPassword123" })
        .expect(400);
    });

    it("should allow a password change with the correct current password", async () => {
      await agent
        .put("/api/user/change-password")
        .set("X-CSRF-Token", csrfToken)
        .send({
          currentPassword: "password12345",
          password: "newPassword123",
        })
        .expect(201);
    });

    it("should allow login with the new password afterward", async () => {
      const res = await agent
        .post("/api/user/login")
        .send({ email: "member@example.com", password: "newPassword123" })
        .expect(200);

      expect(res.body.password).toBeUndefined();
    });
  });

  describe("CORS allowlist", () => {
    it("should not reflect a disallowed origin", async () => {
      const res = await request.get("/").set("Origin", "http://evil.com").expect(403);

      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("should reflect an allowed origin", async () => {
      const res = await request
        .get("/")
        .set("Origin", "http://localhost:5173")
        .expect(200);

      expect(res.headers["access-control-allow-origin"]).toBe(
        "http://localhost:5173"
      );
    });

    it("allows credentialed preflight from the configured Vite development port", async () => {
      const res = await request.options("/api/user/profile")
        .set("Origin", "http://localhost:3000")
        .set("Access-Control-Request-Method", "PUT")
        .set("Access-Control-Request-Headers", "content-type,x-csrf-token")
        .expect(204);
      expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
      expect(res.headers["access-control-allow-credentials"]).toBe("true");
      expect(res.headers["access-control-allow-headers"].toLowerCase()).toContain("x-csrf-token");
    });
  });
});

import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import supertest from "supertest";
import { app } from "../index.js";
import User from "../models/userModel.js";
import RateLimit from "../models/rateLimitModel.js";
import { rateLimiter } from "../middlewares/rateLimiter.js";
import { resolveTrustProxy } from "../utils/proxy.js";
import { withCsrf } from "../../client/src/redux/csrfBaseQuery.js";
import { setupTestDB, teardownTestDB } from "./setup.js";

describe("Review regressions", () => {
  let databaseUri;
  beforeAll(async () => { databaseUri = await setupTestDB(); });
  afterAll(teardownTestDB);

  it("requires authentication and disables caching on token delivery", async () => {
    await supertest(app).get("/api/user/csrf").expect(401);
    await User.create({
      name: "Cross-domain user", email: "crossdomain@example.com",
      password: "password12345", title: "Developer", role: "Developer",
    });
    const agent = supertest.agent(app);
    const login = await agent.post("/api/user/login")
      .send({ email: "crossdomain@example.com", password: "password12345" })
      .expect(200);
    const sessionCookie = login.headers["set-cookie"]
      .find((cookie) => cookie.startsWith("token=")).split(";")[0];

    // An existing session without a CSRF cookie can bootstrap one after deploy.
    const bootstrap = await supertest(app).get("/api/user/csrf")
      .set("Cookie", sessionCookie).expect(200);
    expect(bootstrap.headers["cache-control"]).toBe("no-store");
    expect(bootstrap.headers["set-cookie"][0]).toContain(
      `csrf_token=${bootstrap.body.csrfToken}`
    );

    // The frontend has no document.cookie access to the API domain. Exercise
    // its actual wrapper using only readable JSON responses and the cookie jar.
    const rawQuery = async (args) => {
      const options = typeof args === "string" ? { url: args } : args;
      let request = agent[(options.method || "GET").toLowerCase()](
        `/api${options.url}`
      ).set("Origin", "http://localhost:5173");
      if (options.headers) {
        new Headers(options.headers).forEach((value, key) => {
          request = request.set(key, value);
        });
      }
      if (options.body) request = request.send(options.body);
      const res = await request;
      expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
      return res.status < 400 ? { data: res.body } : { error: { status: res.status } };
    };
    const query = withCsrf(rawQuery);
    const result = await query({
      url: "/user/profile", method: "PUT",
      body: { _id: login.body._id, name: "Updated across domains" },
    });
    expect(result.data.user.name).toBe("Updated across domains");

    // Registration rotates the cookie; the next write must fetch its new value.
    await supertest(app).post("/api/user/register").set("Origin", "http://localhost:5173").send({
      name: "Team member", email: "crossdomain-member@example.com",
      password: "password12345", title: "Developer", role: "Developer",
    }).expect(201);
    expect((await query({ url: "/user/logout", method: "POST" })).error).toBeUndefined();
  });

  it("forwards token-fetch failures without sending the mutation", async () => {
    const raw = jest.fn().mockResolvedValue({ error: { status: 401 } });
    const result = await withCsrf(raw)({ url: "/task/create", method: "POST" });
    expect(result.error.status).toBe(401);
    expect(raw).toHaveBeenCalledTimes(1);
  });

  it("completes logout when the browser session is already missing", async () => {
    const raw = jest.fn(async (url) => {
      const res = await supertest(app).get(`/api${url}`);
      return { error: { status: res.status, data: res.body } };
    });
    const result = await withCsrf(raw)({ url: "/user/logout", method: "POST" });
    expect(result.error).toBeUndefined();
    expect(result.data.message).toBe("Already logged out.");
    // No write is needed when the authenticated bootstrap confirms no session.
    expect(raw).toHaveBeenCalledTimes(1);
    expect(raw.mock.calls[0][0]).toBe("/user/csrf");
  });

  it("completes logout if the session expires after fetching the CSRF token", async () => {
    const raw = jest.fn()
      .mockResolvedValueOnce({ data: { csrfToken: "session-token" } })
      .mockResolvedValueOnce({ error: { status: 401 } });
    const result = await withCsrf(raw)({ url: "/user/logout", method: "POST" });
    expect(result.error).toBeUndefined();
    expect(result.data.message).toBe("Already logged out.");
    expect(raw).toHaveBeenCalledTimes(2);
    expect(raw.mock.calls[1][0].headers.get("X-CSRF-Token")).toBe("session-token");
  });

  it.each([403, 500, "FETCH_ERROR"])("keeps logout failures visible for %s", async (status) => {
    const raw = jest.fn().mockResolvedValue({ error: { status } });
    const result = await withCsrf(raw)({ url: "/user/logout", method: "POST" });
    expect(result.error.status).toBe(status);
  });

  it.each(["/user/login", "/user/register"])("does not bootstrap before %s", async (url) => {
    const raw = jest.fn().mockResolvedValue({ data: {} });
    await withCsrf(raw)({ url, method: "POST" });
    expect(raw).toHaveBeenCalledTimes(1);
    expect(raw.mock.calls[0][0].url).toBe(url);
  });

  it("counts concurrent requests once in a single window", async () => {
    const testApp = express();
    testApp.get("/", rateLimiter({ windowMs: 3600000, max: 10,
      message: "limited", keyGenerator: () => "concurrency" }),
    (req, res) => res.sendStatus(200));
    const responses = await Promise.all(Array.from({ length: 30 }, () =>
      supertest(testApp).get("/")
    ));
    expect(responses.filter((res) => res.status === 200)).toHaveLength(10);
    expect(responses.filter((res) => res.status === 429)).toHaveLength(20);
    const counters = await RateLimit.find({ key: "concurrency" });
    expect(counters).toHaveLength(1);
    expect(counters[0].count).toBe(30);
  });

  it("shares one atomic counter across separate Node processes", async () => {
    const worker = `
      import mongoose from "mongoose";
      import { rateLimiter } from "./middlewares/rateLimiter.js";
      await mongoose.connect(process.env.AUDIT_DB_URI);
      try {
        const limit = rateLimiter({ windowMs: 3600000, max: 10,
          message: "limited", keyGenerator: () => "shared-processes" });
        let allowed = 0, limited = 0;
        await Promise.all(Array.from({ length: 8 }, () => new Promise((resolve, reject) => {
          limit({}, { status() { return this; }, json() { limited++; resolve(); } },
            error => { if (error) reject(error); else { allowed++; resolve(); } });
        })));
        console.log(JSON.stringify({ allowed, limited }));
      } finally { await mongoose.disconnect(); }
    `;
    const run = promisify(execFile);
    const results = await Promise.all(Array.from({length: 2}, () =>
      run(process.execPath, ["--input-type=module", "-e", worker], {
        env: { ...process.env, AUDIT_DB_URI: databaseUri },
      })
    ));
    const counts = results.map(result => JSON.parse(result.stdout.trim()));
    expect(counts.reduce((total, count) => total + count.allowed, 0)).toBe(10);
    expect(counts.reduce((total, count) => total + count.limited, 0)).toBe(6);
    expect(await RateLimit.countDocuments({ key: "shared-processes" })).toBe(1);
  });

  it("starts a new window while the expired counter awaits TTL cleanup", async () => {
    const testApp = express();
    testApp.get("/", rateLimiter({ windowMs: 1000, max: 1,
      message: "limited", keyGenerator: () => "rollover" }),
    (req, res) => res.sendStatus(200));
    const now = jest.spyOn(Date, "now");
    const start = Math.floor(new Date().getTime() / 1000) * 1000;
    try {
      now.mockReturnValue(start);
      await supertest(testApp).get("/").expect(200);
      await supertest(testApp).get("/").expect(429);
      now.mockReturnValue(start + 1000);
      await supertest(testApp).get("/").expect(200);
      expect(await RateLimit.countDocuments({ key: "rollover" })).toBe(2);
    } finally {
      now.mockRestore();
    }
  });

  it("isolates clients behind a trusted proxy and ignores untrusted headers", async () => {
    const testApp = express();
    testApp.set("trust proxy", resolveTrustProxy({ VERCEL: "1" }));
    testApp.get("/", rateLimiter({ windowMs: 3600000, max: 1,
      message: "limited", keyGenerator: (req) => `proxy:${req.ip}` }),
    (req, res) => res.json({ ip: req.ip }));
    await supertest(testApp).get("/").set("X-Forwarded-For", "192.0.2.1").expect(200);
    await supertest(testApp).get("/").set("X-Forwarded-For", "192.0.2.1").expect(429);
    const other = await supertest(testApp).get("/")
      .set("X-Forwarded-For", "192.0.2.99, 192.0.2.2").expect(200);
    expect(other.body.ip).toBe("192.0.2.2");
    expect(resolveTrustProxy({})).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY: "2" })).toBe(2);
    expect(resolveTrustProxy({ VERCEL: "1", TRUST_PROXY: "false" })).toBe(false);
    testApp.set("trust proxy", resolveTrustProxy({}));
    const direct = await supertest(testApp).get("/")
      .set("X-Forwarded-For", "192.0.2.3").expect(200);
    expect(direct.body.ip).not.toBe("192.0.2.3");
  });
});

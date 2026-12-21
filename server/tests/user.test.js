import supertest from "supertest";
import { app } from "../index.js";
import { setupTestDB, teardownTestDB } from "./setup.js";
import User from "../models/userModel.js";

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

const login = async (email, password) => {
  const res = await request
    .post("/api/user/login")
    .send({ email, password });
  return {
    cookie: res.headers["set-cookie"] || [],
    csrf: extractCsrfToken(res.headers["set-cookie"]),
  };
};

describe("User Profile & Role Security Boundaries", () => {
  beforeAll(async () => {
    await setupTestDB();

    const adminUser = await User.create({
      name: "Admin User",
      email: "admin@example.com",
      password: "password12345",
      role: "Admin",
      title: "Administrator",
      isAdmin: true,
    });
    adminId = adminUser._id.toString();
    const adminSession = await login("admin@example.com", "password12345");
    adminCookie = adminSession.cookie;
    adminCsrf = adminSession.csrf;

    const memberUser = await User.create({
      name: "Member User",
      email: "member@example.com",
      password: "password12345",
      role: "Developer",
      title: "Developer",
      isAdmin: false,
    });
    memberId = memberUser._id.toString();
    const memberSession = await login("member@example.com", "password12345");
    memberCookie = memberSession.cookie;
    memberCsrf = memberSession.csrf;
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  describe("Profile update - role modification prevention", () => {
    it("should not allow a member to change their own role via profile", async () => {
      const res = await request
        .put("/api/user/profile")
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({
          _id: memberId,
          name: "Member User",
          title: "Senior Developer",
          role: "Admin",
        })
        .expect(400);

      const user = await User.findById(memberId);
      expect(user.role).toBe("Developer");
    });

    it("should not allow a member to update another user's profile", async () => {
      await request
        .put("/api/user/profile")
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({
          _id: adminId,
          name: "Hacked Admin",
          title: "Hacker",
        })
        .expect(403);
    });

    it("should allow a member to update their own name and title", async () => {
      const res = await request
        .put("/api/user/profile")
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({
          _id: memberId,
          name: "Updated Member",
          title: "Senior Developer",
        })
        .expect(201);

      const user = await User.findById(memberId);
      expect(user.name).toBe("Updated Member");
      expect(user.title).toBe("Senior Developer");
    });

    it("should not return password in profile response", async () => {
      const res = await request
        .put("/api/user/profile")
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({
          _id: memberId,
          name: "Updated Member",
          title: "Senior Developer",
        })
        .expect(201);

      expect(res.body.user.password).toBeUndefined();
    });
  });

  describe("Admin routes - isActive and delete", () => {
    it("should allow admin to activate/deactivate a user", async () => {
      const res = await request
        .put(`/api/user/${memberId}`)
        .set("Cookie", adminCookie)
        .set("X-CSRF-Token", adminCsrf)
        .send({ isActive: false })
        .expect(201);

      const user = await User.findById(memberId);
      expect(user.isActive).toBe(false);
    });

    it("should not allow a member to activate/deactivate users", async () => {
      await request
        .put(`/api/user/${adminId}`)
        .set("Cookie", memberCookie)
        .set("X-CSRF-Token", memberCsrf)
        .send({ isActive: false })
        .expect(401);
    });

    it("should allow admin to delete a user", async () => {
      await request
        .delete(`/api/user/${memberId}`)
        .set("Cookie", adminCookie)
        .set("X-CSRF-Token", adminCsrf)
        .expect(200);
    });
  });
});

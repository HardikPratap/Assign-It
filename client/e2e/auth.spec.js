import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { setupTestDB, teardownTestDB } from "../../server/tests/setup.js";

let backend;
let frontend;
let apiOrigin;
let databaseReady = false;
const frontendOrigin = "http://localhost:3000";

test.beforeAll(async () => {
  process.env.NODE_ENV = "production";
  process.env.JWT_SECRET = "isolated-browser-test-secret-not-for-deployment";
  process.env.ALLOWED_ORIGINS = frontendOrigin;
  process.env.VITE_APP_ENABLE_UPLOADS = "false";
  delete process.env.VITE_APP_FIREBASE_API_KEY;
  delete process.env.VITE_APP_FIREBASE_AUTH_DOMAIN;
  delete process.env.VITE_APP_FIREBASE_PROJECT_ID;
  delete process.env.VITE_APP_FIREBASE_STORAGE_BUCKET;
  delete process.env.VITE_APP_FIREBASE_MESSAGING_SENDER_ID;
  delete process.env.VITE_APP_FIREBASE_APP_ID;
  process.env.MONGOMS_DOWNLOAD_DIR ||= fileURLToPath(new URL(
    "../../server/node_modules/.cache/mongodb-memory-server/", import.meta.url
  ));
  process.env.MONGODB_URI = await setupTestDB();
  databaseReady = true;
  const { app } = await import("../../server/index.js");
  await new Promise((resolve, reject) => {
    backend = app.listen(0, "127.0.0.1", resolve).on("error", reject);
  });
  // Different loopback hosts are different sites, while still considered
  // trustworthy by the browser for Secure cookies. This exercises production
  // SameSite=None behavior instead of same-site localhost port differences.
  apiOrigin = `http://127.0.0.1:${backend.address().port}`;
  process.env.VITE_APP_BASE_URL = apiOrigin;
  // Run Vite in a child process so its watch and signal handlers cannot keep
  // the Playwright worker alive after the test completes.
  frontend = spawn(process.execPath, [
    fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)),
    "--host", "localhost", "--port", "3000", "--strictPort",
  ], { stdio: "inherit", env: { ...process.env, NODE_ENV: "development" } });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (frontend.exitCode !== null) throw new Error("Vite exited before startup");
    if (await fetch(frontendOrigin).then(res => res.ok).catch(() => false)) return;
    await delay(200);
  }
  throw new Error("Vite did not start");
});

test.afterAll(async () => {
  try {
    if (frontend && frontend.exitCode === null && frontend.signalCode === null) {
      const exited = once(frontend, "exit");
      frontend.kill();
      await exited;
    }
    if (backend?.listening) {
      const closed = new Promise(resolve => backend.close(resolve));
      backend.closeAllConnections();
      await closed;
    }
  } finally {
    if (databaseReady) await teardownTestDB();
  }
});

test("signup, login, password change and expired logout preserve authentication state", async ({ page, context }) => {
  const email = "browser-auth@example.test";
  const initialPassword = "BrowserPassword123!";
  const newPassword = "NewBrowserPassword456!";
  const credentialLogs = [];
  page.on("console", async message => {
    for (const arg of message.args()) {
      const value = await arg.jsonValue().catch(() => undefined);
      const logged = JSON.stringify(value) || "";
      if (logged.includes(initialPassword) || logged.includes(newPassword)) credentialLogs.push(message.type());
    }
  });

  const credentials = () => page.evaluate(() => JSON.parse(localStorage.getItem("userInfo")));
  const avatar = () => page.getByRole("button", { name: "BT", exact: true });
  const logout = async () => {
    await avatar().click();
    await page.getByText("Logout", { exact: true }).click();
    await expect(page).toHaveURL(/\/log-in$/);
    expect(await credentials()).toBeNull();
  };
  const login = async password => {
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await credentials()).toMatchObject({ email, title: "Designer" });
  };

  await page.goto(`${frontendOrigin}/register`);
  await page.locator('input[name="name"]').fill("Browser Test");
  await page.locator('input[name="role"]').fill("Developer");
  await page.locator('input[name="title"]').fill("Designer");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(initialPassword);
  await page.getByRole("button", { name: "Sign-Up", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await credentials()).toMatchObject({ email, title: "Designer", isAdmin: false });
  expect(await credentials()).not.toHaveProperty("password");
  await page.reload();
  await expect(avatar()).toBeVisible();

  await avatar().click();
  await page.getByText("Change Password", { exact: true }).click();
  await page.locator('input[name="currentPassword"]').fill(initialPassword);
  await page.locator('input[name="password"]').fill(newPassword);
  await page.locator('input[name="cpass"]').fill(newPassword);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Password changed successfully", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await logout();
  expect((await context.cookies()).some(cookie => cookie.name === "token")).toBe(false);

  await login(newPassword);
  // Simulate the browser removing expired session cookies while Redux stays hydrated.
  await context.clearCookies();
  await logout();
  await login(newPassword);
  await logout();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(initialPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByText("Invalid email or password.", { exact: true })).toBeVisible();
  expect(await credentials()).toBeNull();
  expect(credentialLogs).toEqual([]);
});

test("production cross-site logout removes both cookies and rejects subsequent authenticated requests", async ({ page, context }) => {
  await page.goto(`${frontendOrigin}/log-in`);
  const beforeLogout = await page.evaluate(async api => {
    const base = `${api}/api/user`;
    const credentials = { email: "cross-site-logout@example.test", password: "test-password-123!" };
    const register = await fetch(`${base}/register`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...credentials, name: "Logout Test", title: "Dev", role: "Dev" }),
    });
    const login = await fetch(`${base}/login`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    const protectedRead = await fetch(`${base}/notifications`, { credentials: "include" });
    return { register: register.status, login: login.status, protectedRead: protectedRead.status };
  }, apiOrigin);
  expect(beforeLogout).toEqual({ register: 201, login: 200, protectedRead: 200 });
  const apiCookies = async () => (await context.cookies()).filter(
    cookie => cookie.domain === new URL(apiOrigin).hostname
  );
  const cookies = await apiCookies();
  expect(cookies.find(cookie => cookie.name === "token")).toMatchObject({ secure: true, httpOnly: true, sameSite: "None" });
  expect(cookies.find(cookie => cookie.name === "csrf_token")).toMatchObject({ secure: true, sameSite: "None" });

  const afterLogout = await page.evaluate(async api => {
    const base = `${api}/api/user`;
    const csrf = await fetch(`${base}/csrf`, { credentials: "include" });
    const { csrfToken } = await csrf.json();
    const logout = await fetch(`${base}/logout`, {
      method: "POST", credentials: "include", headers: { "X-CSRF-Token": csrfToken },
    });
    const protectedRead = await fetch(`${base}/notifications`, { credentials: "include" });
    return { csrf: csrf.status, logout: logout.status, protectedRead: protectedRead.status };
  }, apiOrigin);

  expect(afterLogout).toEqual({ csrf: 200, logout: 200, protectedRead: 401 });
  expect((await apiCookies()).filter(cookie => ["token", "csrf_token"].includes(cookie.name))).toEqual([]);
});

test("task creation works with uploads disabled and issues no Firebase requests", async ({ page }) => {
  const { default: User } = await import("../../server/models/userModel.js");
  await User.create({
    name: "Upload Flag Admin",
    email: "upload-disabled-admin@example.test",
    title: "Admin",
    role: "Admin",
    isAdmin: true,
    password: "UploadDisabledAdmin123!",
  });
  await User.create({
    name: "Upload Flag Member",
    email: "upload-disabled-member@example.test",
    title: "Designer",
    role: "Design",
    password: "UploadDisabledMember123!",
  });

  const firebaseRequests = [];
  page.on("request", request => {
    if (/firebasestorage|googleapis/i.test(request.url())) {
      firebaseRequests.push(request.url());
    }
  });

  await page.goto(`${frontendOrigin}/log-in`);
  await page.locator('input[name="email"]').fill("upload-disabled-admin@example.test");
  await page.locator('input[name="password"]').fill("UploadDisabledAdmin123!");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto(`${frontendOrigin}/tasks`);
  await page.getByRole("button", { name: "Create Task", exact: true }).click();
  await expect(page.getByText("File uploads are temporarily disabled for preview.", { exact: true })).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);

  await page.getByRole("textbox", { name: "Task Title" }).fill("Preview task without uploads");
  const createResponse = page.waitForResponse(response =>
    response.url().endsWith("/api/task/create") &&
    response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  expect((await createResponse).status()).toBe(200);
  await expect(page.getByText("Preview task without uploads", { exact: true })).toBeVisible();
  expect(firebaseRequests).toEqual([]);
});

test("AddUser lifecycle resets values across add, cancel, edit and mode switches", async ({ page }) => {
  const { default: User } = await import("../../server/models/userModel.js");
  await User.create({
    name: "Lifecycle Admin",
    email: "lifecycle-admin@example.test",
    title: "Admin",
    role: "Admin",
    isAdmin: true,
    password: "LifecycleAdmin123!",
  });
  await User.create({
    name: "Lifecycle User A",
    email: "lifecycle-a@example.test",
    title: "Designer A",
    role: "Designer",
    password: "LifecycleUserA123!",
  });
  await User.create({
    name: "Lifecycle User B",
    email: "lifecycle-b@example.test",
    title: "Designer B",
    role: "Developer",
    password: "LifecycleUserB123!",
  });

  await page.goto(`${frontendOrigin}/log-in`);
  await page.locator('input[name="email"]').fill("lifecycle-admin@example.test");
  await page.locator('input[name="password"]').fill("LifecycleAdmin123!");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`${frontendOrigin}/team`);

  await page.getByRole("button", { name: "Add New User" }).click();
  const fullName = page.getByRole("textbox", { name: "Full Name" });
  const title = page.getByRole("textbox", { name: "Title" });
  const email = page.getByRole("textbox", { name: "Email Address" });
  const role = page.getByRole("textbox", { name: "Role" });

  await expect(fullName).toHaveValue("");
  await expect(title).toHaveValue("");
  await expect(email).toHaveValue("");
  await expect(role).toHaveValue("");

  await fullName.fill("Temporary Name");
  await title.fill("Temporary Title");
  await expect(fullName).toHaveValue("Temporary Name");
  await expect(title).toHaveValue("Temporary Title");

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add New User" }).click();
  await expect(fullName).toHaveValue("");
  await expect(title).toHaveValue("");
  await expect(email).toHaveValue("");
  await expect(role).toHaveValue("");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  const rowA = page.getByRole("row").filter({ hasText: "Lifecycle User A" });
  await rowA.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(fullName).toHaveValue("Lifecycle User A");
  await expect(title).toHaveValue("Designer A");
  await expect(email).toHaveValue("lifecycle-a@example.test");
  await expect(role).toHaveValue("Designer");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  const rowB = page.getByRole("row").filter({ hasText: "Lifecycle User B" });
  await rowB.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(fullName).toHaveValue("Lifecycle User B");
  await expect(title).toHaveValue("Designer B");
  await expect(email).toHaveValue("lifecycle-b@example.test");
  await expect(role).toHaveValue("Developer");

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add New User" }).click();
  await expect(fullName).toHaveValue("");
  await expect(title).toHaveValue("");
  await expect(email).toHaveValue("");
  await expect(role).toHaveValue("");
});

test("admin provisions a member who sets a password through a private fragment link", async ({page, browser}) => {
  const {default: User} = await import('../../server/models/userModel.js');
  const email = 'provision-admin@example.test';
  await User.create({ name:'Provision Admin', email, title:'Admin', role:'Admin', isAdmin:true, password:'AdminPassword123!' });
  await page.goto(`${frontendOrigin}/log-in`);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill('AdminPassword123!');
  await page.getByRole('button',{name:'Login',exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`${frontendOrigin}/team`);
  await page.getByRole('button',{name:'Add New User'}).click();
  const fullName = page.getByRole('textbox',{name:'Full Name'});
  await expect(fullName).toBeVisible();
  await fullName.fill('Provision Member');
  const emailField = page.getByRole('textbox',{name:'Email Address'});
  await emailField.fill('provision-member@example.test');
  await page.getByRole('textbox',{name:'Title'}).fill('Designer');
  await page.getByRole('textbox',{name:'Role'}).fill('Developer');
  await expect(fullName).toHaveValue('Provision Member');
  await expect(emailField).toHaveValue('provision-member@example.test');
  const provisionResponse = page.waitForResponse(r=>r.url().endsWith('/api/user/register') && r.request().method()==='POST');
  await page.getByRole('button',{name:'Submit',exact:true}).click();
  expect((await provisionResponse).status()).toBe(201);
  const link = page.getByRole('link',{name:'Open password setup'});
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  expect(new URL(href).search).toBe('');
  expect(new URL(href).hash).toMatch(/^#token=/);
  await expect(link).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('userInfo')).isAdmin)).toBe(true);
  await page.getByRole('button',{name:'Dismiss',exact:true}).click();
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await member.goto(href);
    await expect(member).toHaveURL(`${frontendOrigin}/setup-password`);
    await member.getByPlaceholder('New password').fill('MemberPassword123!');
    await member.getByPlaceholder('Confirm password').fill('MemberPassword123!');
    const redemption = member.waitForResponse(r=>r.url().endsWith('/api/user/setup-password') && r.request().method()==='POST');
    await member.getByRole('button',{name:'Set Password',exact:true}).click();
    expect((await redemption).status()).toBe(200);
    await expect(member).toHaveURL(/\/log-in$/);
    await member.locator('input[name=email]').fill('provision-member@example.test');
    await member.locator('input[name=password]').fill('MemberPassword123!');
    await member.getByRole('button',{name:'Login',exact:true}).click();
    await expect(member).toHaveURL(/\/dashboard$/);
    const credentials=await member.evaluate(()=>JSON.parse(localStorage.getItem('userInfo')));
    expect(credentials.isAdmin).toBe(false);
    expect(credentials).not.toHaveProperty('passwordSetupToken');
    const access=await member.evaluate(async api=>(await fetch(`${api}/api/user/get-team`,{credentials:'include'})).status,apiOrigin);
    expect(access).toBe(401);

    const reused = await memberContext.newPage();
    await reused.goto(href);
    await reused.getByPlaceholder('New password').fill('ReusedPassword123!');
    await reused.getByPlaceholder('Confirm password').fill('ReusedPassword123!');
    const reusedRedemption = reused.waitForResponse(r=>r.url().endsWith('/api/user/setup-password') && r.request().method()==='POST');
    await reused.getByRole('button',{name:'Set Password',exact:true}).click();
    expect((await reusedRedemption).status()).toBe(400);

    const expiredProvision = await page.evaluate(async api => {
      const response = await fetch(`${api}/api/user/register`,{
        method:'POST',
        credentials:'include',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:'Expired Member',email:'expired-member@example.test',title:'Designer',role:'Developer'}),
      });
      return {status:response.status,body:await response.json()};
    },apiOrigin);
    expect(expiredProvision.status).toBe(201);
    await User.findByIdAndUpdate(expiredProvision.body._id,{$set:{passwordSetupExpires:new Date(Date.now()-1000)}});
    const expiredHref = `${frontendOrigin}/setup-password#token=${encodeURIComponent(expiredProvision.body.passwordSetupToken)}`;
    const expired = await memberContext.newPage();
    await expired.goto(expiredHref);
    await expired.getByPlaceholder('New password').fill('ExpiredPassword123!');
    await expired.getByPlaceholder('Confirm password').fill('ExpiredPassword123!');
    const expiredRedemption = expired.waitForResponse(r=>r.url().endsWith('/api/user/setup-password') && r.request().method()==='POST');
    await expired.getByRole('button',{name:'Set Password',exact:true}).click();
    expect((await expiredRedemption).status()).toBe(400);
  } finally { await memberContext.close(); }
});

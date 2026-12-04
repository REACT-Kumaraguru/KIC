const express = require("express");
const db = require("../db");
const config = require("../config");
const mail = require("../mail");
const auth = require("../auth");
const { writeApplications } = require("../excel");

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

router.use(auth.requireCsrfHeader);

// ---------- Sign in / out ----------
router.post(
  "/login",
  wrap(async (req, res) => {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const key = `${req.ip}|${username}`;
    if (auth.loginBlocked(key)) {
      return res.status(429).json({ error: "Too many failed attempts. Try again in 15 minutes." });
    }
    const user = username && (await db.get("SELECT * FROM users WHERE username = ?", [username]));
    if (!user || !(await auth.checkPassword(password, user.password_hash))) {
      auth.noteFailure(key);
      return res.status(401).json({ error: "Wrong username or password." });
    }
    auth.clearFailures(key);
    await db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [auth.now(), user.id]);
    await auth.createSession(res, user.id);
    res.json({ user: auth.publicUser(user) });
  })
);

router.post(
  "/logout",
  wrap(async (req, res) => {
    await auth.destroySession(req, res);
    res.json({ ok: true });
  })
);

// Everything below needs a signed-in user
router.use(auth.requireUser);

router.get("/me", (req, res) => {
  res.json({
    user: auth.publicUser(req.user),
    assignableRoles: auth.assignableRoles(req.user),
    mailConfigured: mail.configured(),
    categories: config.categories,
    areas: config.areas,
    statuses: config.statuses,
    roles: config.roles,
  });
});

router.put(
  "/me",
  wrap(async (req, res) => {
    const name = String(req.body?.name || "").trim().slice(0, 120);
    const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 200);
    if (!name) return res.status(400).json({ error: "Name is required." });
    if (email && !EMAIL.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
    await db.run("UPDATE users SET name = ?, email = ? WHERE id = ?", [name, email, req.user.id]);
    const user = await db.get("SELECT * FROM users WHERE id = ?", [req.user.id]);
    res.json({ user: auth.publicUser(user) });
  })
);

router.post(
  "/me/password",
  wrap(async (req, res) => {
    const current = String(req.body?.current || "");
    const next = String(req.body?.next || "");
    if (!(await auth.checkPassword(current, req.user.password_hash))) {
      return res.status(400).json({ error: "Your current password is wrong." });
    }
    if (next.length < 10) return res.status(400).json({ error: "The new password must be at least 10 characters." });
    if (next === current) return res.status(400).json({ error: "Choose a password you have not used here before." });
    await db.run("UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?", [await auth.hashPassword(next), req.user.id]);
    // Sign out other devices
    await db.run("DELETE FROM sessions WHERE user_id = ?", [req.user.id]);
    await auth.createSession(res, req.user.id);
    res.json({ ok: true });
  })
);

// ---------- Applications ----------
function parseMembers(a) {
  try {
    return JSON.parse(a.members);
  } catch {
    return [];
  }
}
const shape = (a) => ({
  id: a.id,
  ref: a.ref,
  createdAt: a.created_at,
  updatedAt: a.updated_at,
  status: a.status,
  notes: a.notes || "",
  team: a.team_name,
  category: a.category,
  institution: a.institution,
  city: a.city,
  lead: a.lead_name,
  email: a.lead_email,
  phone: a.lead_phone,
  members: parseMembers(a),
  area: a.problem_area,
  problem: a.problem,
  solution: a.solution,
  stage: a.stage,
  ppt: a.ppt_url,
  video: a.video_url,
});

// Filtering is done here rather than in SQL: the data set is small and this works on both databases
async function filtered(query) {
  const rows = await db.all("SELECT * FROM applications ORDER BY created_at DESC");
  const q = String(query.q || "").trim().toLowerCase();
  return rows.filter((a) => {
    if (query.category && a.category !== query.category) return false;
    if (query.area && a.problem_area !== query.area) return false;
    if (query.status && a.status !== query.status) return false;
    if (!q) return true;
    return [a.ref, a.team_name, a.lead_name, a.lead_email, a.institution, a.city, a.members]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

router.get(
  "/applications",
  wrap(async (req, res) => {
    const all = await db.all("SELECT category, status FROM applications");
    const count = (key, list) => Object.fromEntries(config[list].map((x) => [x.id, all.filter((a) => a[key] === x.id).length]));
    const rows = await filtered(req.query);
    res.json({
      applications: rows.map(shape),
      stats: { total: all.length, categories: count("category", "categories"), statuses: count("status", "statuses") },
    });
  })
);

router.get(
  "/applications.xlsx",
  wrap(async (req, res) => {
    const rows = await filtered(req.query);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="KIC-2027-applications-${date}.xlsx"`);
    await writeApplications(rows, res);
    res.end();
  })
);

router.patch(
  "/applications/:id",
  wrap(async (req, res) => {
    const app = await db.get("SELECT * FROM applications WHERE id = ?", [Number(req.params.id)]);
    if (!app) return res.status(404).json({ error: "Application not found." });
    const status = req.body?.status ?? app.status;
    const notes = String(req.body?.notes ?? app.notes ?? "").slice(0, 5000);
    if (!config.statuses.some((s) => s.id === status)) return res.status(400).json({ error: "Unknown status." });
    await db.run("UPDATE applications SET status = ?, notes = ?, updated_at = ? WHERE id = ?", [status, notes, auth.now(), app.id]);
    res.json({ application: shape(await db.get("SELECT * FROM applications WHERE id = ?", [app.id])) });
  })
);

// ---------- Email ----------
function checkMessage(body) {
  const subject = String(body?.subject || "").trim();
  const text = String(body?.body || "").trim();
  if (!subject) return { error: "Add a subject." };
  if (subject.length > 300) return { error: "The subject is too long." };
  if (!text) return { error: "Add a message." };
  if (text.length > 20000) return { error: "The message is too long." };
  return { subject, text };
}

router.post(
  "/email/test",
  wrap(async (req, res) => {
    if (!mail.configured()) return res.status(400).json({ error: "Email is not set up on the server." });
    if (!req.user.email) return res.status(400).json({ error: "Add your email under My account first." });
    const msg = checkMessage(req.body);
    if (msg.error) return res.status(400).json(msg);
    const sample = {
      lead_name: req.user.name,
      team_name: "Sample Team",
      ref: "KIC27-SAMPL",
      category: config.categories[1].title,
      problem_area: config.areas[0].title,
      institution: "Sample College",
      city: "Coimbatore",
      status: "Shortlisted",
    };
    try {
      await mail.send({ to: req.user.email, subject: `[Test] ${mail.fill(msg.subject, sample)}`, text: mail.fill(msg.text, sample) });
    } catch (err) {
      return res.status(502).json({ error: `Sending failed: ${err.message}` });
    }
    res.json({ ok: true, to: req.user.email });
  })
);

router.post(
  "/email/send",
  wrap(async (req, res) => {
    if (!mail.configured()) return res.status(400).json({ error: "Email is not set up on the server." });
    const msg = checkMessage(req.body);
    if (msg.error) return res.status(400).json(msg);
    const mode = req.body?.mode === "lead_cc_members" ? "lead_cc_members" : "lead";
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger).slice(0, 2000);
    if (!ids.length) return res.status(400).json({ error: "Select at least one team." });

    const apps = await db.all(`SELECT * FROM applications WHERE id IN (${db.placeholders(ids.length)})`, ids);
    if (!apps.length) return res.status(400).json({ error: "None of the selected teams were found." });

    const { insertId: batchId } = await db.run(
      "INSERT INTO email_batches (created_at, created_by, subject, body, mode, total) VALUES (?, ?, ?, ?, ?, ?)",
      [auth.now(), req.user.name || req.user.username, msg.subject, msg.text, mode, apps.length]
    );
    for (const a of apps) {
      const cc = mode === "lead_cc_members" ? mail.memberEmails(a).filter((e) => e !== a.lead_email).join(",") : "";
      await db.run("INSERT INTO email_logs (batch_id, application_id, to_email, cc, status) VALUES (?, ?, ?, ?, 'pending')", [
        batchId,
        a.id,
        a.lead_email,
        cc,
      ]);
    }
    mail.processBatch(batchId);
    res.status(202).json({ batchId, total: apps.length });
  })
);

async function batchSummary(b) {
  const logs = await db.all("SELECT status FROM email_logs WHERE batch_id = ?", [b.id]);
  const n = (s) => logs.filter((l) => l.status === s).length;
  return {
    id: b.id,
    createdAt: b.created_at,
    createdBy: b.created_by,
    subject: b.subject,
    mode: b.mode,
    total: b.total,
    sent: n("sent"),
    failed: n("failed"),
    pending: n("pending"),
    running: mail.isRunning(b.id),
  };
}

router.get(
  "/email/batches",
  wrap(async (req, res) => {
    const batches = await db.all("SELECT * FROM email_batches ORDER BY id DESC");
    res.json({ batches: await Promise.all(batches.slice(0, 100).map(batchSummary)) });
  })
);

router.get(
  "/email/batches/:id",
  wrap(async (req, res) => {
    const batch = await db.get("SELECT * FROM email_batches WHERE id = ?", [Number(req.params.id)]);
    if (!batch) return res.status(404).json({ error: "Not found." });
    const logs = await db.all(
      `SELECT l.id, l.to_email, l.cc, l.status, l.error, l.sent_at, a.ref, a.team_name
       FROM email_logs l LEFT JOIN applications a ON a.id = l.application_id
       WHERE l.batch_id = ? ORDER BY l.id`,
      [batch.id]
    );
    res.json({ batch: { ...(await batchSummary(batch)), body: batch.body }, logs });
  })
);

router.post(
  "/email/batches/:id/retry",
  wrap(async (req, res) => {
    if (!mail.configured()) return res.status(400).json({ error: "Email is not set up on the server." });
    const id = Number(req.params.id);
    const { changes } = await db.run("UPDATE email_logs SET status = 'pending', error = NULL WHERE batch_id = ? AND status = 'failed'", [id]);
    mail.processBatch(id);
    res.json({ retried: changes });
  })
);

// ---------- Users ----------
router.get(
  "/users",
  wrap(async (req, res) => {
    const users = await db.all("SELECT * FROM users ORDER BY username");
    res.json({
      users: users.map((u) => ({ ...auth.publicUser(u), canManage: u.id !== req.user.id && auth.canManage(req.user, u) })),
    });
  })
);

router.post(
  "/users",
  wrap(async (req, res) => {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim().slice(0, 120);
    const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 200);
    const role = String(req.body?.role || "user");
    if (!auth.assignableRoles(req.user).includes(role)) return res.status(403).json({ error: "You cannot add accounts with that role." });
    if (!/^[a-z0-9._-]{3,60}$/.test(username)) {
      return res.status(400).json({ error: "Username: 3–60 characters, using letters, numbers, dots, dashes or underscores." });
    }
    if (!name) return res.status(400).json({ error: "Full name is required." });
    if (email && !EMAIL.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
    if (await db.get("SELECT id FROM users WHERE username = ?", [username])) {
      return res.status(409).json({ error: "That username is taken." });
    }
    const password = auth.generatePassword();
    await db.run(
      "INSERT INTO users (username, name, email, role, password_hash, must_change, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
      [username, name, email, role, await auth.hashPassword(password), auth.now()]
    );
    res.status(201).json({ username, password });
  })
);

async function managedTarget(req, res) {
  const target = await db.get("SELECT * FROM users WHERE id = ?", [Number(req.params.id)]);
  if (!target) {
    res.status(404).json({ error: "User not found." });
    return null;
  }
  if (target.id === req.user.id) {
    res.status(400).json({ error: "Use My account to change your own details." });
    return null;
  }
  if (!auth.canManage(req.user, target)) {
    res.status(403).json({ error: "You cannot manage this account." });
    return null;
  }
  return target;
}

router.post(
  "/users/:id/reset",
  wrap(async (req, res) => {
    const target = await managedTarget(req, res);
    if (!target) return;
    const password = auth.generatePassword();
    await db.run("UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?", [await auth.hashPassword(password), target.id]);
    await db.run("DELETE FROM sessions WHERE user_id = ?", [target.id]);
    res.json({ username: target.username, password });
  })
);

router.delete(
  "/users/:id",
  wrap(async (req, res) => {
    const target = await managedTarget(req, res);
    if (!target) return;
    if (target.role === "administrator") {
      const { count } = await db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'administrator'");
      if (Number(count) <= 1) return res.status(400).json({ error: "You cannot remove the last administrator." });
    }
    await db.run("DELETE FROM sessions WHERE user_id = ?", [target.id]);
    await db.run("DELETE FROM users WHERE id = ?", [target.id]);
    res.json({ ok: true });
  })
);

module.exports = router;

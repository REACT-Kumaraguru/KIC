const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const config = require("../config");
const mail = require("../mail");
const { now } = require("../auth");

const router = express.Router();

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[0-9+\s-]{10,15}$/;

function windowState() {
  const t = new Date();
  const { opensAt, closesAt } = config.submissions;
  const fmt = (d) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
  if (t < opensAt) return { open: false, message: `Submissions open on ${fmt(opensAt)}.` };
  if (t > closesAt) return { open: false, message: `Submissions closed on ${fmt(closesAt)}.` };
  return { open: true, message: "" };
}

router.get("/form-config", (req, res) => {
  res.json({
    ...windowState(),
    opensAt: config.submissions.opensAt,
    closesAt: config.submissions.closesAt,
    categories: config.categories,
    areas: config.areas,
    stages: config.stages,
  });
});

// Checks one submission. Returns { data } or { errors: { field: message } }
function validate(body) {
  const errors = {};
  const str = (key, label, max, min = 1) => {
    const v = typeof body[key] === "string" ? body[key].trim() : "";
    if (v.length < min) errors[key] = min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`;
    else if (v.length > max) errors[key] = `${label} must be at most ${max} characters.`;
    return v;
  };
  const url = (key, label) => {
    const v = str(key, label, 500);
    if (v && !errors[key]) {
      try {
        const u = new URL(v);
        if (!["http:", "https:"].includes(u.protocol)) throw new Error();
      } catch {
        errors[key] = `${label} must be a full link starting with https://`;
      }
    }
    return v;
  };

  const data = {
    team_name: str("team", "Team name", 120),
    category: str("category", "Category", 32),
    institution: str("org", "School, college or company", 200),
    city: str("city", "City", 100),
    lead_name: str("lead", "Lead name", 120),
    lead_email: str("email", "Email", 200).toLowerCase(),
    lead_phone: str("phone", "Mobile number", 20),
    problem_area: str("area", "Problem area", 32),
    problem: str("problem", "Problem description", 5000, 20),
    solution: str("solution", "Proposed solution", 5000, 20),
    stage: str("stage", "Current stage", 40),
    ppt_url: url("ppt", "PPT link"),
    video_url: url("video", "Video link"),
  };

  if (data.category && !config.categories.some((c) => c.id === data.category)) errors.category = "Choose a category.";
  if (data.problem_area && !config.areas.some((a) => a.id === data.problem_area)) errors.area = "Choose a problem area.";
  if (data.stage && !config.stages.includes(data.stage)) errors.stage = "Choose a stage.";
  if (data.lead_email && !EMAIL.test(data.lead_email)) errors.email = "Enter a valid email address.";
  if (data.lead_phone && !PHONE.test(data.lead_phone)) errors.phone = "Enter a valid mobile number.";
  if (body.attend !== true) errors.attend = "Please confirm your team can attend.";
  if (body.consent !== true) errors.consent = "Please confirm to continue.";

  const members = Array.isArray(body.members) ? body.members : [];
  if (members.length > config.maxMembers) errors.members = `A team can list at most ${config.maxMembers} members besides the lead.`;
  const cleanMembers = [];
  members.slice(0, config.maxMembers).forEach((m, i) => {
    const name = typeof m?.name === "string" ? m.name.trim().slice(0, 120) : "";
    const email = typeof m?.email === "string" ? m.email.trim().toLowerCase().slice(0, 200) : "";
    if (!name) errors[`member-${i}`] = "Member name is required.";
    else if (email && !EMAIL.test(email)) errors[`member-${i}`] = "Enter a valid email address.";
    else cleanMembers.push({ name, email });
  });
  data.members = JSON.stringify(cleanMembers);

  return Object.keys(errors).length ? { errors } : { data };
}

// Simple per-IP limit on submissions
const recent = new Map();
function tooMany(ip) {
  const hour = 3600 * 1000;
  const list = (recent.get(ip) || []).filter((t) => Date.now() - t < hour);
  list.push(Date.now());
  recent.set(ip, list);
  return list.length > 5;
}

function newRef() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(5);
  return "KIC27-" + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

router.post("/applications", async (req, res, next) => {
  try {
    const body = req.body || {};
    // Honeypot: real visitors never fill this hidden field
    if (body.website) return res.status(201).json({ ref: newRef() });

    const state = windowState();
    if (!state.open) return res.status(403).json({ error: state.message });
    if (tooMany(req.ip)) return res.status(429).json({ error: "Too many submissions from this network. Please try again later." });

    const { data, errors } = validate(body);
    if (errors) return res.status(400).json({ error: "Please fix the highlighted fields.", fields: errors });

    const existing = await db.get("SELECT ref FROM applications WHERE lead_email = ?", [data.lead_email]);
    if (existing) {
      return res.status(409).json({
        error: `A team led by ${data.lead_email} has already submitted (reference ${existing.ref}). One submission per team. Contact us to update it.`,
        fields: { email: "This email has already been used for a submission." },
      });
    }

    const ts = now();
    let ref;
    for (let i = 0; i < 5; i++) {
      ref = newRef();
      if (!(await db.get("SELECT id FROM applications WHERE ref = ?", [ref]))) break;
    }
    const cols = Object.keys(data);
    await db.run(
      `INSERT INTO applications (ref, created_at, updated_at, status, ip, ${cols.join(", ")}) VALUES (?, ?, ?, 'new', ?, ${db.placeholders(cols.length)})`,
      [ref, ts, ts, req.ip, ...cols.map((c) => data[c])]
    );

    const app = await db.get("SELECT * FROM applications WHERE ref = ?", [ref]);
    mail.sendConfirmation(app);
    res.status(201).json({ ref, team: data.team_name });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

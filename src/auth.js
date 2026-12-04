const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const db = require("./db");
const config = require("./config");

const COOKIE = "kic_session";
const now = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

const hashPassword = (pw) => bcrypt.hash(pw, 12);
const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

// Readable one-time passwords for new accounts and resets
function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(14);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    email: u.email,
    role: u.role,
    mustChange: !!u.must_change,
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  };
}

// ---------- Sessions ----------
function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function setCookie(res, value, maxAgeSec) {
  const parts = [
    `${COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAgeSec}`,
  ];
  if (config.production) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + config.sessionHours * 3600 * 1000);
  await db.run("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [
    sha256(token),
    userId,
    now(),
    expires.toISOString(),
  ]);
  setCookie(res, token, config.sessionHours * 3600);
}

async function destroySession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) await db.run("DELETE FROM sessions WHERE token_hash = ?", [sha256(token)]);
  setCookie(res, "", 0);
}

// Loads req.user from the session cookie, or answers 401
async function requireUser(req, res, next) {
  try {
    const token = readCookie(req, COOKIE);
    if (!token) return res.status(401).json({ error: "Please sign in." });
    const session = await db.get("SELECT * FROM sessions WHERE token_hash = ?", [sha256(token)]);
    if (!session || session.expires_at < now()) {
      if (session) await db.run("DELETE FROM sessions WHERE token_hash = ?", [session.token_hash]);
      return res.status(401).json({ error: "Your session has ended. Please sign in again." });
    }
    const user = await db.get("SELECT * FROM users WHERE id = ?", [session.user_id]);
    if (!user) return res.status(401).json({ error: "Please sign in." });
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Requests that change data must carry this header. Browsers will not send a
// custom header cross-site without CORS, which this server never allows.
function requireCsrfHeader(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  if (req.get("X-KIC") !== "1") return res.status(403).json({ error: "Request blocked." });
  next();
}

// ---------- Roles ----------
// administrator: manages everyone; admin: manages users with role "user"; user: no account management
function canManage(actor, target) {
  if (actor.role === "administrator") return true;
  if (actor.role === "admin") return target.role === "user";
  return false;
}
function assignableRoles(actor) {
  if (actor.role === "administrator") return ["administrator", "admin", "user"];
  if (actor.role === "admin") return ["user"];
  return [];
}

// ---------- Login throttling (in memory) ----------
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

function loginBlocked(key) {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return f.count >= MAX_FAILURES;
}
function noteFailure(key) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > WINDOW_MS) failures.set(key, { first: Date.now(), count: 1 });
  else f.count++;
}
const clearFailures = (key) => failures.delete(key);

// ---------- First administrator ----------
async function bootstrapAdmin() {
  const { count } = await db.get("SELECT COUNT(*) AS count FROM users");
  if (Number(count) > 0) return;
  const { username, password, name, email } = config.bootstrapAdmin;
  if (!username || !password) {
    console.warn("No users yet. Set ADMIN_USERNAME and ADMIN_PASSWORD, or run: npm run create-admin <username>");
    return;
  }
  if (password.length < 10) {
    console.warn("ADMIN_PASSWORD must be at least 10 characters. No administrator was created.");
    return;
  }
  await db.run(
    "INSERT INTO users (username, name, email, role, password_hash, must_change, created_at) VALUES (?, ?, ?, 'administrator', ?, 0, ?)",
    [username.toLowerCase(), name, email, await hashPassword(password), now()]
  );
  console.log(`Created administrator "${username}". You can now remove ADMIN_PASSWORD from the environment.`);
}

module.exports = {
  now,
  hashPassword,
  checkPassword,
  generatePassword,
  publicUser,
  createSession,
  destroySession,
  requireUser,
  requireCsrfHeader,
  canManage,
  assignableRoles,
  loginBlocked,
  noteFailure,
  clearFailures,
  bootstrapAdmin,
};

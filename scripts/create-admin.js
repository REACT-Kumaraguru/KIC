// Creates an administrator, or resets an existing account to administrator with a new password.
// Usage: npm run create-admin <username>
const db = require("../src/db");
const auth = require("../src/auth");

(async () => {
  const username = String(process.argv[2] || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) {
    console.error("Usage: npm run create-admin <username>");
    process.exit(1);
  }
  await db.init();
  const password = auth.generatePassword();
  const hash = await auth.hashPassword(password);
  const existing = await db.get("SELECT id FROM users WHERE username = ?", [username]);
  if (existing) {
    await db.run("UPDATE users SET role = 'administrator', password_hash = ?, must_change = 1 WHERE id = ?", [hash, existing.id]);
    await db.run("DELETE FROM sessions WHERE user_id = ?", [existing.id]);
    console.log(`Reset "${username}" as an administrator.`);
  } else {
    await db.run(
      "INSERT INTO users (username, name, email, role, password_hash, must_change, created_at) VALUES (?, ?, '', 'administrator', ?, 1, ?)",
      [username, username, hash, auth.now()]
    );
    console.log(`Created administrator "${username}".`);
  }
  console.log(`Temporary password: ${password}`);
  console.log("Sign in at /admin and change it under My account.");
  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

const path = require("path");
const express = require("express");
const config = require("./src/config");
const db = require("./src/db");
const auth = require("./src/auth");
const mail = require("./src/mail");

const app = express();
const PUBLIC = path.join(__dirname, "public");

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  );
  next();
});

app.use("/api", express.json({ limit: "100kb" }), (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/api", require("./src/routes/public"));
app.use("/api/admin", require("./src/routes/admin"));
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

app.get(["/admin", "/admin/"], (req, res) => res.sendFile(path.join(PUBLIC, "admin.html")));
app.use(express.static(PUBLIC, { extensions: ["html"] }));
app.use((req, res) => res.status(404).type("text/plain").send("Not found"));

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid request." });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "The submission is too large." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
});

(async () => {
  try {
    await db.init();
    await auth.bootstrapAdmin();
    await mail.resumePending();
  } catch (err) {
    console.error("Startup failed:", err.message);
    process.exit(1);
  }
  app.listen(config.port, () => console.log(`KIC 2027 running on port ${config.port} (${config.db.client})`));
})();

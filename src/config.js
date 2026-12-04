require("dotenv").config();

const env = process.env;

const config = {
  production: env.NODE_ENV === "production",
  port: Number(env.PORT || 3000),
  siteUrl: (env.SITE_URL || "https://kic.riact.in").replace(/\/$/, ""),

  db: {
    client: env.DB_CLIENT === "sqlite" ? "sqlite" : "mysql",
    file: env.DB_FILE || "data/kic.sqlite",
    host: env.DB_HOST || "localhost",
    port: Number(env.DB_PORT || 3306),
    name: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
  },

  bootstrapAdmin: {
    username: env.ADMIN_USERNAME,
    password: env.ADMIN_PASSWORD,
    name: env.ADMIN_NAME || "KIC Administrator",
    email: env.ADMIN_EMAIL || "",
  },

  submissions: {
    opensAt: new Date(env.SUBMISSIONS_OPEN || "2026-12-01T00:00:00+05:30"),
    closesAt: new Date(env.SUBMISSIONS_CLOSE || "2026-12-15T23:59:59+05:30"),
  },

  mail: {
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 465),
    secure: env.SMTP_SECURE !== "false",
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.MAIL_FROM || "Kovai Impact Challenge <noreply@riact.in>",
    replyTo: env.MAIL_REPLY_TO || undefined,
  },

  sessionHours: 12,
  maxMembers: 10,
};

// Options shown on the form; the server only accepts these ids
config.categories = [
  { id: "school", title: "School (Classes 8–12)" },
  { id: "college", title: "College (UG / PG)" },
  { id: "research", title: "Research (PhD / Academician)" },
  { id: "startup", title: "Startup & Industry" },
];

config.areas = [
  { id: "segregation", title: "Segregation at source" },
  { id: "collection", title: "Collection & logistics" },
  { id: "organic", title: "Organic & food waste" },
  { id: "plastics", title: "Plastics & recycling" },
  { id: "ewaste", title: "E-waste & hazardous waste" },
  { id: "construction", title: "Construction & demolition" },
  { id: "industrial", title: "Industrial & textile waste" },
  { id: "landfills", title: "Landfills & water bodies" },
  { id: "other", title: "Other" },
];

config.stages = ["Prototype", "Working model", "Piloted with users"];

config.statuses = [
  { id: "new", title: "New" },
  { id: "review", title: "Under review" },
  { id: "shortlisted", title: "Shortlisted" },
  { id: "rejected", title: "Not selected" },
];

config.roles = [
  { id: "administrator", title: "Administrator" },
  { id: "admin", title: "Admin" },
  { id: "user", title: "User" },
];

config.titleOf = (list, id) => (config[list].find((x) => x.id === id) || {}).title || id;

module.exports = config;

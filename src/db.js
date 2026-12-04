// Small database layer: MySQL in production, SQLite (node:sqlite) for local testing.
// Queries use "?" placeholders and plain SQL that both engines accept.
const fs = require("fs");
const path = require("path");
const config = require("./config");

const MYSQL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ref VARCHAR(20) NOT NULL UNIQUE,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    team_name VARCHAR(120) NOT NULL,
    category VARCHAR(32) NOT NULL,
    institution VARCHAR(200) NOT NULL,
    city VARCHAR(100) NOT NULL,
    lead_name VARCHAR(120) NOT NULL,
    lead_email VARCHAR(200) NOT NULL,
    lead_phone VARCHAR(20) NOT NULL,
    members TEXT NOT NULL,
    problem_area VARCHAR(32) NOT NULL,
    problem TEXT NOT NULL,
    solution TEXT NOT NULL,
    stage VARCHAR(40) NOT NULL,
    ppt_url VARCHAR(500) NOT NULL,
    video_url VARCHAR(500) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'new',
    notes TEXT,
    ip VARCHAR(64),
    KEY idx_app_email (lead_email),
    KEY idx_app_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(200) NOT NULL DEFAULT '',
    role VARCHAR(20) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    must_change INT NOT NULL DEFAULT 0,
    created_at VARCHAR(32) NOT NULL,
    last_login_at VARCHAR(32)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    expires_at VARCHAR(32) NOT NULL,
    KEY idx_session_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS email_batches (
    id INT AUTO_INCREMENT PRIMARY KEY,
    created_at VARCHAR(32) NOT NULL,
    created_by VARCHAR(120) NOT NULL,
    subject VARCHAR(300) NOT NULL,
    body TEXT NOT NULL,
    mode VARCHAR(20) NOT NULL,
    total INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS email_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    batch_id INT NOT NULL,
    application_id INT NOT NULL,
    to_email VARCHAR(200) NOT NULL,
    cc TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    error TEXT,
    sent_at VARCHAR(32),
    KEY idx_log_batch (batch_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

// SQLite accepts the same tables without the engine options and inline indexes
const SQLITE_SCHEMA = MYSQL_SCHEMA.map((sql) =>
  sql
    .replace(/INT AUTO_INCREMENT PRIMARY KEY/g, "INTEGER PRIMARY KEY AUTOINCREMENT")
    .replace(/,\s*KEY [a-z_]+ \([a-z_]+\)/g, "")
    .replace(/\) ENGINE=.*$/s, ")")
);

let impl;

async function mysqlImpl() {
  const mysql = require("mysql2/promise");
  const pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    database: config.db.name,
    user: config.db.user,
    password: config.db.password,
    charset: "utf8mb4",
    connectionLimit: 5,
  });
  return {
    async all(sql, params = []) {
      const [rows] = await pool.query(sql, params);
      return rows;
    },
    async run(sql, params = []) {
      const [res] = await pool.query(sql, params);
      return { insertId: res.insertId, changes: res.affectedRows };
    },
    schema: MYSQL_SCHEMA,
  };
}

async function sqliteImpl() {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(config.db.file), { recursive: true });
  const db = new DatabaseSync(config.db.file);
  return {
    async all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const r = db.prepare(sql).run(...params);
      return { insertId: Number(r.lastInsertRowid), changes: r.changes };
    },
    schema: SQLITE_SCHEMA,
  };
}

async function init() {
  impl = config.db.client === "sqlite" ? await sqliteImpl() : await mysqlImpl();
  for (const stmt of impl.schema) await impl.run(stmt);
}

const all = (sql, params) => impl.all(sql, params);
const get = async (sql, params) => (await impl.all(sql, params))[0];
const run = (sql, params) => impl.run(sql, params);

// "?, ?, ?" for an IN (...) list
const placeholders = (n) => Array(n).fill("?").join(", ");

module.exports = { init, all, get, run, placeholders };

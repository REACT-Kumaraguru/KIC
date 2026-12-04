const nodemailer = require("nodemailer");
const config = require("./config");
const db = require("./db");

const configured = () => !!(config.mail.host && config.mail.user && config.mail.pass);

let transport;
function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      auth: { user: config.mail.user, pass: config.mail.pass },
    });
  }
  return transport;
}

function send({ to, cc, subject, text }) {
  return getTransport().sendMail({
    from: config.mail.from,
    replyTo: config.mail.replyTo,
    to,
    cc: cc && cc.length ? cc : undefined,
    subject,
    text,
  });
}

// {placeholder} values for one application
function fieldsFor(app) {
  return {
    lead_name: app.lead_name,
    team_name: app.team_name,
    ref: app.ref,
    category: config.titleOf("categories", app.category),
    problem_area: config.titleOf("areas", app.problem_area),
    institution: app.institution,
    city: app.city,
    status: config.titleOf("statuses", app.status),
  };
}
const fill = (template, fields) =>
  template.replace(/\{(\w+)\}/g, (m, key) => (key in fields ? fields[key] : m));

function memberEmails(app) {
  try {
    return JSON.parse(app.members)
      .map((m) => m.email)
      .filter(Boolean);
  } catch {
    return [];
  }
}

// Confirmation to the team lead after a submission; failures are only logged
async function sendConfirmation(app) {
  if (!configured()) return;
  const text = `Dear ${app.lead_name},

Thank you for submitting "${app.team_name}" to the Kovai Impact Challenge 2027.

Your reference number is ${app.ref}. Please quote it in any message to us.

What happens next:
- Shortlisted teams will be invited to the grand finale by 20 December 2026.
- You can send updates to your entry until 1 January 2027.
- The grand finale takes place on 5–7 January 2027 in Coimbatore.

Kovai Impact Challenge 2027
${config.siteUrl}`;
  try {
    await send({ to: app.lead_email, subject: `KIC 2027 submission received (${app.ref})`, text });
  } catch (err) {
    console.error(`Confirmation email for ${app.ref} failed:`, err.message);
  }
}

// ---------- Bulk email batches ----------
const running = new Set();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Sends every pending email in a batch, one at a time, recording each result
async function processBatch(batchId) {
  if (running.has(batchId)) return;
  running.add(batchId);
  try {
    const batch = await db.get("SELECT * FROM email_batches WHERE id = ?", [batchId]);
    const logs = await db.all("SELECT * FROM email_logs WHERE batch_id = ? AND status = 'pending'", [batchId]);
    for (const log of logs) {
      const app = await db.get("SELECT * FROM applications WHERE id = ?", [log.application_id]);
      try {
        if (!app) throw new Error("Application no longer exists");
        const fields = fieldsFor(app);
        await send({
          to: log.to_email,
          cc: log.cc ? log.cc.split(",") : [],
          subject: fill(batch.subject, fields),
          text: fill(batch.body, fields),
        });
        await db.run("UPDATE email_logs SET status = 'sent', error = NULL, sent_at = ? WHERE id = ?", [
          new Date().toISOString(),
          log.id,
        ]);
      } catch (err) {
        await db.run("UPDATE email_logs SET status = 'failed', error = ? WHERE id = ?", [
          String(err.message).slice(0, 500),
          log.id,
        ]);
      }
      await pause(400);
    }
  } finally {
    running.delete(batchId);
  }
}

// Resume batches left pending by a restart
async function resumePending() {
  if (!configured()) return;
  const rows = await db.all("SELECT DISTINCT batch_id FROM email_logs WHERE status = 'pending'");
  rows.forEach((r) => processBatch(r.batch_id));
}

module.exports = {
  configured,
  send,
  fill,
  fieldsFor,
  memberEmails,
  sendConfirmation,
  processBatch,
  resumePending,
  isRunning: (id) => running.has(id),
};

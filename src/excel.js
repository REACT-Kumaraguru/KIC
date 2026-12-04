const ExcelJS = require("exceljs");
const config = require("./config");

const ist = (iso) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "";

function members(app) {
  try {
    return JSON.parse(app.members)
      .map((m) => (m.email ? `${m.name} <${m.email}>` : m.name))
      .join("; ");
  } catch {
    return "";
  }
}

// Writes the given applications to an .xlsx stream
async function writeApplications(apps, stream) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kovai Impact Challenge 2027";
  const ws = wb.addWorksheet("Applications", { views: [{ state: "frozen", ySplit: 1 }] });

  ws.columns = [
    { header: "Reference", key: "ref", width: 14 },
    { header: "Submitted (IST)", key: "submitted", width: 20 },
    { header: "Status", key: "status", width: 14 },
    { header: "Team", key: "team", width: 26 },
    { header: "Category", key: "category", width: 26 },
    { header: "Institution / company", key: "institution", width: 30 },
    { header: "City", key: "city", width: 16 },
    { header: "Lead name", key: "lead", width: 22 },
    { header: "Lead email", key: "email", width: 28 },
    { header: "Lead phone", key: "phone", width: 16 },
    { header: "Team size", key: "size", width: 10 },
    { header: "Members", key: "members", width: 40 },
    { header: "Problem area", key: "area", width: 24 },
    { header: "Stage", key: "stage", width: 18 },
    { header: "Problem", key: "problem", width: 60 },
    { header: "Proposed solution", key: "solution", width: 60 },
    { header: "PPT link", key: "ppt", width: 36 },
    { header: "Video link", key: "video", width: 36 },
    { header: "Notes", key: "notes", width: 40 },
  ];

  for (const a of apps) {
    let size = 1;
    try {
      size += JSON.parse(a.members).length;
    } catch {}
    ws.addRow({
      ref: a.ref,
      submitted: ist(a.created_at),
      status: config.titleOf("statuses", a.status),
      team: a.team_name,
      category: config.titleOf("categories", a.category),
      institution: a.institution,
      city: a.city,
      lead: a.lead_name,
      email: a.lead_email,
      phone: a.lead_phone,
      size,
      members: members(a),
      area: config.titleOf("areas", a.problem_area),
      stage: a.stage,
      problem: a.problem,
      solution: a.solution,
      ppt: a.ppt_url,
      video: a.video_url,
      notes: a.notes || "",
    });
  }

  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E4A37" } };
  ws.autoFilter = { from: "A1", to: { row: 1, column: ws.columns.length } };
  ws.eachRow((row, i) => {
    if (i > 1) row.alignment = { vertical: "top", wrapText: true };
  });

  await wb.xlsx.write(stream);
}

module.exports = { writeApplications };

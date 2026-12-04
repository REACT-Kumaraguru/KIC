// KIC 2027 admin portal
const $ = (id) => document.getElementById(id);

// Builds an element. All text goes through textContent, never innerHTML.
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "X-KIC": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/admin/login") {
    showLogin(data.error);
    throw new Error(data.error || "Please sign in.");
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

function setMsg(el, text, kind = "") {
  el.className = `form-status ${kind}`.trim();
  el.textContent = text;
}

const state = {
  me: null,
  cfg: null,
  apps: [],
  selected: new Map(), // id -> application
  open: new Set(),
  pollTimer: null,
};
const titleOf = (list, id) => (state.cfg[list].find((x) => x.id === id) || {}).title || id;

// ---------- Sign in ----------
function showLogin(message) {
  $("loading").hidden = true;
  $("app").hidden = true;
  $("admin-bar").hidden = true;
  $("login").hidden = false;
  setMsg($("login-msg"), message || "", "error");
  $("login-user").focus();
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("login-user").value.trim();
  const password = $("login-pass").value;
  if (!username || !password) return setMsg($("login-msg"), "Enter your username and password.", "error");
  try {
    await api("/api/admin/login", { method: "POST", body: { username, password } });
    $("login-pass").value = "";
    await start();
  } catch (err) {
    setMsg($("login-msg"), err.message, "error");
  }
});

$("sign-out").addEventListener("click", async () => {
  await api("/api/admin/logout", { method: "POST" }).catch(() => {});
  state.selected.clear();
  showLogin("");
});

async function start() {
  let data;
  try {
    data = await api("/api/admin/me");
  } catch {
    return;
  }
  state.me = data.user;
  state.cfg = data;
  $("loading").hidden = true;
  $("login").hidden = true;
  $("app").hidden = false;
  $("admin-bar").hidden = false;
  $("admin-who").textContent = `${data.user.name} · ${titleOf("roles", data.user.role)}`;

  fillSelect($("f-category"), data.categories);
  fillSelect($("f-area"), data.areas);
  fillSelect($("f-status"), data.statuses);
  $("u-role").replaceChildren(...data.assignableRoles.map((r) => h("option", { value: r }, titleOf("roles", r))));
  $("user-form").hidden = data.assignableRoles.length === 0;
  $("mail-off").hidden = data.mailConfigured;
  $("me-name").value = data.user.name;
  $("me-email").value = data.user.email;
  $("must-change").hidden = !data.user.mustChange;

  if (data.user.mustChange) selectPanel("account");
  else selectPanel("applications");
  loadApps();
}

function fillSelect(select, items) {
  const first = select.options[0];
  select.replaceChildren(first, ...items.map((x) => h("option", { value: x.id }, x.title)));
}

// ---------- Tabs ----------
const tabButtons = [...document.querySelectorAll(".admin-tabs [role=tab]")];
function selectPanel(name) {
  tabButtons.forEach((b) => b.setAttribute("aria-selected", b.dataset.panel === name));
  document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== `panel-${name}`));
  if (name === "email") {
    renderRecipients();
    loadBatches();
  } else stopPolling();
  if (name === "users") loadUsers();
}
tabButtons.forEach((b) => b.addEventListener("click", () => selectPanel(b.dataset.panel)));

// ---------- Submissions ----------
function filters() {
  return {
    q: $("f-q").value.trim(),
    category: $("f-category").value,
    area: $("f-area").value,
    status: $("f-status").value,
  };
}
const queryString = (obj) => new URLSearchParams(Object.entries(obj).filter(([, v]) => v)).toString();

async function loadApps() {
  const qs = queryString(filters());
  $("download").href = `/api/admin/applications.xlsx${qs ? `?${qs}` : ""}`;
  try {
    const data = await api(`/api/admin/applications${qs ? `?${qs}` : ""}`);
    state.apps = data.applications;
    renderStats(data.stats);
    renderApps();
    $("apps-msg").textContent = "";
  } catch (err) {
    $("apps-msg").className = "admin-msg error";
    $("apps-msg").textContent = err.message;
  }
}

function renderStats(stats) {
  $("badge-apps").textContent = stats.total;
  $("stats").replaceChildren(
    h("div", { class: "admin-stat total" }, h("b", {}, stats.total), h("span", {}, "Total submissions")),
    ...state.cfg.categories.map((c) => h("div", { class: "admin-stat" }, h("b", {}, stats.categories[c.id] || 0), h("span", {}, c.title))),
    h("div", { class: "admin-stat" }, h("b", {}, stats.statuses.shortlisted || 0), h("span", {}, "Shortlisted"))
  );
}

function renderApps() {
  const body = $("apps-body");
  if (!state.apps.length) {
    body.replaceChildren(h("tr", { class: "empty" }, h("td", { colspan: 9 }, "No submissions match.")));
  } else {
    body.replaceChildren(...state.apps.flatMap((a) => appRows(a)));
  }
  const allShown = state.apps.length > 0 && state.apps.every((a) => state.selected.has(a.id));
  $("select-all").checked = allShown;
  renderSelectionBar();
}

function appRows(a) {
  const isOpen = state.open.has(a.id);
  const row = h(
    "tr",
    { class: [isOpen && "open", state.selected.has(a.id) && "selected"].filter(Boolean).join(" ") },
    h(
      "td",
      { class: "check-col" },
      h("input", {
        type: "checkbox",
        "aria-label": `Select ${a.team}`,
        checked: state.selected.has(a.id),
        onchange: (e) => {
          if (e.target.checked) state.selected.set(a.id, a);
          else state.selected.delete(a.id);
          renderApps();
        },
      })
    ),
    h(
      "td",
      {},
      h(
        "button",
        {
          type: "button",
          class: "ref-btn",
          "aria-expanded": String(isOpen),
          onclick: () => {
            isOpen ? state.open.delete(a.id) : state.open.add(a.id);
            renderApps();
          },
        },
        a.ref
      )
    ),
    h("td", {}, fmtDate(a.createdAt)),
    h("td", {}, h("strong", {}, a.team), h("span", { class: "muted" }, `${a.institution}, ${a.city}`)),
    h("td", {}, titleOf("categories", a.category)),
    h("td", {}, titleOf("areas", a.area)),
    h("td", {}, a.lead, h("span", { class: "muted" }, a.email)),
    h("td", {}, a.members.length + 1),
    h("td", {}, h("span", { class: `pill pill-${a.status}` }, titleOf("statuses", a.status)))
  );
  return isOpen ? [row, detailRow(a)] : [row];
}

const safeLink = (url) => (/^https?:\/\//i.test(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url) : url);

function detailRow(a) {
  const status = h("select", { id: `st-${a.id}` }, ...state.cfg.statuses.map((s) => h("option", { value: s.id, selected: s.id === a.status }, s.title)));
  const notes = h("textarea", { id: `nt-${a.id}`, placeholder: "Internal notes (only admins see these)" });
  notes.value = a.notes;
  const msg = h("p", { class: "form-status" });
  const save = h(
    "button",
    {
      type: "button",
      class: "btn btn-primary btn-sm",
      onclick: async () => {
        try {
          const { application } = await api(`/api/admin/applications/${a.id}`, {
            method: "PATCH",
            body: { status: status.value, notes: notes.value },
          });
          Object.assign(a, application);
          if (state.selected.has(a.id)) state.selected.set(a.id, a);
          renderApps();
          loadApps();
        } catch (err) {
          setMsg(msg, err.message, "error");
        }
      },
    },
    "Save"
  );

  return h(
    "tr",
    { class: "detail" },
    h(
      "td",
      { colspan: 9 },
      h(
        "div",
        { class: "detail-grid" },
        h(
          "div",
          {},
          h("h3", {}, "Team"),
          h(
            "dl",
            {},
            h("dt", {}, "Team"), h("dd", {}, a.team),
            h("dt", {}, "Category"), h("dd", {}, titleOf("categories", a.category)),
            h("dt", {}, "Institution"), h("dd", {}, a.institution),
            h("dt", {}, "City"), h("dd", {}, a.city),
            h("dt", {}, "Stage"), h("dd", {}, a.stage),
            h("dt", {}, "Submitted"), h("dd", {}, fmtDate(a.createdAt))
          )
        ),
        h(
          "div",
          {},
          h("h3", {}, "Lead contact"),
          h(
            "dl",
            {},
            h("dt", {}, "Name"), h("dd", {}, a.lead),
            h("dt", {}, "Email"), h("dd", {}, h("a", { href: `mailto:${a.email}` }, a.email)),
            h("dt", {}, "Mobile"), h("dd", {}, h("a", { href: `tel:${a.phone.replace(/\s/g, "")}` }, a.phone))
          ),
          h("h3", { class: "spaced" }, `Members (${a.members.length})`),
          a.members.length ? h("ul", {}, ...a.members.map((m) => h("li", {}, m.email ? `${m.name} · ${m.email}` : m.name))) : h("p", { class: "muted" }, "Only the lead.")
        ),
        h(
          "div",
          {},
          h("h3", {}, "Links"),
          h("dl", {}, h("dt", {}, "PPT"), h("dd", {}, safeLink(a.ppt)), h("dt", {}, "Video"), h("dd", {}, safeLink(a.video)))
        ),
        h(
          "div",
          { class: "detail-text" },
          h("h3", {}, `Problem area: ${titleOf("areas", a.area)}`),
          h("h3", {}, "The problem"),
          h("p", {}, a.problem),
          h("h3", {}, "Proposed solution"),
          h("p", {}, a.solution)
        ),
        h(
          "div",
          { class: "review-box" },
          h("div", {}, h("label", { for: `st-${a.id}` }, "Status"), status),
          h("div", {}, h("label", { for: `nt-${a.id}` }, "Notes"), notes),
          h("div", {}, save, msg)
        )
      )
    )
  );
}

function renderSelectionBar() {
  const n = state.selected.size;
  $("selection-bar").hidden = n === 0;
  $("selection-count").textContent = `${n} team${n === 1 ? "" : "s"} selected`;
}

$("select-all").addEventListener("change", (e) => {
  state.apps.forEach((a) => (e.target.checked ? state.selected.set(a.id, a) : state.selected.delete(a.id)));
  renderApps();
});
$("clear-selection").addEventListener("click", () => {
  state.selected.clear();
  renderApps();
});
$("email-selected").addEventListener("click", () => selectPanel("email"));
$("refresh").addEventListener("click", loadApps);

let searchTimer;
$("f-q").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadApps, 250);
});
["f-category", "f-area", "f-status"].forEach((id) => $(id).addEventListener("change", loadApps));

// ---------- Email ----------
function renderRecipients() {
  const teams = [...state.selected.values()];
  $("recipient-count").textContent = teams.length
    ? `Sending to ${teams.length} team${teams.length === 1 ? "" : "s"}`
    : "No teams selected. Select teams on the Submissions tab first.";
  $("recipient-list").replaceChildren(...teams.map((a) => h("li", {}, `${a.team} (${a.ref}) · ${a.email}`)));
  $("mail-send").disabled = !teams.length || !state.cfg.mailConfigured;
  $("mail-test").disabled = !state.cfg.mailConfigured;
}

function readMessage() {
  return { subject: $("mail-subject").value.trim(), body: $("mail-body").value.trim(), mode: $("mail-mode").value };
}

$("email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = readMessage();
  const ids = [...state.selected.keys()];
  if (!msg.subject || !msg.body) return setMsg($("mail-msg"), "Add a subject and a message.", "error");
  if (!confirm(`Send this email to ${ids.length} team${ids.length === 1 ? "" : "s"}?`)) return;
  try {
    const { total } = await api("/api/admin/email/send", { method: "POST", body: { ...msg, ids } });
    setMsg($("mail-msg"), `Sending to ${total} team${total === 1 ? "" : "s"}. Progress is shown below.`, "success");
    state.selected.clear();
    renderRecipients();
    renderApps();
    loadBatches();
  } catch (err) {
    setMsg($("mail-msg"), err.message, "error");
  }
});

$("mail-test").addEventListener("click", async () => {
  const msg = readMessage();
  if (!msg.subject || !msg.body) return setMsg($("mail-msg"), "Add a subject and a message.", "error");
  try {
    const { to } = await api("/api/admin/email/test", { method: "POST", body: msg });
    setMsg($("mail-msg"), `Test sent to ${to}.`, "success");
  } catch (err) {
    setMsg($("mail-msg"), err.message, "error");
  }
});

const openBatches = new Set();
async function loadBatches() {
  stopPolling();
  try {
    const { batches } = await api("/api/admin/email/batches");
    const body = $("batches-body");
    if (!batches.length) {
      body.replaceChildren(h("tr", { class: "empty" }, h("td", { colspan: 5 }, "No emails sent yet.")));
    } else {
      const rows = [];
      for (const b of batches) {
        rows.push(batchRow(b));
        if (openBatches.has(b.id)) rows.push(await batchDetail(b));
      }
      body.replaceChildren(...rows);
    }
    if (batches.some((b) => b.pending > 0)) state.pollTimer = setTimeout(loadBatches, 3000);
  } catch {}
}
function stopPolling() {
  clearTimeout(state.pollTimer);
}

function batchRow(b) {
  const done = b.sent + b.failed;
  const cls = b.failed ? "progress bad" : done === b.total ? "progress good" : "progress";
  const label = `${b.sent} of ${b.total} sent${b.failed ? `, ${b.failed} failed` : ""}${b.pending ? " · sending…" : ""}`;
  return h(
    "tr",
    { class: openBatches.has(b.id) ? "open" : "" },
    h("td", {}, fmtDate(b.createdAt)),
    h(
      "td",
      {},
      h(
        "button",
        {
          type: "button",
          class: "ref-btn",
          onclick: () => {
            openBatches.has(b.id) ? openBatches.delete(b.id) : openBatches.add(b.id);
            loadBatches();
          },
        },
        b.subject
      )
    ),
    h("td", {}, b.createdBy),
    h("td", {}, b.mode === "lead_cc_members" ? `${b.total} (members in CC)` : b.total),
    h("td", {}, h("span", { class: cls }, label))
  );
}

async function batchDetail(b) {
  const { logs } = await api(`/api/admin/email/batches/${b.id}`);
  const retry =
    b.failed > 0
      ? h(
          "button",
          {
            type: "button",
            class: "btn btn-line btn-sm retry-btn",
            onclick: async () => {
              await api(`/api/admin/email/batches/${b.id}/retry`, { method: "POST" }).catch((err) => alert(err.message));
              loadBatches();
            },
          },
          `Retry ${b.failed} failed`
        )
      : null;
  return h(
    "tr",
    { class: "detail" },
    h(
      "td",
      { colspan: 5 },
      h(
        "table",
        { class: "mini-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "Team"), h("th", {}, "To"), h("th", {}, "CC"), h("th", {}, "Status"))),
        h(
          "tbody",
          {},
          ...logs.map((l) =>
            h(
              "tr",
              {},
              h("td", {}, l.team_name ? `${l.team_name} (${l.ref})` : "—"),
              h("td", {}, l.to_email),
              h("td", {}, l.cc ? l.cc.split(",").join(", ") : "—"),
              h("td", {}, h("span", { class: `status-${l.status}` }, l.status === "failed" ? `Failed: ${l.error || ""}` : l.status === "sent" ? `Sent ${fmtDate(l.sent_at)}` : "Pending"))
            )
          )
        )
      ),
      retry
    )
  );
}

// ---------- Users ----------
async function loadUsers() {
  try {
    const { users } = await api("/api/admin/users");
    $("users-body").replaceChildren(
      ...users.map((u) =>
        h(
          "tr",
          {},
          h("td", {}, h("strong", {}, u.username), u.id === state.me.id ? h("span", { class: "muted" }, "You") : null),
          h("td", {}, u.name),
          h("td", {}, u.email || "—"),
          h("td", {}, titleOf("roles", u.role)),
          h("td", {}, u.lastLoginAt ? fmtDate(u.lastLoginAt) : "Never"),
          h(
            "td",
            { class: "row-actions" },
            u.canManage
              ? [
                  h("button", { type: "button", class: "link-btn", onclick: () => resetUser(u) }, "Reset password"),
                  h("button", { type: "button", class: "link-btn danger", onclick: () => removeUser(u) }, "Remove"),
                ]
              : "—"
          )
        )
      )
    );
  } catch (err) {
    setMsg($("user-msg"), err.message, "error");
  }
}

function showPassword(username, password, verb) {
  $("password-for").textContent = `${verb} for ${username}. Share this temporary password with them securely:`;
  $("password-value").value = password;
  $("password-box").hidden = false;
  $("password-box").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("password-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("password-value").value);
    $("password-copy").textContent = "Copied";
  } catch {
    $("password-value").select();
  }
  setTimeout(() => ($("password-copy").textContent = "Copy"), 2000);
});

async function resetUser(u) {
  if (!confirm(`Reset the password for ${u.username}? They will be signed out.`)) return;
  try {
    const { password } = await api(`/api/admin/users/${u.id}/reset`, { method: "POST" });
    showPassword(u.username, password, "Password reset");
  } catch (err) {
    alert(err.message);
  }
}
async function removeUser(u) {
  if (!confirm(`Remove ${u.username}? This cannot be undone.`)) return;
  try {
    await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
    loadUsers();
  } catch (err) {
    alert(err.message);
  }
}

$("user-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    username: $("u-username").value.trim(),
    name: $("u-name").value.trim(),
    email: $("u-email").value.trim(),
    role: $("u-role").value,
  };
  try {
    const { username, password } = await api("/api/admin/users", { method: "POST", body });
    e.target.reset();
    setMsg($("user-msg"), `Added ${username}.`, "success");
    showPassword(username, password, "Account created");
    loadUsers();
  } catch (err) {
    setMsg($("user-msg"), err.message, "error");
  }
});

// ---------- My account ----------
$("me-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const { user } = await api("/api/admin/me", { method: "PUT", body: { name: $("me-name").value.trim(), email: $("me-email").value.trim() } });
    state.me = user;
    $("admin-who").textContent = `${user.name} · ${titleOf("roles", user.role)}`;
    setMsg($("me-msg"), "Saved.", "success");
  } catch (err) {
    setMsg($("me-msg"), err.message, "error");
  }
});

$("pw-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const current = $("pw-current").value;
  const next = $("pw-new").value;
  if (next.length < 10) return setMsg($("pw-msg"), "The new password must be at least 10 characters.", "error");
  if (next !== $("pw-repeat").value) return setMsg($("pw-msg"), "The new passwords do not match.", "error");
  try {
    await api("/api/admin/me/password", { method: "POST", body: { current, next } });
    e.target.reset();
    $("must-change").hidden = true;
    setMsg($("pw-msg"), "Password changed. Other devices have been signed out.", "success");
  } catch (err) {
    setMsg($("pw-msg"), err.message, "error");
  }
});

start();

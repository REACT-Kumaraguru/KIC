// Key dates (IST)
const OPENS = new Date("2026-12-01T00:00:00+05:30");
const DEADLINE = new Date("2026-12-15T23:59:59+05:30");
const EVENT_START = new Date("2027-01-05T08:00:00+05:30");
const EVENT_END = new Date("2027-01-07T15:30:00+05:30");
const DAY = 86400000;

// ---------- Mobile nav ----------
const toggle = document.querySelector(".nav-toggle");
const links = document.getElementById("nav-links");
toggle.addEventListener("click", () => {
  const open = links.classList.toggle("open");
  toggle.setAttribute("aria-expanded", open);
});
links.querySelectorAll("a").forEach((a) =>
  a.addEventListener("click", () => {
    links.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  })
);

// ---------- Hero status ----------
(function status() {
  const el = document.getElementById("app-status");
  const now = new Date();
  let text;
  if (now < OPENS) text = "Submissions open on 1 December 2026";
  else if (now <= DEADLINE) {
    const days = Math.ceil((DEADLINE - now) / DAY);
    text = `Submissions open · ${days} day${days === 1 ? "" : "s"} left (closes 15 Dec, 11:59 pm IST)`;
  } else if (now < EVENT_START) text = "Submissions closed · Grand finale on 5–7 January 2027";
  else if (now < EVENT_END) text = "The hackathon is live";
  else text = "Thank you for being part of KIC 2027";
  el.textContent = text;
  el.hidden = false;
})();

// ---------- Timeline progress ----------
(function timeline() {
  const now = new Date();
  const items = [...document.querySelectorAll(".timeline li")];
  const next = items.find((li) => new Date(li.dataset.date + "T23:59:59+05:30") >= now);
  items.forEach((li) => {
    if (li === next) li.classList.add("next");
    else if (new Date(li.dataset.date + "T23:59:59+05:30") < now) li.classList.add("done");
  });
})();

// ---------- Schedule tabs ----------
const tabs = [...document.querySelectorAll(".tabs [role=tab]")];
function selectTab(tab) {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  });
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (e) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    const t = tabs[(i + dir + tabs.length) % tabs.length];
    selectTab(t);
    t.focus();
  });
});
// Open the current day during the event
(function () {
  const now = new Date();
  if (now >= EVENT_START && now < EVENT_END) {
    const idx = Math.min(2, Math.floor((now - new Date("2027-01-05T00:00:00+05:30")) / DAY));
    selectTab(tabs[idx]);
  }
})();

// ---------- Team members ----------
const membersEl = document.getElementById("members");
const sizeEl = document.getElementById("team-size");

function renumber() {
  const rows = [...membersEl.children];
  rows.forEach((row, i) => {
    row.querySelector(".member-title").textContent = `Member ${i + 2}`;
  });
  sizeEl.textContent = `Team size: ${rows.length + 1} (including the lead)`;
}

function addMember() {
  const n = membersEl.children.length;
  const row = document.createElement("div");
  row.className = "member";
  row.innerHTML = `
    <p class="member-title"></p>
    <div class="field"><label for="m${n}-name">Name</label><input id="m${n}-name" name="member_name" required><p class="error"></p></div>
    <div class="field"><label for="m${n}-email">Email <span class="opt">(optional)</span></label><input id="m${n}-email" name="member_email" type="email"><p class="error"></p></div>
    <button type="button" class="member-remove">Remove</button>`;
  row.querySelector(".member-remove").addEventListener("click", () => {
    row.remove();
    renumber();
  });
  membersEl.appendChild(row);
  renumber();
  return row;
}
document.getElementById("add-member").addEventListener("click", () => addMember().querySelector("input").focus());
addMember();

// ---------- Form validation ----------
const form = document.getElementById("apply-form");
const statusEl = document.getElementById("form-status");

function errorFor(input) {
  if (input.type === "radio") return input.closest(".field").querySelector(".error");
  if (input.type === "checkbox") return input.closest(".consent").nextElementSibling;
  return input.closest(".field").querySelector(".error");
}

function message(input) {
  const v = input.validity;
  if (v.valueMissing) {
    if (input.type === "checkbox") return "Please confirm to continue.";
    if (input.type === "radio" || input.tagName === "SELECT") return "Please choose an option.";
    return "This field is required.";
  }
  if (v.typeMismatch && input.type === "email") return "Enter a valid email address.";
  if (v.typeMismatch && input.type === "url") return "Enter a full link starting with https://";
  if (v.patternMismatch) return "Enter a valid mobile number.";
  return "";
}

function check(input) {
  const msg = input.checkValidity() ? "" : message(input);
  const group = input.type === "radio" ? form.querySelectorAll(`[name="${input.name}"]`) : [input];
  group.forEach((el) => el.setAttribute("aria-invalid", !!msg));
  errorFor(input).textContent = msg;
  return !msg;
}

form.addEventListener("input", (e) => {
  if (e.target.getAttribute("aria-invalid") === "true") check(e.target);
});
form.addEventListener("change", (e) => {
  if (e.target.type === "radio" || e.target.type === "checkbox") check(e.target);
});
form.addEventListener("focusout", (e) => {
  if (e.target.matches("input:not([type=radio]):not([type=checkbox]), select, textarea") && e.target.value) check(e.target);
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  statusEl.className = "form-status";
  statusEl.textContent = "";

  const fields = [...form.querySelectorAll("input, select, textarea")];
  const seenRadio = new Set();
  let firstBad = null;
  fields.forEach((f) => {
    if (f.type === "radio") {
      if (seenRadio.has(f.name)) return;
      seenRadio.add(f.name);
    }
    if (!check(f) && !firstBad) firstBad = f;
  });

  if (firstBad) {
    statusEl.className = "form-status error";
    statusEl.textContent = "Please fix the highlighted fields.";
    firstBad.focus();
    return;
  }

  if (new Date() > DEADLINE) {
    statusEl.className = "form-status error";
    statusEl.textContent = "Submissions closed on 15 December 2026.";
    return;
  }

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Submitting…";

  // TODO: send the entry to your backend, for example:
  // await fetch("https://formspree.io/f/XXXX", { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });

  document.getElementById("success-team").textContent = form.team.value.trim();
  form.hidden = true;
  const done = document.getElementById("form-success");
  done.hidden = false;
  done.querySelector("h3").focus();
});

// ---------- Reveal on scroll ----------
const revealEls = document.querySelectorAll(".note, .card, .timeline li, .criteria li, .submit-item, .faq details");
if ("IntersectionObserver" in window) {
  revealEls.forEach((el) => el.classList.add("reveal"));
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add("in");
          io.unobserve(en.target);
        }
      }),
    { threshold: 0.1 }
  );
  revealEls.forEach((el) => io.observe(el));
}

const SUPABASE_URL = "https://eilhtrxgzxsygqfgohax.supabase.co";
const SUPABASE_KEY = "sb_publishable_khpjFJLqt39H-Pb9vVyVwQ_75v8mhsv";
const SESSION_KEY = "trainer-crm-supabase-session";
const KEY = "howe-work-board-v1",
  pad = (n) => String(n).padStart(2, "0"),
  dateKey = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
let notes = [],
  view = new Date(),
  editingId = null,
  session = null,
  currentUser = null,
  currentTrainer = null,
  isAdmin = false,
  adminTrainers = [],
  adminMode = "edit",
  crmSettings = {
    booking_notice_months: 1,
    booking_notice_days: 15,
    rest_days: [0],
    booking_warning_message: "The **marketing team needs time to promote** the training. Please submit training requests early.",
    allow_holiday_booking: false,
    allow_rest_day_booking: false,
    allow_blocked_date_booking: false,
  },
  holidays = [],
  blockedDates = [],
  backupSettings = null;
const TRAINING_TYPES = [
  "AutoCount Accounting", "AutoCount Stock", "AutoCount POS", "Payroll",
  "AI Training", "Leadership", "Marketing", "Other",
];
const SARAWAK_2027_HOLIDAYS = [
  ["2027-01-01", "New Year's Day"],
  ["2027-02-06", "Chinese New Year"],
  ["2027-02-07", "Chinese New Year (Day 2)"],
  ["2027-02-08", "Chinese New Year Replacement Holiday"],
  ["2027-03-10", "Hari Raya Aidilfitri"],
  ["2027-03-11", "Hari Raya Aidilfitri (Day 2)"],
  ["2027-03-26", "Good Friday"],
  ["2027-05-01", "Labour Day"],
  ["2027-05-17", "Hari Raya Aidiladha"],
  ["2027-05-20", "Wesak Day"],
  ["2027-06-01", "Gawai Dayak"],
  ["2027-06-02", "Gawai Dayak (Day 2)"],
  ["2027-06-06", "Awal Muharam"],
  ["2027-06-07", "Agong's Birthday / Awal Muharram Holiday"],
  ["2027-07-22", "Sarawak Independence Day"],
  ["2027-08-15", "Maulidur Rasul"],
  ["2027-08-16", "Maulidur Rasul Replacement Holiday"],
  ["2027-08-31", "National Day"],
  ["2027-09-16", "Malaysia Day"],
  ["2027-10-09", "Birthday of the Governor of Sarawak"],
  ["2027-12-25", "Christmas Day"],
];
view.setDate(1);
const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s || "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const statusName = (s) =>
  !s
    ? ""
    : {
        new: "New",
        "in-progress": "In Progress",
        urgent: "Urgent",
        finished: "Finished",
        other: "Other",
      }[s] || "Other";
function formatTime(value) {
  if (!value) return "";
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${pad(minute)} ${suffix}`;
}
function durationLabel(note) {
  if (note.sessionType === "custom")
    return `${formatTime(note.startTime)}–${formatTime(note.endTime)}`;
  return note.sessionType === "half_day" ? "Half day" : "Full day";
}
const approvalName = (value) =>
  ({ pending: "Pending", approved: "Approved", rejected: "Rejected" })[value] || "Pending";
const trainerColor = (n) => n.color || "#2f78c4";
function colorWash(hex, alpha = 0.14) {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return "rgba(47,120,196,.14)";
  const value = parseInt(clean, 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}
function showNotice(message, error = false) {
  const el = $("#notice");
  el.textContent = message;
  el.classList.add("show");
  el.style.background = error ? "#ffe4e4" : "#e3f4e9";
  el.style.color = error ? "#8d2727" : "#21673c";
  setTimeout(() => el.classList.remove("show"), 4500);
}
async function request(path, options = {}, authenticated = true) {
  const headers = {
    apikey: SUPABASE_KEY,
    "content-type": "application/json",
    ...(options.headers || {}),
  };
  if (authenticated && session?.access_token)
    headers.Authorization = `Bearer ${session.access_token}`;
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(
      detail.message || detail.msg || detail.error_description || detail.error ||
        "Unable to connect to the CRM database",
    );
  }
  if (response.status === 204) return null;
  const responseText = await response.text();
  if (!responseText.trim()) return null;
  return JSON.parse(responseText);
}

const eq = (value) => encodeURIComponent(`eq.${value}`);

async function findOrSaveTrainer(name, color) {
  const found = await request(
    `/rest/v1/trainers?select=id,name,color&name=${eq(name)}&limit=1`,
  );
  if (found[0]) {
    if (found[0].color !== color)
      await request(`/rest/v1/trainers?id=${eq(found[0].id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ color }),
      });
    return found[0].id;
  }
  const created = await request("/rest/v1/trainers", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ name, color }),
  });
  return created[0].id;
}

async function findOrSaveCompany(data) {
  if (!data.company) return null;
  const found = await request(
    `/rest/v1/companies?select=id&company_name=${eq(data.company)}&limit=1`,
  );
  const values = {
    company_name: data.company,
    contact_person: data.contact || null,
    phone: data.phone || null,
    email: data.email || null,
    location: data.location || null,
    google_maps_url: data.location
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([data.company, data.location].filter(Boolean).join(", "))}`
      : null,
  };
  if (found[0]) {
    await request(`/rest/v1/companies?id=${eq(found[0].id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(values),
    });
    return found[0].id;
  }
  const created = await request("/rest/v1/companies", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  return created[0].id;
}

async function readSchedule(id) {
  const filter = id ? `&id=${eq(id)}` : "";
  return request(
    `/rest/v1/schedule_entries?select=*,trainer:trainers(id,name,color),company:companies(id,company_name,contact_person,email,phone,location,google_maps_url),approval_note:schedule_approval_notes(note)&order=start_date.desc${filter}`,
  );
}

async function saveSchedule(data, id = null) {
  const trainerId = currentTrainer && !isAdmin
    ? currentTrainer.id
    : await findOrSaveTrainer(data.trainer, data.color);
  const companyId = await findOrSaveCompany(data);
  const values = {
    title: data.title,
    content: data.content || null,
    start_date: data.dateKey,
    end_date: data.endDate || data.dateKey,
    session_type: data.sessionType || "full_day",
    start_time: data.sessionType === "custom" ? data.startTime : null,
    end_time: data.sessionType === "custom" ? data.endTime : null,
    trainer_id: trainerId,
    company_id: companyId,
    location: data.location || null,
    email: data.email || null,
    status: data.status === "in-progress" ? "in_progress" : data.status || null,
    custom_color: data.color,
    approval_status: isAdmin
      ? data.approvalStatus || "approved"
      : "pending",
    rejection_reason: isAdmin
      ? data.rejectionReason || null
      : null,
    late_booking: Boolean(data.lateBooking),
  };
  if (id)
    await request(`/rest/v1/schedule_entries?id=${eq(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(values),
    });
  else {
    const created = await request("/rest/v1/schedule_entries", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(values),
    });
    id = created[0].id;
  }
  return normalise((await readSchedule(id))[0]);
}

async function api(path, options = {}) {
  const method = options.method || "GET";
  if (path === "/api/notes" && method === "GET") return readSchedule();
  if (path === "/api/notes" && method === "POST")
    return saveSchedule(JSON.parse(options.body));
  if (path === "/api/import" && method === "POST") {
    const incoming = JSON.parse(options.body).notes || [];
    for (const item of incoming) await saveSchedule(item);
    return readSchedule();
  }
  const id = decodeURIComponent(path.split("/").pop());
  if (method === "PUT") return saveSchedule(JSON.parse(options.body), id);
  if (method === "DELETE")
    return request(`/rest/v1/schedule_entries?id=${eq(id)}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
  throw new Error("Unsupported CRM request");
}
function normalise(n) {
  return {
    id: n.id,
    title: n.title || "",
    content: n.content || "",
    dateKey: n.start_date || n.dateKey || "",
    endDate: n.end_date || n.start_date || n.endDate || n.dateKey || "",
    sessionType: n.session_type || n.sessionType || "full_day",
    startTime: (n.start_time || n.startTime || "").slice(0, 5),
    endTime: (n.end_time || n.endTime || "").slice(0, 5),
    approvalStatus: n.approval_status || n.approvalStatus || "pending",
    rejectionReason: n.rejection_reason || n.rejectionReason || "",
    approvalNote: n.approval_note?.note || n.approvalNote || "",
    lateBooking: Boolean(n.late_booking ?? n.lateBooking),
    status: (n.status || "").replace("in_progress", "in-progress"),
    trainer: n.trainer?.name || n.trainer || "",
    trainerId: n.trainer?.id || n.trainer_id || n.trainerId || "",
    color: n.custom_color || n.trainer?.color || n.color || "#2f78c4",
    company: n.company?.company_name || n.company || "",
    contact: n.company?.contact_person || n.contact || "",
    phone: n.company?.phone || n.phone || "",
    email: n.email || n.company?.email || "",
    location: n.location || n.company?.location || "",
    createdAt: n.created_at || n.createdAt,
    updatedAt: n.updated_at || n.updatedAt,
  };
}
async function loadNotes() {
  try {
    notes = (await api("/api/notes")).map(normalise);
    const local = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (
      !notes.length &&
      local.length &&
      !localStorage.getItem("crm-cloud-imported")
    ) {
      const imported = local.map((n) => ({
        title: n.title || n.text || "Untitled note",
        company: n.company || "",
        contact: n.contact || "",
        phone: n.phone || "",
        email: n.email || "",
        location: n.location || "",
        status: n.status || "new",
        dateKey: n.dateKey || new Date().toISOString().slice(0, 10),
        content: n.content || "",
        trainer: n.trainer || "",
        color: n.color || "#2f78c4",
      }));
      notes = (
        await api("/api/import", {
          method: "POST",
          body: JSON.stringify({ notes: imported }),
        })
      ).map(normalise);
      localStorage.setItem("crm-cloud-imported", "1");
      showNotice("Your existing notes were moved to cloud storage.");
    }
    render();
    const today = new Date(),
      upcomingLimit = new Date(today);
    upcomingLimit.setDate(today.getDate() + 7);
    const todayKey = dateKey(today),
      limitKey = dateKey(upcomingLimit),
      upcoming = notes.filter(
        (n) => n.dateKey >= todayKey && n.dateKey <= limitKey,
      ).length;
    if (upcoming)
      showNotice(
        `Reminder: ${upcoming} training session${upcoming === 1 ? " is" : "s are"} scheduled within the next 7 days.`,
      );
  } catch (e) {
    showNotice(e.message, true);
  }
}
async function loadCalendarSettings() {
  const [settingsRows, holidayRows, blockedRows] = await Promise.all([
    request("/rest/v1/crm_settings?select=booking_notice_months,booking_notice_days,rest_days,booking_warning_message,allow_holiday_booking,allow_rest_day_booking,allow_blocked_date_booking&id=eq.1&limit=1"),
    request("/rest/v1/public_holidays?select=holiday_date,name,local_name,source,region&order=holiday_date.asc"),
    request("/rest/v1/blocked_dates?select=id,blocked_date,reason&order=blocked_date.asc"),
  ]);
  crmSettings = settingsRows[0] || crmSettings;
  holidays = holidayRows || [];
  blockedDates = blockedRows || [];
}
function addNoticePeriod(value) {
  const [year, month, day] = value.split("-").map(Number);
  const minimum = new Date();
  minimum.setHours(0, 0, 0, 0);
  minimum.setMonth(minimum.getMonth() + Number(crmSettings.booking_notice_months || 0));
  minimum.setDate(minimum.getDate() + Number(crmSettings.booking_notice_days || 0));
  return { selected: new Date(year, month - 1, day), minimum };
}
function holidayConflicts(from, to) {
  return holidays.filter((holiday) => holiday.holiday_date >= from && holiday.holiday_date <= to);
}
function blockedConflicts(from, to) {
  const results = blockedDates
    .filter((item) => item.blocked_date >= from && item.blocked_date <= to)
    .map((item) => `${item.blocked_date} – ${item.reason}`);
  const cursor = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const restDays = crmSettings.rest_days || [0];
  while (cursor <= end) {
    if (restDays.includes(cursor.getDay()))
      results.push(`${dateKey(cursor)} – Weekly rest day`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return [...new Set(results)];
}
function bookingWarnings(from, to) {
  const { selected, minimum } = addNoticePeriod(from);
  const warnings = [];
  let prohibited = false;
  if (selected < minimum) {
    warnings.push(`${crmSettings.booking_warning_message || "Please submit training requests early."}\n\nThis request is earlier than the required **${crmSettings.booking_notice_months || 0} month(s) and ${crmSettings.booking_notice_days || 0} day(s)** notice. The recommended earliest date is **${minimum.toLocaleDateString("en-MY")}**.`);
  }
  const clashes = holidayConflicts(from, to);
  if (clashes.length) {
    warnings.push(`The selected dates include **public holiday(s)**: ${clashes.map((item) => `${item.holiday_date} – ${item.local_name || item.name}`).join(", ")}.`);
    if (!crmSettings.allow_holiday_booking) prohibited = true;
  }
  const specific = blockedDates.filter((item) => item.blocked_date >= from && item.blocked_date <= to);
  if (specific.length) {
    warnings.push(`The selected dates include **specifically blocked date(s)**: ${specific.map((item) => `${item.blocked_date} – ${item.reason}`).join(", ")}.`);
    if (!crmSettings.allow_blocked_date_booking) prohibited = true;
  }
  const restDays = blockedConflicts(from, to).filter((item) => item.endsWith("Weekly rest day"));
  if (restDays.length) {
    warnings.push(`The selected dates include **weekly rest day(s)**: ${restDays.join(", ")}.`);
    if (!crmSettings.allow_rest_day_booking) prohibited = true;
  }
  return { warnings, prohibited };
}
function formatWarningText(value) {
  return esc(value)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
}
function showBookingWarning(messages, prohibited) {
  return new Promise((resolve) => {
    const dialog = $("#bookingWarningDialog");
    $("#bookingWarningTitle").textContent = prohibited ? "This date is unavailable" : "Please review this request";
    $("#bookingWarningBody").innerHTML = messages.map(formatWarningText).join("");
    $("#bookingBlockedMessage").hidden = !prohibited;
    $("#proceedBookingWarning").hidden = prohibited;
    const finish = (result) => {
      dialog.close();
      resolve(result);
    };
    $("#cancelBookingWarning").onclick = () => finish(false);
    $("#proceedBookingWarning").onclick = () => finish(true);
    dialog.oncancel = (event) => { event.preventDefault(); finish(false); };
    dialog.showModal();
  });
}
function filtered() {
  const q = $("#search").value.trim().toLowerCase(),
    status = $("#statusFilter").value;
  return notes.filter(
    (n) =>
      n.approvalStatus !== "rejected" &&
      (status === "all" || n.status === status) &&
      (!q ||
        [
          n.title,
          n.trainer,
          n.company,
          n.contact,
          n.phone,
          n.email,
          n.location,
          n.content,
        ].some((v) =>
          String(v || "")
            .toLowerCase()
            .includes(q),
        )),
  );
}
function renderDashboard() {
  const today = dateKey(new Date()),
    monthPrefix = `${view.getFullYear()}-${pad(view.getMonth() + 1)}`;
  $("#countNew").textContent = notes.filter((n) =>
    n.dateKey?.startsWith(monthPrefix),
  ).length;
  $("#countProgress").textContent = notes.filter(
    (n) => n.dateKey >= today,
  ).length;
}
function render() {
  renderDashboard();
  renderNotifications();
  $("#monthTitle").textContent = view.toLocaleDateString("en-MY", {
    month: "long",
    year: "numeric",
  });
  $("#monthPicker").value = `${view.getFullYear()}-${pad(view.getMonth() + 1)}`;
  const first = new Date(view.getFullYear(), view.getMonth(), 1),
    offset = (first.getDay() + 6) % 7,
    start = new Date(view.getFullYear(), view.getMonth(), 1 - offset),
    today = dateKey(new Date()),
    list = filtered();
  let html = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = dateKey(d),
      holiday = holidays.find((item) => item.holiday_date === key),
      blocked = blockedDates.find((item) => item.blocked_date === key),
      weeklyRest = (crmSettings.rest_days || [0]).includes(d.getDay()),
      items = list.filter((n) => n.dateKey <= key && (n.endDate || n.dateKey) >= key);
    html += `<div class="day ${d.getMonth() !== view.getMonth() ? "out" : ""} ${key === today ? "today" : ""} ${holiday ? "holiday" : ""} ${blocked || weeklyRest ? "blocked" : ""}" data-date="${key}"><div class="day-head"><span class="day-number">${d.getDate()}</span><button class="add-day" data-add="${key}" aria-label="Add note on ${key}">+</button></div>${holiday ? `<span class="holiday-label" title="${esc(holiday.local_name || holiday.name)}">Holiday · ${esc(holiday.local_name || holiday.name)}</span>` : ""}${blocked || weeklyRest ? `<span class="blocked-label" title="${esc(blocked?.reason || "Weekly rest day")}">Unavailable · ${esc(blocked?.reason || "Rest day")}</span>` : ""}<div class="entries">${items
      .slice(0, 3)
      .map((n) => {
        const color = trainerColor(n);
        const compact = items.length > 1;
        return compact
          ? `<button class="entry compact" title="${esc(n.title)} · ${esc(n.trainer)} · ${esc(approvalName(n.approvalStatus))}" style="border-left-color:${color};background:${colorWash(color)}" data-id="${n.id}"><strong>${esc(n.title)}</strong></button>`
          : `<button class="entry" style="border-left-color:${color};background:${colorWash(color)}" data-id="${n.id}"><strong>${esc(n.title)}</strong><span>${esc(durationLabel(n))} · ${esc(approvalName(n.approvalStatus))}</span><span class="trainer-name"><i class="trainer-dot" style="background:${color}"></i>${esc(n.trainer || "Trainer not set")}</span>${n.company ? `<span>${esc(n.company)}</span>` : ""}${n.status ? `<span class="status-label">${esc(statusName(n.status))}</span>` : ""}</button>`;
      })
      .join(
        "",
      )}${items.length > 3 ? `<div class="more">+${items.length - 3} more</div>` : ""}</div></div>`;
  }
  $("#calendar").innerHTML = html;
  const old = list.filter((n) => !n.dateKey);
  $("#unscheduled").hidden = !old.length;
  $("#unscheduledList").innerHTML = old
    .map((n) => {
      const color = trainerColor(n);
      return `<button class="entry" style="border-left-color:${color};background:${colorWash(color)}" data-id="${n.id}"><strong>${esc(n.title)}</strong><span class="trainer-name"><i class="trainer-dot" style="background:${color}"></i>${esc(n.trainer || "Trainer not set")}</span>${n.company ? `<span>${esc(n.company)}</span>` : ""}</button>`;
    })
    .join("");
  bindCards();
}
function relevantNotifications() {
  const relevant = isAdmin
    ? notes.filter((note) => note.approvalStatus === "pending")
    : notes.filter((note) => note.trainerId === currentTrainer?.id);
  return relevant.sort((a, b) =>
    String(b.updatedAt || b.createdAt || b.dateKey).localeCompare(
      String(a.updatedAt || a.createdAt || a.dateKey),
    ),
  );
}
function notificationDateHtml(note) {
  const parse = (value) => {
    const [year, month, day] = String(value || "").split("-").map(Number);
    const date = new Date(year, (month || 1) - 1, day || 1);
    return {
      day: pad(day || 1),
      month: date.toLocaleDateString("en-MY", { month: "short" }).toUpperCase(),
      year: String(year || ""),
    };
  };
  const start = parse(note.dateKey);
  const end = parse(note.endDate || note.dateKey);
  const range = note.endDate && note.endDate !== note.dateKey
    ? `<span class="notification-range">TO ${esc(end.day)} ${esc(end.month)}${end.year !== start.year ? ` ${esc(end.year)}` : ""}</span>`
    : "";
  return `<div class="notification-date"><span class="notification-day">${esc(start.day)}</span><span class="notification-month">${esc(start.month)}</span><span class="notification-year">${esc(start.year)}</span>${range}</div>`;
}
function renderNotifications() {
  const items = relevantNotifications();
  const attention = isAdmin
    ? items.length
    : items.filter((item) => item.approvalStatus === "rejected").length;
  const badge = $("#notificationBadge");
  badge.hidden = !attention;
  badge.textContent = attention > 99 ? "99+" : String(attention);
  $("#notificationTitle").textContent = isAdmin
    ? "Pending training approvals"
    : "My training status";
  $("#notificationList").innerHTML = items.length
    ? items.map((note) =>
        `<button class="notification-item ${esc(note.approvalStatus)}" type="button" data-notification-id="${note.id}">${notificationDateHtml(note)}<div class="notification-content"><div class="notification-heading"><strong class="notification-topic">${esc(note.title)}</strong><span class="notification-status">${esc(approvalName(note.approvalStatus))}</span></div><span class="notification-duration">${esc(durationLabel(note))}</span>${note.approvalStatus === "rejected" && note.rejectionReason ? `<span class="notification-reason">Reason: ${esc(note.rejectionReason)}</span>` : ""}</div></button>`,
      ).join("")
    : '<div class="notification-empty">No training notifications.</div>';
  document.querySelectorAll("[data-notification-id]").forEach((button) => {
    button.onclick = () => {
      $("#notificationDialog").close();
      openForm(button.dataset.notificationId);
    };
  });
}
function bindCards() {
  document.querySelectorAll("[data-add]").forEach(
    (b) =>
      (b.onclick = (e) => {
        e.stopPropagation();
        openForm(null, b.dataset.add);
      }),
  );
  document
    .querySelectorAll("[data-id]")
    .forEach((b) => (b.onclick = () => openForm(b.dataset.id)));
  document.querySelectorAll(".day").forEach(
    (d) =>
      (d.onclick = (e) => {
        if (e.target === d) openForm(null, d.dataset.date);
      }),
  );
}
function setVal(id, v) {
  $(id).value = v || "";
}
function canEdit(n) {
  if (isAdmin) return true;
  if (!currentTrainer) return false;
  return !n || n.trainerId === currentTrainer.id;
}
function openForm(id = null, date = "") {
  editingId = id;
  const n = notes.find((x) => x.id === id);
  const editable = canEdit(n);
  $("#dialogTitle").textContent = n
    ? editable ? "Edit training schedule" : "View training schedule"
    : "Add training schedule";
  setVal("#noteTitle", n?.title);
  setVal("#noteTrainer", n?.trainer || currentTrainer?.name);
  setVal("#noteColor", n?.color || currentTrainer?.color || "#2f78c4");
  setVal("#noteCompany", n?.company);
  setVal("#noteContact", n?.contact);
  setVal("#notePhone", n?.phone);
  setVal("#noteEmail", n?.email);
  setVal("#noteLocation", n?.location);
  setVal("#noteStatus", n?.status ?? "");
  setVal("#noteDate", n?.dateKey || date || dateKey(new Date()));
  setVal("#noteEndDate", n?.endDate || n?.dateKey || date || dateKey(new Date()));
  setVal("#noteSessionType", n?.sessionType || "full_day");
  setVal("#noteStartTime", n?.startTime || "08:30");
  setVal("#noteEndTime", n?.endTime || "17:00");
  updateTimeFields();
  setVal("#noteContent", n?.content);
  document.querySelectorAll(".profile-extra").forEach((field) => {
    field.hidden = !isAdmin;
  });
  const editFields = [
    "#noteTitle", "#noteTrainer", "#noteColor", "#noteCompany",
    "#noteContact", "#notePhone", "#noteEmail", "#noteLocation",
    "#noteStatus", "#noteDate", "#noteEndDate", "#noteSessionType",
    "#noteStartTime", "#noteEndTime", "#noteContent",
  ];
  editFields.forEach((selector) => { $(selector).disabled = !editable; });
  if (editable && currentTrainer && !isAdmin) {
    $("#noteTrainer").disabled = true;
    $("#noteColor").disabled = true;
  }
  $("#viewOnlyMessage").hidden = editable;
  $("#saveNote").hidden = !editable;
  $("#deleteNote").hidden = !n || !editable;
  updateLinks();
  renderHistory(n);
  renderApproval(n);
  $("#noteDialog").showModal();
  $("#noteTitle").focus();
}
function renderApproval(note) {
  const panel = $("#approvalPanel");
  panel.hidden = !note;
  if (!note) return;
  const status = note.approvalStatus || "pending";
  const badge = $("#approvalBadge");
  badge.textContent = approvalName(status);
  badge.className = `approval-badge approval-${status}`;
  $("#approvalActions").hidden = !isAdmin;
  $("#approvalNoteEditor").hidden = !isAdmin;
  $("#approvalNoteInput").value = note.approvalNote || "";
  const privateNote = $("#approvalPrivateNote");
  const mayViewPrivateNote = isAdmin || note.trainerId === currentTrainer?.id;
  privateNote.hidden = !note.approvalNote || !mayViewPrivateNote;
  $("#approvalPrivateNoteText").textContent = note.approvalNote || "";
  const reason = $("#approvalReason");
  reason.hidden = status !== "rejected" || !note.rejectionReason;
  reason.textContent = note.rejectionReason
    ? `Reason: ${note.rejectionReason}`
    : "";
}
function updateLinks() {
  const company = $("#noteCompany").value.trim(),
    location = $("#noteLocation").value.trim(),
    mapQuery = [company, location].filter(Boolean).join(", "),
    map = $("#mapLink");
  map.hidden = !mapQuery;
  map.href = mapQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : "#";
  const phone = $("#notePhone").value.replace(/\D/g, ""),
    wa = $("#whatsappLink"),
    title = $("#noteTitle").value.trim(),
    contact = $("#noteContact").value.trim();
  wa.hidden = !phone;
  const message = `Hi${contact ? " " + contact : ""}, this is Howe from Accountsoft. I would like to confirm the training schedule for ${title || "the training programme"}.`;
  wa.href = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : "#";
}
function renderHistory(current) {
  const box = $("#history"),
    company = current?.company?.trim().toLowerCase();
  if (!isAdmin) {
    box.hidden = true;
    return;
  }
  if (!company) {
    box.hidden = true;
    return;
  }
  const history = notes
    .filter(
      (n) => n.id !== current.id && n.company?.trim().toLowerCase() === company,
    )
    .sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)));
  box.hidden = !history.length;
  $("#historyList").innerHTML = history
    .map(
      (n) =>
        `<div class="history-item"><strong>${esc(n.dateKey || "No date")} · ${esc(n.title)}</strong><br>${esc(statusName(n.status))}${n.content ? ` — ${esc(n.content)}` : ""}</div>`,
    )
    .join("");
}
async function saveCurrent(e) {
  e.preventDefault();
  const existing = notes.find((n) => n.id === editingId);
  if (!canEdit(existing)) {
    showNotice("You cannot edit another trainer’s schedule.", true);
    return;
  }
  const title = $("#noteTitle").value.trim(),
    trainer = $("#noteTrainer").value.trim(),
    date = $("#noteDate").value,
    endDate = $("#noteEndDate").value,
    sessionType = $("#noteSessionType").value;
  if (!title || !trainer || !date || !endDate) {
    (!title
      ? $("#noteTitle")
      : !trainer
        ? $("#noteTrainer")
        : !date
          ? $("#noteDate")
          : $("#noteEndDate")
    ).reportValidity();
    return;
  }
  if (endDate < date) {
    showNotice("The To date cannot be earlier than the From date.", true);
    $("#noteEndDate").focus();
    return;
  }
  if (
    sessionType === "custom" &&
    (!$("#noteStartTime").value || !$("#noteEndTime").value ||
      $("#noteEndTime").value <= $("#noteStartTime").value)
  ) {
    showNotice("Please enter a valid start and end time.", true);
    return;
  }
  const warningResult = bookingWarnings(date, endDate);
  if (warningResult.warnings.length) {
    const proceed = await showBookingWarning(warningResult.warnings, warningResult.prohibited);
    if (!proceed) return;
  }
  const data = {
    title,
    trainer,
    color: $("#noteColor").value,
    company: $("#noteCompany").value.trim(),
    contact: $("#noteContact").value.trim(),
    phone: $("#notePhone").value.trim(),
    email: $("#noteEmail").value.trim(),
    location: $("#noteLocation").value.trim(),
    status: $("#noteStatus").value,
    dateKey: date,
    endDate,
    sessionType,
    startTime: $("#noteStartTime").value,
    endTime: $("#noteEndTime").value,
    content: $("#noteContent").value.trim(),
    approvalStatus: existing?.approvalStatus || (isAdmin ? "approved" : "pending"),
    rejectionReason: existing?.rejectionReason || "",
    lateBooking: addNoticePeriod(date).selected < addNoticePeriod(date).minimum,
  };
  try {
    const saved = await api(
      editingId ? `/api/notes/${editingId}` : "/api/notes",
      { method: editingId ? "PUT" : "POST", body: JSON.stringify(data) },
    );
    if (editingId)
      notes = notes.map((n) => (n.id === editingId ? normalise(saved) : n));
    else notes.push(normalise(saved));
    const [y, m] = date.split("-").map(Number);
    view = new Date(y, m - 1, 1);
    $("#noteDialog").close();
    render();
    showNotice("Training schedule saved and synced.");
  } catch (err) {
    showNotice(err.message, true);
  }
}
async function deleteCurrent() {
  const existing = notes.find((n) => n.id === editingId);
  if (!editingId || !canEdit(existing)) return;
  if (!confirm("Delete this training schedule?")) return;
  try {
    await api(`/api/notes/${editingId}`, { method: "DELETE" });
    notes = notes.filter((n) => n.id !== editingId);
    $("#noteDialog").close();
    render();
    showNotice("Training schedule deleted.");
  } catch (err) {
    showNotice(err.message, true);
  }
}
function exportCsv() {
  const headers = [
      "Date",
      "To Date",
      "Duration",
      "Start Time",
      "End Time",
      "Approval",
      "Rejection Reason",
      "Trainer",
      "Colour",
      "Status",
      "Title",
      "Company",
      "Contact",
      "Phone",
      "Email",
      "Location",
      "Details",
    ],
    rows = filtered().map((n) => [
      n.dateKey,
      n.endDate,
      durationLabel(n),
      n.startTime,
      n.endTime,
      approvalName(n.approvalStatus),
      n.rejectionReason,
      n.trainer,
      n.color,
      statusName(n.status),
      n.title,
      n.company,
      n.contact,
      n.phone,
      n.email,
      n.location,
      n.content,
    ]);
  const csv = [headers, ...rows]
      .map((r) =>
        r.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(","),
      )
      .join("\r\n"),
    blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
    a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Trainer-Schedule-${dateKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
$("#add").onclick = () => {
  if (!isAdmin && !currentTrainer) {
    showNotice("Your login is not linked to a trainer profile yet.", true);
    return;
  }
  openForm();
};
$("#prev").onclick = () => {
  view.setMonth(view.getMonth() - 1);
  render();
};
$("#next").onclick = () => {
  view.setMonth(view.getMonth() + 1);
  render();
};
$("#today").onclick = () => {
  view = new Date();
  view.setDate(1);
  render();
};
$("#monthPicker").onchange = (e) => {
  const [y, m] = e.target.value.split("-").map(Number);
  if (y && m) {
    view = new Date(y, m - 1, 1);
    render();
  }
};
$("#search").oninput = render;
$("#statusFilter").onchange = render;
$("#exportCsv").onclick = exportCsv;
$("#openNotifications").onclick = () => {
  renderNotifications();
  $("#notificationDialog").showModal();
};
$("#closeNotifications").onclick = () => $("#notificationDialog").close();
$("#cancelNote").onclick = () => $("#noteDialog").close();
function updateTimeFields() {
  const custom = $("#noteSessionType").value === "custom";
  $("#customTimeFields").hidden = !custom;
  $("#noteStartTime").required = custom;
  $("#noteEndTime").required = custom;
}
$("#noteSessionType").onchange = updateTimeFields;
$("#noteDate").onchange = () => {
  if (!$("#noteEndDate").value || $("#noteEndDate").value < $("#noteDate").value)
    $("#noteEndDate").value = $("#noteDate").value;
};
$("#deleteNote").onclick = deleteCurrent;
async function setApproval(status) {
  const note = notes.find((item) => item.id === editingId);
  if (!isAdmin || !note) return;
  let reason = null;
  if (status === "rejected") {
    reason = prompt("Enter the reason for rejection:");
    if (reason === null) return;
    reason = reason.trim();
    if (!reason) {
      showNotice("A rejection reason is required.", true);
      return;
    }
  }
  try {
    await request(`/rest/v1/schedule_entries?id=${eq(note.id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        approval_status: status,
        rejection_reason: status === "rejected" ? reason : null,
      }),
    });
    const approvalNote = $("#approvalNoteInput").value.trim();
    if (approvalNote) {
      await request("/rest/v1/schedule_approval_notes?on_conflict=schedule_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          schedule_id: note.id,
          trainer_id: note.trainerId,
          note: approvalNote,
          updated_by: currentUser.id,
          updated_at: new Date().toISOString(),
        }),
      });
    } else {
      await request(`/rest/v1/schedule_approval_notes?schedule_id=${eq(note.id)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
    }
    note.approvalStatus = status;
    note.rejectionReason = status === "rejected" ? reason : "";
    note.approvalNote = approvalNote;
    renderApproval(note);
    render();
    showNotice(status === "approved" ? "Training approved." : "Training rejected with reason.");
  } catch (error) {
    showNotice(error.message, true);
  }
}
$("#approveSchedule").onclick = () => setApproval("approved");
$("#rejectSchedule").onclick = () => setApproval("rejected");
$("#saveNote").onclick = saveCurrent;
[
  "#noteCompany",
  "#noteLocation",
  "#notePhone",
  "#noteTitle",
  "#noteContact",
  "#noteTrainer",
].forEach((id) => $(id).addEventListener("input", updateLinks));
$("#noteTrainer").addEventListener("change", () => {
  if (editingId) return;
  const name = $("#noteTrainer").value.trim().toLowerCase(),
    previous = notes.find((n) => n.trainer?.trim().toLowerCase() === name);
  if (previous) $("#noteColor").value = trainerColor(previous);
});
function registerTools() {
  const ctx = document.modelContext;
  if (!ctx?.registerTool) return;
  try {
    ctx.registerTool({
      name: "create_training_schedule",
      title: "Create training schedule",
      description:
        "Add a dated training programme for a trainer with their chosen colour.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          trainer: { type: "string" },
          color: { type: "string" },
          dateKey: { type: "string" },
          company: { type: "string" },
          contact: { type: "string" },
          phone: { type: "string" },
          status: {
            type: "string",
            enum: ["new", "in-progress", "urgent", "finished", "other"],
          },
          content: { type: "string" },
        },
        required: ["title", "trainer", "dateKey"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      async execute(input) {
        if (!input?.title || !/^\d{4}-\d{2}-\d{2}$/.test(input.dateKey))
          throw Error("Title and date are required");
        const saved = await api("/api/notes", {
          method: "POST",
          body: JSON.stringify(input),
        });
        notes.push(normalise(saved));
        render();
        return { id: saved.id, date: saved.dateKey };
      },
    });
  } catch (error) {
    console.debug("CRM tools unavailable", error);
  }
}

async function signIn(email, password) {
  const loginEmail = email.includes("@")
    ? email.toLowerCase()
    : `${email.trim().toLowerCase()}@trainer.example.com`;
  const result = await request(
    "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      body: JSON.stringify({ email: loginEmail, password }),
    },
    false,
  );
  session = result;
  localStorage.setItem(SESSION_KEY, JSON.stringify(result));
  $("#authGate").hidden = true;
  await loadIdentity();
  await loadCalendarSettings();
  await loadNotes();
}

async function loadIdentity() {
  currentUser = await request("/auth/v1/user");
  const trainers = await request(
    `/rest/v1/trainers?select=id,name,color,trainer_code,user_id&user_id=${eq(currentUser.id)}&limit=1`,
  );
  currentTrainer = trainers[0] || null;
  try {
    const admins = await request(
      `/rest/v1/admin_users?select=user_id&user_id=${eq(currentUser.id)}&limit=1`,
    );
    isAdmin = Boolean(admins[0]);
  } catch {
    isAdmin = false;
  }
  $("#manageTrainers").hidden = !isAdmin;
  $("#manageSettings").hidden = !isAdmin;
  $("#syncLabel").textContent = currentTrainer
    ? `${currentTrainer.name}${currentTrainer.trainer_code ? ` (${currentTrainer.trainer_code})` : ""}`
    : currentUser.email || "Synced across devices";
}

async function restoreSession() {
  try {
    session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (!session?.access_token) return false;
    await loadIdentity();
    await loadCalendarSettings();
    $("#authGate").hidden = true;
    return true;
  } catch {
    session = null;
    localStorage.removeItem(SESSION_KEY);
    return false;
  }
}

$("#loginForm").onsubmit = async (event) => {
  event.preventDefault();
  $("#authError").textContent = "Signing in…";
  try {
    await signIn($("#loginEmail").value.trim(), $("#loginPassword").value);
    $("#authError").textContent = "";
  } catch (error) {
    $("#authError").textContent = error.message;
  }
};

$("#logout").onclick = async () => {
  try {
    if (session?.access_token)
      await request("/auth/v1/logout", { method: "POST" });
  } catch {}
  session = null;
  notes = [];
  currentUser = null;
  currentTrainer = null;
  isAdmin = false;
  localStorage.removeItem(SESSION_KEY);
  $("#authGate").hidden = false;
  $("#loginPassword").value = "";
};

function renderTypeOptions(selected = []) {
  $("#adminTrainingTypes").innerHTML = TRAINING_TYPES.map((type) =>
    `<label class="type-option"><input type="checkbox" value="${esc(type)}" ${selected.includes(type) ? "checked" : ""}>${esc(type)}</label>`,
  ).join("");
}
function selectedTrainingTypes() {
  return [...document.querySelectorAll("#adminTrainingTypes input:checked")].map((input) => input.value);
}
function setAdminMode(mode) {
  adminMode = mode;
  const adding = mode === "add";
  $("#editTrainerTab").classList.toggle("active", !adding);
  $("#addTrainerTab").classList.toggle("active", adding);
  $("#trainerSelectField").hidden = adding;
  $("#adminTrainerCode").disabled = !adding;
  $("#passwordHeading").innerHTML = adding
    ? "Temporary password *"
    : 'Reset password <span class="optional">(Optional)</span>';
  $("#passwordHelp").textContent = adding
    ? "The trainer can use this password for their first login."
    : "Leave blank to keep the existing password.";
  $("#saveTrainer").textContent = adding ? "Create trainer" : "Save changes";
  $("#adminPassword").required = adding;
  $("#adminPasswordConfirm").required = adding;
  $("#adminMessage").textContent = "";
  if (adding) {
    $("#adminTrainerForm").reset();
    $("#adminTrainerCode").disabled = false;
    $("#adminTrainerColor").value = "#2f78c4";
    renderTypeOptions();
  } else fillSelectedTrainer();
}
function fillSelectedTrainer() {
  const trainer = adminTrainers.find((item) => item.id === $("#adminTrainerSelect").value) || adminTrainers[0];
  if (!trainer) return;
  $("#adminTrainerSelect").value = trainer.id;
  $("#adminTrainerCode").value = trainer.trainer_code || "";
  $("#adminTrainerName").value = trainer.name || "";
  $("#adminTrainerColor").value = trainer.color || "#2f78c4";
  $("#adminTrainerCompany").value = trainer.trainer_private_details?.company_name || "";
  $("#adminTrainerWhatsapp").value = trainer.trainer_private_details?.whatsapp_number || "";
  $("#adminPassword").value = "";
  $("#adminPasswordConfirm").value = "";
  renderTypeOptions((trainer.trainer_training_types || []).map((row) => row.training_type));
}
async function loadAdminTrainers() {
  adminTrainers = await request(
    "/rest/v1/trainers?select=id,name,color,trainer_code,user_id,trainer_training_types(training_type),trainer_private_details(company_name,whatsapp_number)&order=name.asc",
  );
  $("#adminTrainerSelect").innerHTML = adminTrainers.map((trainer) =>
    `<option value="${trainer.id}">${esc(trainer.name)} — ${esc(trainer.trainer_code || "No ID")}</option>`,
  ).join("");
}
async function invokeTrainerAdmin(payload) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/admin-reset-password`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Unable to update trainer.");
  return result;
}
$("#manageTrainers").onclick = async () => {
  $("#adminMessage").textContent = "Loading trainers…";
  $("#adminDialog").showModal();
  try {
    await loadAdminTrainers();
    setAdminMode(adminTrainers.length ? "edit" : "add");
  } catch (error) {
    $("#adminMessage").style.color = "#b42f2f";
    $("#adminMessage").textContent = error.message;
  }
};
$("#editTrainerTab").onclick = () => setAdminMode("edit");
$("#addTrainerTab").onclick = () => setAdminMode("add");
$("#adminTrainerSelect").onchange = fillSelectedTrainer;
$("#cancelAdmin").onclick = () => $("#adminDialog").close();
$("#adminTrainerForm").onsubmit = async (event) => {
  event.preventDefault();
  const trainerCode = $("#adminTrainerCode").value.trim().toUpperCase();
  const name = $("#adminTrainerName").value.trim();
  const color = $("#adminTrainerColor").value;
  const newPassword = $("#adminPassword").value;
  const confirmPassword = $("#adminPasswordConfirm").value;
  const message = $("#adminMessage");
  if (!/^[A-Z0-9_-]{3,30}$/.test(trainerCode)) {
    message.style.color = "#b42f2f";
    message.textContent = "Trainer ID must use 3–30 letters, numbers, hyphens or underscores.";
    return;
  }
  if (newPassword !== confirmPassword) {
    message.style.color = "#b42f2f";
    message.textContent = "The passwords do not match.";
    return;
  }
  message.style.color = "#52606f";
  message.textContent = adminMode === "add" ? "Creating trainer…" : "Saving trainer…";
  try {
    const result = await invokeTrainerAdmin({
      action: adminMode === "add" ? "create_trainer" : "update_trainer",
      trainerUuid: adminMode === "edit" ? $("#adminTrainerSelect").value : undefined,
      trainerId: trainerCode,
      name,
      color,
      companyName: $("#adminTrainerCompany").value.trim(),
      whatsappNumber: $("#adminTrainerWhatsapp").value.trim(),
      trainingTypes: selectedTrainingTypes(),
      newPassword: newPassword || undefined,
    });
    message.style.color = "#21673c";
    message.textContent = result.message || "Trainer saved successfully.";
    await loadAdminTrainers();
    const saved = adminTrainers.find((item) => item.trainer_code === trainerCode);
    if (saved) $("#adminTrainerSelect").value = saved.id;
    setAdminMode("edit");
    await loadNotes();
  } catch (error) {
    message.style.color = "#b42f2f";
    message.textContent = error.message;
  }
};

function renderHolidaySummary() {
  const year = String($("#holidayYear")?.value || "2027");
  const rows = holidays.filter((item) => item.holiday_date.startsWith(`${year}-`));
  $("#holidaySummary").innerHTML = rows.length
    ? rows.map((item) => `<div class="holiday-row"><strong>${esc(item.holiday_date)}</strong><span>${esc(item.local_name || item.name)}</span></div>`).join("")
    : '<div class="holiday-row"><span>No holidays imported for this year yet.</span></div>';
}
function renderBlockedDates() {
  $("#blockedDateSummary").innerHTML = blockedDates.length
    ? blockedDates.map((item) => `<div class="holiday-row"><strong>${esc(item.blocked_date)}</strong><span>${esc(item.reason)}</span><button class="blocked-delete" type="button" data-delete-block="${esc(item.id)}">Remove</button></div>`).join("")
    : '<div class="holiday-row"><span>No specific dates blocked.</span></div>';
  document.querySelectorAll("[data-delete-block]").forEach((button) => {
    button.onclick = async () => {
      if (!confirm("Remove this blocked date?")) return;
      try {
        await request(`/rest/v1/blocked_dates?id=${eq(button.dataset.deleteBlock)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        await loadCalendarSettings();
        renderBlockedDates();
        render();
      } catch (error) { showNotice(error.message, true); }
    };
  });
}
function renderBackupSettings() {
  $("#backupEnabled").checked = Boolean(backupSettings?.enabled);
  $("#backupEmail").value = backupSettings?.recipient_email || currentUser?.email || "";
  const lastSent = backupSettings?.last_sent_at
    ? new Date(backupSettings.last_sent_at).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" })
    : "Not sent yet";
  $("#backupStatus").textContent = `Last successful backup: ${lastSent}`;
}
async function loadBackupSettings() {
  const rows = await request("/rest/v1/crm_backup_settings?select=enabled,recipient_email,last_sent_at&id=eq.1&limit=1");
  backupSettings = rows[0] || { enabled: false, recipient_email: currentUser?.email || "", last_sent_at: null };
  renderBackupSettings();
}
async function saveBackupSettings() {
  const values = {
    id: 1,
    enabled: $("#backupEnabled").checked,
    recipient_email: $("#backupEmail").value.trim(),
    updated_at: new Date().toISOString(),
  };
  if (values.enabled && !values.recipient_email) throw new Error("Please enter the backup email address.");
  await request("/rest/v1/crm_backup_settings?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(values),
  });
  backupSettings = { ...backupSettings, ...values };
  renderBackupSettings();
}
async function sendBackupNow() {
  const button = $("#sendBackupNow");
  const message = $("#settingsMessage");
  try {
    await saveBackupSettings();
    button.disabled = true;
    button.textContent = "Sending…";
    message.style.color = "#36536f";
    message.textContent = "Preparing and emailing the backup…";
    const result = await request("/functions/v1/calendar-email-backup", {
      method: "POST",
      body: JSON.stringify({ action: "send_now" }),
    });
    message.style.color = "#21673c";
    message.textContent = result.message || "Backup email sent successfully.";
    await loadBackupSettings();
  } catch (error) {
    message.style.color = "#b42f2f";
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Send test backup now";
  }
}
$("#manageSettings").onclick = () => {
  $("#noticeMonths").value = crmSettings.booking_notice_months ?? 1;
  $("#noticeDays").value = crmSettings.booking_notice_days ?? 15;
  $("#bookingWarningMessage").value = crmSettings.booking_warning_message || "";
  $("#allowHolidayBooking").checked = Boolean(crmSettings.allow_holiday_booking);
  $("#allowRestDayBooking").checked = Boolean(crmSettings.allow_rest_day_booking);
  $("#allowBlockedDateBooking").checked = Boolean(crmSettings.allow_blocked_date_booking);
  $("#holidayYear").value = 2027;
  $("#settingsMessage").textContent = "";
  document.querySelectorAll("#restDayOptions input").forEach((input) => {
    input.checked = (crmSettings.rest_days || [0]).includes(Number(input.value));
  });
  renderHolidaySummary();
  renderBlockedDates();
  $("#settingsDialog").showModal();
  loadBackupSettings().catch((error) => {
    $("#backupStatus").textContent = `Backup setup required: ${error.message}`;
  });
};
$("#cancelSettings").onclick = () => $("#settingsDialog").close();
$("#holidayYear").onchange = renderHolidaySummary;
$("#sendBackupNow").onclick = sendBackupNow;
$("#settingsForm").onsubmit = async (event) => {
  event.preventDefault();
  const values = {
    booking_notice_months: Number($("#noticeMonths").value),
    booking_notice_days: Number($("#noticeDays").value),
    rest_days: [...document.querySelectorAll("#restDayOptions input:checked")].map((input) => Number(input.value)),
    booking_warning_message: $("#bookingWarningMessage").value.trim(),
    allow_holiday_booking: $("#allowHolidayBooking").checked,
    allow_rest_day_booking: $("#allowRestDayBooking").checked,
    allow_blocked_date_booking: $("#allowBlockedDateBooking").checked,
    updated_at: new Date().toISOString(),
  };
  try {
    await request("/rest/v1/crm_settings?id=eq.1", {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(values),
    });
    await saveBackupSettings();
    crmSettings = values;
    render();
    $("#settingsMessage").style.color = "#21673c";
    $("#settingsMessage").textContent = "Settings and email backup preference saved.";
  } catch (error) {
    $("#settingsMessage").style.color = "#b42f2f";
    $("#settingsMessage").textContent = error.message;
  }
};
$("#addBlockedDate").onclick = async () => {
  const blockedDate = $("#blockedDate").value;
  const reason = $("#blockedReason").value.trim();
  if (!blockedDate || !reason) {
    $("#settingsMessage").style.color = "#b42f2f";
    $("#settingsMessage").textContent = "Please enter both the blocked date and reason.";
    return;
  }
  try {
    await request("/rest/v1/blocked_dates?on_conflict=blocked_date", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ blocked_date: blockedDate, reason }),
    });
    $("#blockedDate").value = "";
    $("#blockedReason").value = "";
    await loadCalendarSettings();
    renderBlockedDates();
    render();
    $("#settingsMessage").style.color = "#21673c";
    $("#settingsMessage").textContent = "Unavailable date saved.";
  } catch (error) {
    $("#settingsMessage").style.color = "#b42f2f";
    $("#settingsMessage").textContent = error.message;
  }
};
$("#importHolidays").onclick = async () => {
  const year = Number($("#holidayYear").value);
  const message = $("#settingsMessage");
  message.style.color = "#52606f";
  message.textContent = `Retrieving ${year} Malaysia and Sarawak holidays…`;
  try {
    let unique = [];
    if (year === 2027) {
      unique = SARAWAK_2027_HOLIDAYS.map(([date, name]) => ({
        date, name, localName: name, global: false,
      }));
    }
    if (!unique.length) throw new Error("No Malaysia/Sarawak holidays were returned for this year.");
    await request("/rest/v1/public_holidays?on_conflict=holiday_date", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(unique.map((item) => ({
        holiday_date: item.date,
        name: item.name || item.localName,
        local_name: item.localName || item.name,
        source: "https://publicholidays.com.my/sarawak/",
        region: item.global ? "Malaysia" : "Sarawak",
      }))),
    });
    await loadCalendarSettings();
    renderHolidaySummary();
    render();
    message.style.color = "#21673c";
    message.textContent = `${unique.length} Sarawak holiday dates saved using PublicHolidays.com.my as the reference. This import only needs to be run once.`;
  } catch (error) {
    message.style.color = "#b42f2f";
    message.textContent = `${error.message} You can try again later.`;
  }
};

async function start() {
  const toolbar = $(".topbar");
  const filters = $(".filters");
  const accountArea = $(".account-area");
  const header = document.querySelector("header");
  if (toolbar && accountArea && header) header.insertBefore(toolbar, accountArea);
  if (filters && accountArea && header) header.insertBefore(filters, accountArea);
  registerTools();
  if (await restoreSession()) await loadNotes();
  else $("#authGate").hidden = false;
}

start();

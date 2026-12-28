// ─────────────────────────────────────────
//  CONFIG
// ─────────────────────────────────────────
const CFG = {
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxXIb8DcV8BO_COFSWDQNPDglJOoArQdYi3qftAEkIfmsYW48l1ccGNkJ6RCuoKTliL/exec",
  stylist:    "Hanh Dao",
  openDays:   [0, 1, 2, 3, 4, 5, 6],   // 0=Sun,1=Mon…6=Sat
  openHour:   10,
  closeHour:  19,                    // 7 PM
  sunOpen:    12.5,                  // Chủ nhật 12:30 PM
  sunClose:   17,                    // Chủ nhật 5 PM
  slotMin:    15,
  // Schedule optimization:
  //   "regular"  – show all 15-min slots (may leave gaps)
  //   "reduce"   – hide slots that create small unusable gaps
  //   "eliminate"– only show slots at the edge of free blocks (fewest gaps)
  optimization: "reduce",

  // Online availability
  minBookAheadHours:  0,    // must book at least X hours before start (0 = immediately)
  maxBookAheadMonths: 3,    // can only book within X months from today
  cancelCutoffHours:  2,    // must cancel at least X hours before (0 = anytime)
};

// ─────────────────────────────────────────
//  SERVICES  (price shown to customer, dur used only for time-slot logic)
// ─────────────────────────────────────────
const SERVICES = {
  "✂️ Hair Services": [
    { id:"mens-cut",          name:"Men's Haircut",                          price:"$32+", base:32, dur:30 },
    { id:"mens-cut-shampoo",  name:"Men's Haircut+ Shampoo",                 price:"$40+", base:40, dur:30 },
    { id:"beard-trim",        name:"Beard Trim",                             price:"$8+",  base:8,  dur:15 },
    { id:"womens-cut",        name:"Women's Haircut",                        price:"$35+", base:35, dur:30 },
    { id:"womens-cut-blowdry",name:"Women's Haircut+ Shampoo + Simple Blow Dry", price:"$55+", base:55, dur:45 },
    { id:"blowdry",           name:"Shampoo + Simple Blow Dry",              price:"$20+", base:20, dur:30 },
    { id:"flatstyle",         name:"Shampoo + Straight Flat Iron Style",     price:"$45+", base:45, dur:45 },
  ],
  "🎨 Hair Color & Perm": [
    { id:"root",           name:"Root Retouch",     price:"$90+",  base:90,  dur:60  },
    { id:"full-color",     name:"Full Hair Color",  price:"$120+", base:120, dur:60  },
    { id:"partial-foils",  name:"Partial Foils",    price:"$100+", base:100, dur:90  },
    { id:"full-foils",     name:"Full Foils",       price:"$150+", base:150, dur:90  },
    { id:"perm",           name:"Hair Perm",        price:"$90+",  base:90,  dur:60  },
  ],
  "👁️ Waxing Services": [
    { id:"eyebrow",   name:"Eyebrow Waxing", price:"$12+",  base:12,  dur:15 },
    { id:"lip",       name:"Lip Waxing",     price:"$12+",  base:12,  dur:15 },
    { id:"facial-wax",name:"Facial Wax",     price:"$45+",  base:45,  dur:15 },
    { id:"back-wax",  name:"Back Waxing",    price:"$110+", base:110, dur:30 },
  ],
};

// ─────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────
let S = {
  selected:    new Set(),
  date:        null,
  time:        null,
  bookedSlots: [],
  customer:    {},
};

let calYear, calMonth;
let closedPeriods = [];  // [{start:"2026-07-04", end:"2026-07-04", reason:"...", reopen:"2026-07-05"}]

// ─────────────────────────────────────────
//  BOOT
// ─────────────────────────────────────────
// Staff dùng Owner PIN: chỉ kiểm tra ở Apps Script, không ghi vào code
const getPin = () => sessionStorage.getItem("gcPin") || "";
const postApi = body => fetch(CFG.SCRIPT_URL, {
  method: "POST",
  headers: { "Content-Type": "text/plain;charset=utf-8" },
  body: JSON.stringify(body),
}).then(r => r.json());
let   STAFF_MODE = false;

function showStaffPinOverlay(onOk) {
  // Full-screen overlay — blocks entire page until correct PIN entered
  const overlay = document.createElement("div");
  overlay.id = "staff-pin-overlay";
  overlay.innerHTML = `
    <div style="background:#fff;border-radius:12px;padding:32px 28px;width:280px;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,.18)">
      <div style="font-size:28px;margin-bottom:8px">🔑</div>
      <div style="font-weight:700;font-size:16px;color:#1C3D35;margin-bottom:4px">Staff Access</div>
      <div style="font-size:13px;color:#666;margin-bottom:18px">Enter PIN to continue</div>
      <input id="staff-pin-input" type="password" autocomplete="current-password"
        placeholder="Owner PIN"
        style="width:100%;box-sizing:border-box;padding:10px 14px;font-size:18px;text-align:center;border:2px solid #ccc;border-radius:8px;outline:none">
      <div id="staff-pin-err" style="color:#c00;font-size:12px;margin-top:6px;min-height:16px"></div>
      <button id="staff-pin-btn"
        style="margin-top:12px;width:100%;padding:11px;background:#1C3D35;color:#fff;border:none;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer">
        Enter
      </button>
      <div style="margin-top:14px">
        <a href="/" style="font-size:12px;color:#999;text-decoration:none">← Back to booking</a>
      </div>
    </div>`;
  Object.assign(overlay.style, {
    position:"fixed", inset:"0", background:"rgba(0,0,0,.55)",
    display:"flex", alignItems:"center", justifyContent:"center", zIndex:"99999"
  });
  document.body.appendChild(overlay);

  const input = document.getElementById("staff-pin-input");
  const btn   = document.getElementById("staff-pin-btn");
  const err   = document.getElementById("staff-pin-err");

  async function tryPin() {
    const pin = input.value;
    btn.disabled = true;
    err.textContent = "";
    try {
      const d = await postApi({ action: "checkPin", pin });
      if (d.success) {
        sessionStorage.setItem("gcPin", pin);
        overlay.remove();
        if (onOk) return onOk();
        STAFF_MODE = true;
        return activateStaffMode();
      }
      err.textContent = "Incorrect PIN. Try again.";
      input.value = "";
    } catch (e) {
      err.textContent = "Connection error. Try again.";
    }
    btn.disabled = false;
    input.focus();
  }
  btn.addEventListener("click", tryPin);
  input.addEventListener("keydown", e => { if (e.key === "Enter") tryPin(); });
  setTimeout(() => input.focus(), 100);
}

document.addEventListener("DOMContentLoaded", () => {
  const params     = new URLSearchParams(window.location.search);
  const cancelId   = params.get("cancel");
  const declineId  = params.get("decline");
  const rescheduleId = params.get("reschedule");
  const doneId     = params.get("done");
  const noshowId   = params.get("noshow");
  const invoiceId  = params.get("invoice");

  if (cancelId || declineId || rescheduleId || doneId || noshowId || invoiceId) {
    document.querySelector(".steps").style.display = "none";
    document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));

    if (invoiceId) {
      showInvoicePanel(invoiceId);
    } else if (noshowId) {
      document.getElementById("panel-noshow").classList.add("active");
      document.getElementById("noshow-ref-display").textContent = "Booking ref: " + noshowId;
      window._noshowId = noshowId;
    } else if (doneId) {
      document.getElementById("panel-done").classList.add("active");
      document.getElementById("done-ref-display").textContent = "Booking ref: " + doneId;
      window._doneId = doneId;
    } else if (declineId) {
      document.getElementById("panel-decline").classList.add("active");
      document.getElementById("decline-ref-display").textContent = "Booking ref: " + declineId;
      window._declineId = declineId;
    } else if (rescheduleId) {
      document.getElementById("panel-reschedule").classList.add("active");
      window._rescheduleId = rescheduleId;
      loadReschedule(rescheduleId);
    } else {
      document.getElementById("panel-cancel").classList.add("active");
      document.getElementById("cancel-ref-display").textContent = "Booking ref: " + cancelId;
      window._cancelId = cancelId;
    }
    return;
  }

  const now = new Date();
  calYear   = now.getFullYear();
  calMonth  = now.getMonth();
  buildServices();
  loadClosedDates().then(() => renderCalendar());
  toggleCarrier();

  // Show PIN overlay if ?staff param present; activateStaffMode() called after correct PIN
  const needsStaff = new URLSearchParams(window.location.search).has("staff");
  if (needsStaff) showStaffPinOverlay();
});

function activateStaffMode() {
  renderCalendar();               // mở Chủ nhật sau khi nhập PIN
  if (S.date) fetchSlots(S.date);
  const banner = document.createElement("div");
  banner.id = "staff-banner";
  banner.innerHTML = "🔑 Staff Mode — Booking for Customer";
  Object.assign(banner.style, {
    background:"#1C3D35", color:"#fff", textAlign:"center",
    padding:"8px", fontSize:"13px", fontWeight:"600",
    position:"fixed", top:"0", left:"0", right:"0", zIndex:"9999"
  });
  document.body.prepend(banner);
  document.body.style.paddingTop = "36px";
  const h2 = document.querySelector("#panel-2 h2");
  if (h2) h2.textContent = "Customer Information";
  const nameInput = document.getElementById("inp-name");
  if (nameInput) nameInput.placeholder = "Customer name";
  const phoneInput = document.getElementById("inp-phone");
  if (phoneInput) phoneInput.placeholder = "(xxx) xxx-xxxx";

  // Trong staff mode: luôn hiện carrier dropdown (tiệm biết nhà mạng khách)
  const carrierGrp = document.getElementById("carrier-group");
  if (carrierGrp) {
    carrierGrp.style.display = "block";
    const lbl = carrierGrp.querySelector("label");
    if (lbl) lbl.innerHTML = 'Mobile Carrier <span class="opt">(nhà mạng của khách)</span>';
  }

  // Load past customers for autocomplete
  postApi({ action: "customers", pin: getPin() })
    .then(d => { if (d.customers) setupStaffAutocomplete(d.customers); })
    .catch(() => {});
}

function setupStaffAutocomplete(customers) {
  // Inject autocomplete styles
  const style = document.createElement("style");
  style.textContent = `
    .staff-ac-wrap { position:relative; }
    .staff-ac-list {
      position:absolute; top:100%; left:0; right:0; z-index:9998;
      background:#fff; border:1px solid #b2cfc9; border-top:none;
      border-radius:0 0 8px 8px; max-height:220px; overflow-y:auto;
      box-shadow:0 4px 12px rgba(0,0,0,.12);
    }
    .staff-ac-item {
      padding:9px 14px; cursor:pointer; border-bottom:1px solid #f0f4f3;
      font-size:14px;
    }
    .staff-ac-item:last-child { border-bottom:none; }
    .staff-ac-item:hover, .staff-ac-item.ac-active { background:#e8f4f0; }
    .staff-ac-item .ac-name { font-weight:600; color:#1C3D35; }
    .staff-ac-item .ac-phone { color:#666; font-size:12px; margin-left:8px; }
    .staff-ac-item .ac-visits { color:#aaa; font-size:11px; float:right; }
  `;
  document.head.appendChild(style);

  function wrapInput(inputEl) {
    const wrap = document.createElement("div");
    wrap.className = "staff-ac-wrap";
    inputEl.parentNode.insertBefore(wrap, inputEl);
    wrap.appendChild(inputEl);
    return wrap;
  }

  function makeDropdown(wrap) {
    let list = wrap.querySelector(".staff-ac-list");
    if (!list) { list = document.createElement("div"); list.className = "staff-ac-list"; wrap.appendChild(list); }
    return list;
  }

  function fillCustomer(c) {
    const fmt = c.phone.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");
    document.getElementById("inp-name").value  = c.name;
    document.getElementById("inp-phone").value = fmt;
    if (c.email) document.getElementById("inp-email").value = c.email;
    // Điền nhà mạng nếu đã biết từ lần trước
    const carrierEl = document.getElementById("inp-carrier");
    const carrierGrp = document.getElementById("carrier-group");
    if (carrierEl && c.carrier) {
      carrierEl.value = c.carrier;
      if (carrierGrp) carrierGrp.style.display = "block";
    }
    toggleCarrier();
    document.querySelectorAll(".staff-ac-list").forEach(l => l.innerHTML = "");
  }

  function showSuggestions(wrap, matches) {
    const list = makeDropdown(wrap);
    list.innerHTML = "";
    matches.slice(0, 8).forEach((c, idx) => {
      const item = document.createElement("div");
      item.className = "staff-ac-item";
      const fmt = c.phone.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");
      item.innerHTML = `<span class="ac-name">${c.name}</span><span class="ac-phone">${fmt}</span><span class="ac-visits">${c.visits}×</span>`;
      item.addEventListener("mousedown", e => { e.preventDefault(); fillCustomer(c); });
      list.appendChild(item);
    });
  }

  // Wire up name field
  const nameEl  = document.getElementById("inp-name");
  const phoneEl = document.getElementById("inp-phone");
  const nameWrap  = wrapInput(nameEl);
  const phoneWrap = wrapInput(phoneEl);

  nameEl.addEventListener("input", () => {
    const q = nameEl.value.trim().toLowerCase();
    if (!q) { makeDropdown(nameWrap).innerHTML = ""; return; }
    const matches = customers.filter(c => c.name.toLowerCase().includes(q));
    showSuggestions(nameWrap, matches);
  });

  phoneEl.addEventListener("input", () => {
    const q = phoneEl.value.replace(/\D/g, "");
    if (q.length < 3) { makeDropdown(phoneWrap).innerHTML = ""; return; }
    const matches = customers.filter(c => c.phone.includes(q));
    showSuggestions(phoneWrap, matches);
  });

  // Hide dropdown on blur
  [nameEl, phoneEl].forEach(el => {
    el.addEventListener("blur", () => setTimeout(() => {
      document.querySelectorAll(".staff-ac-list").forEach(l => l.innerHTML = "");
    }, 150));
  });
}

async function loadClosedDates() {
  try {
    const res  = await fetch(`${CFG.SCRIPT_URL}?action=closedDates&_=${Date.now()}`);
    const data = await res.json();
    if (data.closed) closedPeriods = data.closed;
  } catch(e) {
    closedPeriods = [];
  }
}

// Banner luôn hiển thị trên lịch: liệt kê các đợt đóng cửa sắp tới / đang diễn ra
function renderClosedBanner() {
  const existing = document.getElementById("closed-banner");
  if (existing) existing.remove();
  if (!closedPeriods.length) return;

  const today = fmtDate(new Date());
  const upcoming = closedPeriods
    .filter(p => p.end >= today)
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  if (!upcoming.length) return;

  const lines = upcoming.map(p => {
    const range = p.start === p.end
      ? `<strong>${fmtDateDisplayStr(p.start)}</strong>`
      : `<strong>${fmtDateDisplayStr(p.start)}</strong> – <strong>${fmtDateDisplayStr(p.end)}</strong>`;
    const reopen = p.reopen ? ` · Reopens <strong>${fmtDateDisplayStr(p.reopen)}</strong>` : "";
    const reason = p.reason ? `${p.reason} — ` : "";
    return `<div>🚫 ${reason}Closed ${range}${reopen}</div>`;
  }).join("");

  const banner = document.createElement("div");
  banner.id = "closed-banner";
  banner.className = "closed-banner";
  banner.innerHTML = lines;

  const dp = document.querySelector("#panel-2 .date-picker");
  if (dp) dp.parentNode.insertBefore(banner, dp);
}

function getClosedInfo(dateStr) {
  for (const p of closedPeriods) {
    if (dateStr >= p.start && dateStr <= p.end) return p;
  }
  return null;
}

// ─────────────────────────────────────────
//  STEP 1 – Services
// ─────────────────────────────────────────
function buildServices() {
  const wrap = document.getElementById("services-container");
  wrap.innerHTML = "";

  for (const [cat, items] of Object.entries(SERVICES)) {
    const section = document.createElement("div");
    section.className = "service-category";
    section.innerHTML = `<div class="cat-title">${cat}</div>`;

    items.forEach(svc => {
      const el = document.createElement("div");
      el.className = "service-item";
      el.dataset.id = svc.id;
      el.innerHTML = `
        <div class="svc-check">✓</div>
        <div class="svc-info">
          <div class="svc-name">${svc.name}</div>
        </div>
        <div class="svc-price">${svc.price}</div>`;
      el.addEventListener("click", () => toggleSvc(svc.id, el));
      section.appendChild(el);
    });

    wrap.appendChild(section);
  }
}

function toggleSvc(id, el) {
  S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id);
  el.classList.toggle("selected", S.selected.has(id));
  refreshSummary();
}

function refreshSummary() {
  const svcs = getSelected();
  const bar  = document.getElementById("service-summary");
  const btn  = document.getElementById("btn-step1");

  if (!svcs.length) {
    bar.classList.remove("visible");
    btn.disabled = true;
    return;
  }

  const total = svcs.reduce((t, s) => t + s.base, 0);
  bar.classList.add("visible");
  bar.innerHTML = `
    <span>${svcs.length} service${svcs.length > 1 ? "s" : ""}</span>
    <span class="sum-total">From $${total}+</span>`;
  btn.disabled = false;
}

// ─────────────────────────────────────────
//  STEP 2 – Calendar
// ─────────────────────────────────────────
const MONTHS = ["January","February","March","April","May","June",
                "July","August","September","October","November","December"];
const DAYS   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

function renderCalendar() {
  document.getElementById("month-label").textContent = `${MONTHS[calMonth]} ${calYear}`;
  const cal = document.getElementById("calendar");
  cal.innerHTML = "";

  DAYS.forEach(d => {
    const h = document.createElement("div");
    h.className = "cal-hdr";
    h.textContent = d;
    cal.appendChild(h);
  });

  const today   = new Date(); today.setHours(0,0,0,0);
  const maxDate = new Date(today);
  maxDate.setMonth(maxDate.getMonth() + CFG.maxBookAheadMonths);

  const firstDow = new Date(calYear, calMonth, 1).getDay();
  const daysInMo = new Date(calYear, calMonth + 1, 0).getDate();

  for (let i = 0; i < firstDow; i++) {
    const e = document.createElement("div");
    e.className = "cal-day empty";
    cal.appendChild(e);
  }

  // Remove old closed notice
  const oldNotice = document.getElementById("closed-notice");
  if (oldNotice) oldNotice.remove();

  // Banner thông báo đợt đóng cửa (luôn hiển thị, không cần bấm)
  renderClosedBanner();

  for (let d = 1; d <= daysInMo; d++) {
    const date      = new Date(calYear, calMonth, d);
    const dow       = date.getDay();
    const past      = date < today;
    const tooFar    = date > maxDate;
    const open      = STAFF_MODE || CFG.openDays.includes(dow);   // tiệm nhận khách cả Chủ nhật
    const dateStr   = fmtDate(date);
    const closedInfo = (!past && !tooFar) ? getClosedInfo(dateStr) : null;
    const isSalonClosed = !!closedInfo;
    const avail     = !past && !tooFar && open && !isSalonClosed;

    const isToday    = date.getTime() === today.getTime();
    const isSelected = S.date &&
      S.date.getFullYear() === calYear &&
      S.date.getMonth()    === calMonth &&
      S.date.getDate()     === d;

    const el = document.createElement("div");
    el.textContent = d;

    let cls = "cal-day";
    if      (isSelected)    cls += " selected";
    else if (past)          cls += " past";
    else if (isSalonClosed) cls += " salon-closed";
    else if (!open || tooFar) cls += " closed";
    else                    cls += " available";
    if (isToday && !isSelected) cls += " today";

    el.className = cls;
    if (avail) {
      el.addEventListener("click", () => pickDate(new Date(calYear, calMonth, d)));
    } else if (isSalonClosed) {
      el.title = closedInfo.reason || "Salon closed";
      el.addEventListener("click", () => showClosedNotice(closedInfo));
    }
    cal.appendChild(el);
  }
}

function showClosedNotice(info) {
  const old = document.getElementById("closed-notice");
  if (old) old.remove();

  const reopenText = info.reopen
    ? ` We reopen on <strong>${fmtDateDisplayStr(info.reopen)}</strong>.`
    : "";
  const rangeText = info.start === info.end
    ? `<strong>${fmtDateDisplayStr(info.start)}</strong>`
    : `<strong>${fmtDateDisplayStr(info.start)}</strong> – <strong>${fmtDateDisplayStr(info.end)}</strong>`;

  const notice = document.createElement("div");
  notice.id = "closed-notice";
  notice.innerHTML =
    `🚫 <strong>${info.reason || "Salon is closed"}</strong> on ${rangeText}.${reopenText}
     <br><span style="font-size:.8rem;color:#999">Please select another date.</span>`;
  document.getElementById("calendar").after(notice);
}

function fmtDateDisplayStr(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-");
  return `${m}/${d}/${y}`;
}

function pickDate(date) {
  S.date = date;
  S.time = null;
  document.getElementById("btn-step2").disabled = true;
  renderCalendar();
  fetchSlots(date);
}

async function fetchSlots(date) {
  const sec  = document.getElementById("time-slots-section");
  const wrap = document.getElementById("time-slots");
  sec.style.display = "block";
  wrap.innerHTML = `<div class="slots-loading">Loading times…</div>`;

  document.getElementById("selected-date-label").textContent =
    `— ${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=slots&date=${fmtDate(date)}`);
    const data = await r.json();
    if (data.closed) {
      wrap.innerHTML = `<div class="closed-notice-inline">🚫 <strong>${data.reason || "Salon is closed"}</strong>${data.reopen ? `. Reopens <strong>${fmtDateDisplayStr(data.reopen)}</strong>` : ""}.</div>`;
      return;
    }
    S.bookedSlots = data.booked || [];
  } catch {
    S.bookedSlots = [];
  }

  buildSlots();
}

function buildSlots() {
  const wrap     = document.getElementById("time-slots");
  const totalDur = getTotalDur();
  const slots    = genSlots(totalDur, S.date);
  wrap.innerHTML = "";

  if (!slots.length) {
    wrap.innerHTML = `<p style="color:var(--text-light);font-size:.88rem">No available times for this date.</p>`;
    return;
  }

  slots.forEach(({ label, val }) => {
    const el = document.createElement("div");
    el.className = "slot";
    el.textContent = label;
    if (S.time === val) el.classList.add("selected");
    el.addEventListener("click", () => {
      S.time = val;
      buildSlots();
      document.getElementById("btn-step2").disabled = false;
    });
    wrap.appendChild(el);
  });
}

function genSlots(totalDur, date) {
  // Staff mode: 6:00 AM – nửa đêm; khách online theo giờ mở cửa
  const sunday    = !!date && new Date(date).getDay() === 0;
  const openMin   = (STAFF_MODE ? 6  : sunday ? CFG.sunOpen  : CFG.openHour)  * 60;
  const closeMin  = (STAFF_MODE ? 24 : sunday ? CFG.sunClose : CFG.closeHour) * 60;
  const bookedSet = new Set(S.bookedSlots);
  const opt       = CFG.optimization || "reduce";

  // Earliest bookable minute today (enforces minBookAheadHours)
  let cutoffMin = 0;
  if (date) {
    const now = new Date();
    const selDate = new Date(date); selDate.setHours(0,0,0,0);
    const todayDate = new Date(); todayDate.setHours(0,0,0,0);
    if (!STAFF_MODE && selDate.getTime() === todayDate.getTime()) {
      cutoffMin = now.getHours() * 60 + now.getMinutes() + CFG.minBookAheadHours * 60;
    }
  }

  // True if service starting at startMin doesn't overlap any booked segment
  function fits(startMin) {
    if (startMin < cutoffMin) return false;
    if (startMin + totalDur > closeMin) return false;
    for (let m = startMin; m < startMin + totalDur; m += 15) {
      if (bookedSet.has(pad(Math.floor(m/60)) + ":" + pad(m%60))) return false;
    }
    return true;
  }

  // Contiguous free blocks (in minutes): [[blockStart, blockEnd], ...]
  function freeBlocks() {
    const blocks = [];
    let bs = null;
    for (let m = openMin; m < closeMin; m += 15) {
      const key  = pad(Math.floor(m/60)) + ":" + pad(m%60);
      const free = !bookedSet.has(key);
      if ( free && bs === null) bs = m;
      if (!free && bs !== null) { blocks.push([bs, m]); bs = null; }
    }
    if (bs !== null) blocks.push([bs, closeMin]);
    return blocks;
  }

  function makeSlot(m) {
    const h   = Math.floor(m / 60);
    const min = m % 60;
    const per = h < 12 ? "AM" : "PM";
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return { label: `${h12}:${pad(min)} ${per}`, val: `${pad(h)}:${pad(min)}` };
  }

  const result = [];
  const seen   = new Set();
  const add    = m => { if (!seen.has(m) && fits(m)) { result.push(makeSlot(m)); seen.add(m); } };

  if (opt === "regular") {
    for (let m = openMin; m <= closeMin - totalDur; m += CFG.slotMin) add(m);

  } else if (opt === "eliminate") {
    for (const [bs, be] of freeBlocks()) {
      if (be - bs < totalDur) continue;
      add(bs);
      add(be - totalDur);
    }
    result.sort((a, b) => a.val.localeCompare(b.val));

  } else {
    // "reduce" — skip slots that leave gaps smaller than minGap minutes
    const minGap = 0;
    for (const [bs, be] of freeBlocks()) {
      if (be - bs < totalDur) continue;
      for (let m = bs; m <= be - totalDur; m += CFG.slotMin) {
        const gapBefore = m - bs;
        const gapAfter  = be - (m + totalDur);
        if ((gapBefore === 0 || gapBefore >= minGap) &&
            (gapAfter  === 0 || gapAfter  >= minGap)) add(m);
      }
    }
    result.sort((a, b) => a.val.localeCompare(b.val));
  }

  return result;
}

function prevMonth() {
  calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; }
  S.date = null; S.time = null;
  renderCalendar();
  document.getElementById("time-slots-section").style.display = "none";
  document.getElementById("btn-step2").disabled = true;
}

function nextMonth() {
  calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; }
  S.date = null; S.time = null;
  renderCalendar();
  document.getElementById("time-slots-section").style.display = "none";
  document.getElementById("btn-step2").disabled = true;
}

// ─────────────────────────────────────────
//  STEP 4 – Review
// ─────────────────────────────────────────
function renderReview() {
  const svcs     = getSelected();
  const totalDur = getTotalDur();
  const totalPx  = svcs.reduce((t, s) => t + s.base, 0);
  const endTime  = calcEnd(S.time, totalDur);

  document.getElementById("booking-summary").innerHTML = `
    ${row("Stylist",    CFG.stylist)}
    ${row("Date",       fmtDateLabel(S.date))}
    ${row("Time",       `${fmtTime(S.time)} – ${fmtTime(endTime)}`)}
    ${row("Services",   svcs.map(s => s.name).join("<br>"))}
    ${row("Est. Total", `From $${totalPx}+`, "total")}
    ${row("Name",       S.customer.name)}
    ${row("Phone",      S.customer.phone)}
    ${S.customer.email ? row("Email", S.customer.email) : ""}
    ${S.customer.notes ? row("Notes", S.customer.notes) : ""}`;
}

function row(lbl, val, cls = "") {
  return `<div class="sum-row ${cls}">
    <span class="sum-lbl">${lbl}</span>
    <span class="sum-val">${val}</span>
  </div>`;
}

// ─────────────────────────────────────────
//  NAVIGATION
// ─────────────────────────────────────────
function goToStep(n) {
  if (n === 3) {
    // Bước 2→3: validate thông tin khách + check block
    const name     = document.getElementById("inp-name").value.trim();
    const phone    = document.getElementById("inp-phone").value.trim();
    const email    = document.getElementById("inp-email").value.trim();
    const carrierEl = document.getElementById("inp-carrier");
    const carrier  = carrierEl ? carrierEl.value.trim() : "";
    if (!name || !phone) { alert("Please enter your name and phone number."); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      alert("Please enter a valid email address (e.g. name@gmail.com), or leave it blank.");
      return;
    }
    S.customer = {
      name, phone, email, carrier,
      notes: document.getElementById("inp-notes").value.trim(),
    };
    // Check block nền — không chặn UI, server sẽ check lại lúc submit
    if (!STAFF_MODE)
    fetch(CFG.SCRIPT_URL + "?action=checkBlock&phone=" + encodeURIComponent(phone) + "&email=" + encodeURIComponent(email))
      .then(r => r.json())
      .then(d => { if (d.blocked) { alert("We're unable to process your booking, please try another day."); goToStep(2); } })
      .catch(() => {});
  }
  if (n === 4) {
    // Bước 3→4: phải đã chọn ngày và giờ
    if (!S.date || !S.time) return;
    renderReview();
  }

  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  document.getElementById(`panel-${n}`).classList.add("active");

  for (let i = 1; i <= 4; i++) {
    const s = document.getElementById(`step-${i}`);
    s.classList.remove("active","done");
    if (i < n) s.classList.add("done");
    if (i === n) s.classList.add("active");
  }
  for (let i = 1; i <= 3; i++) {
    document.getElementById(`line-${i}`).classList.toggle("done", i < n);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ─────────────────────────────────────────
//  SUBMIT
// ─────────────────────────────────────────
async function submitBooking() {
  const btn = document.getElementById("btn-confirm");
  btn.disabled = true;
  btn.textContent = "Submitting…";

  const svcs = getSelected();
  const params = new URLSearchParams({
    action:   "book",
    date:     fmtDate(S.date),
    time:     S.time,
    duration: String(getTotalDur()),
    services: svcs.map(s => s.name).join(", "),
    stylist:  CFG.stylist,
    name:     S.customer.name,
    phone:    S.customer.phone,
    email:    S.customer.email || "",
    carrier:  S.customer.carrier || "",
    notes:    S.customer.notes || "",
    total:    String(svcs.reduce((t, s) => t + s.base, 0)),
  });

  const dateStr = fmtDate(S.date);
  const timeStr = S.time;

  const ctrl    = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 25000);
  try {
    const r    = await fetch(CFG.SCRIPT_URL + "?" + params.toString(), { signal: ctrl.signal });
    clearTimeout(timeout);
    const data = await r.json();
    if (data.success) {
      showSuccess(data.bookingId);
    } else {
      alert(data.message || "Time slot unavailable. Please choose another.");
      btn.disabled = false;
      btn.textContent = "✓ Confirm Booking";
    }
  } catch(e) {
    clearTimeout(timeout);
    // Apps Script fetch cross-origin đôi khi treo dù booking ĐÃ lưu server-side.
    // Tự xác minh: kiểm tra slot đã bị đặt chưa → nếu rồi thì coi như thành công.
    const saved = await verifyBooked(dateStr, timeStr);
    if (saved) {
      showSuccess();
      return;
    }
    alert(e.name === "AbortError"
      ? "Request timed out. Please check your connection and try again."
      : "Connection error. Please try again.");
    btn.disabled = false;
    btn.textContent = "✓ Confirm Booking";
  }
}

// Kiểm tra một slot (HH:mm) đã bị đặt trên server chưa — dùng để xác minh
// khi response booking không về tới trình duyệt (fetch treo/timeout).
async function verifyBooked(dateStr, timeStr) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(CFG.SCRIPT_URL + "?action=slots&date=" + dateStr + "&_=" + Date.now());
      const d = await r.json();
      if (Array.isArray(d.booked) && d.booked.includes(timeStr)) return true;
    } catch (_) { /* thử lại */ }
    await new Promise(res => setTimeout(res, 2000));
  }
  return false;
}

function buildTextLink(bookingId) {
  const first  = (S.customer.name || "").trim().split(/\s+/)[0];
  const cancel = bookingId ? ` | Cancel: https://goodcliphair.com/?cancel=${bookingId}` : "";
  const body =
    `Good Clip Hair Salon: Hi ${first}, your appointment is confirmed for ${fmtDateLabel(S.date)} at ${fmtTime(S.time)} ` +
    `(${getSelected().map(s => s.name).join(", ")}). 📍 Sola Salon Studio #14, 351 Strander Blvd, Tukwila WA 98188` +
    `${cancel} | (425) 793-6303`;
  const digits = (S.customer.phone || "").replace(/\D/g, "");
  const sep    = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "&" : "?";
  return `sms:${digits}${sep}body=${encodeURIComponent(body)}`;
}

function showSuccess(bookingId) {
  const svcs     = getSelected();
  const totalDur = getTotalDur();
  const oldBtn   = document.getElementById("btn-text-customer");
  if (oldBtn) oldBtn.remove();

  document.getElementById("success-details").innerHTML = `
    ${row("Stylist",  CFG.stylist)}
    ${row("Date",     fmtDateLabel(S.date))}
    ${row("Time",     `${fmtTime(S.time)} – ${fmtTime(calcEnd(S.time, totalDur))}`)}
    ${row("Services", svcs.map(s => s.name).join("<br>"))}
    ${row("Name",     S.customer.name)}
    ${row("Phone",    S.customer.phone)}
    ${S.customer.email ? row("Email", S.customer.email) : ""}`;

  if (STAFF_MODE && !S.customer.email) {
    const a = document.createElement("a");
    a.id   = "btn-text-customer";
    a.href = buildTextLink(bookingId);
    a.textContent = "📱 Text customer";
    a.className   = "btn-primary";
    a.style.cssText = "display:block;text-align:center;text-decoration:none;margin-top:16px;background:#2e7d32;border-color:#2e7d32";
    document.getElementById("success-details").after(a);
  }

  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  document.getElementById("panel-success").classList.add("active");
  for (let i = 1; i <= 4; i++) {
    const s = document.getElementById(`step-${i}`);
    s.classList.remove("active"); s.classList.add("done");
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ─────────────────────────────────────────
//  INVOICE & TIP (salon only — opens after Done, or via ?invoice=ID)
// ─────────────────────────────────────────
const ALL_SERVICES = Object.values(SERVICES).flat();

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function money(n) { return "$" + (Number(n) || 0).toFixed(2); }

function invoiceCall(action, extra) {
  return postApi(Object.assign({ action, bookingId: window._invId, pin: getPin() }, extra || {}));
}

async function showInvoicePanel(bookingId, banner) {
  window._invId = bookingId;
  document.querySelector(".steps").style.display = "none";
  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  document.getElementById("panel-invoice").classList.add("active");
  const body = document.getElementById("invoice-body");
  body.innerHTML = `<p style="text-align:center;color:var(--text-light)">Loading invoice…</p>`;

  let info = null;
  try { info = await invoiceCall("invoiceInfo"); } catch (e) {}
  if (info && info.message === "Invalid PIN.") {   // chưa nhập PIN
    sessionStorage.removeItem("gcPin");
    return showStaffPinOverlay(() => showInvoicePanel(bookingId, banner));
  }
  if (!info || !info.success) {
    body.innerHTML = `<p style="text-align:center;color:#c62828">${escHtml((info && info.message) || "Could not load the invoice. Please try again.")}</p>`;
    return;
  }
  info.banner = banner || "";
  info.rows   = info.services.split(", ").filter(Boolean).map(n => {
    const s = ALL_SERVICES.find(x => x.name === n);
    const rec = s ? s.base : 0;
    return { name: n, rec, amt: rec, custom: false };
  });
  window._inv = info;
  if (info.paid === "YES") renderInvoicePaid();
  else if (info.invoiceNo) renderInvoiceIssued();
  else renderInvoiceForm();
}

function renderInvoiceForm() {
  const info = window._inv;
  const cell = "padding:8px 6px;border-bottom:1px solid #eee";
  const inputCss = "width:90px;padding:8px;border:2px solid #e0e0e0;border-radius:8px;text-align:right;font-size:1rem";
  const nameCss  = "width:100%;padding:8px;border:2px solid #e0e0e0;border-radius:8px;font-size:.95rem";
  const rows = info.rows.map((l, i) => `
    <tr>
      <td style="${cell}">${l.custom
        ? `<input type="text" value="${escHtml(l.name)}" placeholder="Service name" oninput="setRowName(${i}, this.value)" style="${nameCss}">`
        : escHtml(l.name)}</td>
      <td style="${cell};text-align:right;color:#888">${l.custom ? "—" : money(l.rec)}</td>
      <td style="${cell};text-align:right"><input type="number" inputmode="decimal" min="0" step="0.01" value="${l.amt || ""}" placeholder="0" oninput="setRowAmt(${i}, this.value)" style="${inputCss}"></td>
      <td style="${cell};text-align:right"><button onclick="removeInvoiceRow(${i})" title="Remove" style="border:none;background:none;color:#c62828;font-size:1.2rem;cursor:pointer">×</button></td>
    </tr>`).join("");
  let idx = 0;
  const addList = Object.entries(SERVICES).map(([cat, list]) => `
    <div style="font-size:.78rem;font-weight:700;color:#888;margin:10px 0 6px">${escHtml(cat)}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${list.map(s => `<button onclick="addInvoiceRow(${idx++})" style="padding:8px 12px;border:2px solid #d5e5df;border-radius:20px;background:#f4faf8;cursor:pointer;font-size:.85rem;text-align:left">＋ ${escHtml(s.name)} <span style="color:#888">${money(s.base)}</span></button>`).join("")}
    </div>`).join("");

  document.getElementById("invoice-body").innerHTML = `
    ${info.banner}
    <h2 style="text-align:center;color:var(--primary);margin-bottom:4px">🧾 Invoice</h2>
    <p style="text-align:center;color:var(--text-light);margin-bottom:16px">${escHtml(info.name)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
      <thead><tr style="font-size:.78rem;color:#888;text-align:right">
        <th style="text-align:left;padding:6px">Service</th><th style="padding:6px">Suggested</th><th style="padding:6px">Charge</th><th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr style="font-weight:700;font-size:1.05rem">
        <td style="padding:10px 6px">Total</td>
        <td id="inv-total-rec" style="padding:10px 6px;text-align:right;color:#888"></td>
        <td id="inv-total-staff" style="padding:10px 6px;text-align:right"></td>
        <td></td>
      </tr></tfoot>
    </table>
    <div style="border:2px dashed #bbb;border-radius:12px;padding:6px 12px 14px;margin-bottom:16px">
      <div style="font-weight:700;color:var(--primary);margin-top:8px">Add a service — tap to add</div>
      ${addList}
      <button onclick="addInvoiceRow('custom')" style="margin-top:12px;padding:8px 12px;border:2px solid #ddd;border-radius:20px;background:#fff;cursor:pointer;font-size:.85rem">＋ Other (type name &amp; price)</button>
    </div>
    <button class="btn-confirm" id="btn-create-invoice" style="width:100%" onclick="createInvoice()">🧾 Create Invoice</button>`;
  updateInvoiceTotals();
}

function setRowAmt(i, v)  { window._inv.rows[i].amt  = Number(v) || 0; updateInvoiceTotals(); }
function setRowName(i, v) { window._inv.rows[i].name = v; }

function removeInvoiceRow(i) {
  window._inv.rows.splice(i, 1);
  renderInvoiceForm();
}

function addInvoiceRow(v) {
  if (v === "") return;
  if (v === "custom") {
    window._inv.rows.push({ name: "", rec: 0, amt: 0, custom: true });
  } else {
    const s = ALL_SERVICES[Number(v)];
    window._inv.rows.push({ name: s.name, rec: s.base, amt: s.base, custom: false });
  }
  renderInvoiceForm();
}

function invoiceLines() {
  return window._inv.rows
    .map(l => ({ name: (l.name || "").trim() || "Other", amount: Math.round((Number(l.amt) || 0) * 100) / 100 }))
    .filter(l => l.amount > 0);
}

function updateInvoiceTotals() {
  const rec   = window._inv.rows.reduce((t, l) => t + l.rec, 0);
  const staff = invoiceLines().reduce((t, l) => t + l.amount, 0);
  document.getElementById("inv-total-rec").textContent   = money(rec);
  document.getElementById("inv-total-staff").textContent = money(staff);
}

async function createInvoice() {
  const lines = invoiceLines();
  const total = lines.reduce((t, l) => t + l.amount, 0);
  if (!(total > 0)) { alert("Enter the amount to charge."); return; }
  const btn = document.getElementById("btn-create-invoice");
  btn.disabled = true; btn.textContent = "Creating…";
  try {
    const d = await invoiceCall("invoice", { amount: total.toFixed(2), lines: JSON.stringify(lines) });
    if (!d.success) throw new Error(d.message || "Could not create the invoice.");
    window._inv.invoiceNo = d.invoiceNo;
    window._inv.amount    = d.amount;
    window._inv.charged   = lines;
    renderInvoiceIssued();
  } catch (e) {
    alert(e.message || "Connection error. Please try again.");
    btn.disabled = false; btn.textContent = "🧾 Create Invoice";
  }
}

function invoiceLinesHtml() {
  const info  = window._inv;
  const lines = info.charged || [{ name: "Services", amount: info.amount }];
  return lines.map(l => `
    <div style="display:flex;justify-content:space-between;padding:4px 0">
      <span>${escHtml(l.name)}</span><span>${money(l.amount)}</span>
    </div>`).join("");
}

function invoiceTextLink() {
  const info   = window._inv;
  const first  = (info.name || "").trim().split(/\s+/)[0];
  const lines  = (info.charged || []).map(l => `${l.name} ${money(l.amount)}`).join(", ");
  const body   = `Good Clip Hair Salon – Invoice ${info.invoiceNo}: ${lines ? lines + ". " : ""}Total ${money(info.amount)}. Thank you, ${first}! 💚`;
  const digits = (info.phone || "").replace(/\D/g, "");
  const sep    = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "&" : "?";
  return `sms:${digits}${sep}body=${encodeURIComponent(body)}`;
}

function renderInvoiceIssued() {
  const info = window._inv;
  const btnCss = "display:block;text-align:center;text-decoration:none;padding:12px;border-radius:10px;font-weight:700;border:none;cursor:pointer;font-size:.95rem;width:100%";
  document.getElementById("invoice-body").innerHTML = `
    ${info.banner}
    <h2 style="text-align:center;color:var(--primary);margin-bottom:4px">🧾 Invoice ${escHtml(info.invoiceNo)}</h2>
    <p style="text-align:center;color:var(--text-light);margin-bottom:16px">${escHtml(info.name)}</p>
    <div style="margin-bottom:8px">${invoiceLinesHtml()}</div>
    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:1.15rem;padding:10px 0;border-top:2px solid #ddd;margin-bottom:16px">
      <span>Total</span><span>${money(info.amount)}</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:20px">
      ${info.phone ? `<a href="${invoiceTextLink()}" style="${btnCss};background:#e3f2fd;color:#1565c0">📱 Text invoice to customer</a>` : ""}
      ${info.email ? `<button id="btn-email-invoice" onclick="emailInvoiceNow()" style="${btnCss};background:#f3e5f5;color:#6a1b9a">✉️ Email invoice to customer</button>` : ""}
      <p id="inv-send-status" style="text-align:center;font-size:.85rem;margin:0;min-height:1em"></p>
    </div>
    <div style="border-top:1px solid #eee;padding-top:16px">
      <h3 style="font-size:1rem;color:var(--primary);margin-bottom:10px">After the customer pays</h3>
      <div style="font-size:.8rem;color:#888;margin-bottom:6px">Payment method</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">
        ${["Card", "Zelle", "Apple Cash", "Cash"].map(m => `<button class="pay-method" data-m="${m}" onclick="setPayMethod('${m}')" style="flex:1;padding:12px;border:2px solid #e0e0e0;border-radius:10px;background:#fff;cursor:pointer;font-weight:700;font-size:.95rem">${m === "Card" ? "💳 " : m === "Zelle" ? "🏦 " : m === "Apple Cash" ? "📱 " : "💵 "}${m}</button>`).join("")}
      </div>
      <div style="font-size:.8rem;color:#888;margin-bottom:6px">Tip</div>
      <div style="display:flex;gap:8px;margin-bottom:10px">
        ${[15, 18, 20].map(p => `<button onclick="setTipPct(${p})" style="flex:1;padding:8px;border:2px solid #e0e0e0;border-radius:8px;background:#fff;cursor:pointer;font-weight:700">${p}%</button>`).join("")}
        <button onclick="setTipPct(0)" style="flex:1;padding:8px;border:2px solid #e0e0e0;border-radius:8px;background:#fff;cursor:pointer">No tip</button>
      </div>
      <select id="inv-tipm" style="width:100%;padding:12px;border:2px solid #e0e0e0;border-radius:10px;font-size:1rem;margin-bottom:10px;background:#fff">
        <option value="">Tip paid the same way</option>
        ${["Card", "Zelle", "Apple Cash", "Cash"].map(m => `<option value="${m}">Tip paid by ${m}</option>`).join("")}
      </select>
      <input id="inv-tip" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Tip amount $"
             style="width:100%;padding:12px;border:2px solid #e0e0e0;border-radius:10px;font-size:1.05rem;margin-bottom:10px">
      <button class="btn-confirm" id="btn-save-tip" style="width:100%" onclick="saveTipNow()">💾 Save payment &amp; tip</button>
    </div>`;
}

function setPayMethod(m) {
  window._inv.method = m;
  document.querySelectorAll(".pay-method").forEach(b => {
    const on = b.dataset.m === m;
    b.style.borderColor = on ? "#2e7d32" : "#e0e0e0";
    b.style.background  = on ? "#e8f5e9" : "#fff";
  });
}

function setTipPct(p) {
  document.getElementById("inv-tip").value = (window._inv.amount * p / 100).toFixed(2);
}

async function emailInvoiceNow() {
  const btn = document.getElementById("btn-email-invoice");
  const st  = document.getElementById("inv-send-status");
  btn.disabled = true;
  try {
    const d = await invoiceCall("emailInvoice", { lines: JSON.stringify(window._inv.charged || []) });
    st.style.color = d.success ? "#2e7d32" : "#c62828";
    st.textContent = d.success ? "✓ Invoice emailed." : (d.message || "Could not send the email.");
  } catch (e) {
    st.style.color = "#c62828"; st.textContent = "Connection error.";
  }
  btn.disabled = false;
}

async function saveTipNow() {
  if (!window._inv.method) { alert("Choose a payment method."); return; }
  const raw = document.getElementById("inv-tip").value;
  const tip = Math.round((Number(raw) || 0) * 100) / 100;
  const btn = document.getElementById("btn-save-tip");
  btn.disabled = true; btn.textContent = "Saving…";
  try {
    const tipMethod = document.getElementById("inv-tipm").value || window._inv.method;
    const d = await invoiceCall("tip", { tip: tip.toFixed(2), method: window._inv.method, tipMethod });
    if (!d.success) throw new Error(d.message || "Could not save.");
    window._inv.tip  = d.tip;
    window._inv.paid = "YES";
    window._inv.tipMethod = d.tipMethod;
    renderInvoicePaid();
  } catch (e) {
    alert(e.message || "Connection error. Please try again.");
    btn.disabled = false; btn.textContent = "💾 Save payment & tip";
  }
}

function renderInvoicePaid() {
  const info = window._inv;
  document.getElementById("invoice-body").innerHTML = `
    <div class="success-icon" style="background:#2e7d32">✓</div>
    <h2 style="color:#2e7d32;text-align:center;margin-bottom:4px">Paid</h2>
    <p style="text-align:center;color:var(--text-light);margin-bottom:16px">${escHtml(info.name)} · ${escHtml(info.invoiceNo)}</p>
    <div style="max-width:300px;margin:0 auto">
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Services</span><span>${money(info.amount)}</span></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Tip</span><span>${money(info.tip)}</span></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Paid by</span><span>${escHtml(info.method || "—")}${info.tipMethod && info.tipMethod !== info.method ? " · tip " + escHtml(info.tipMethod) : ""}</span></div>
      <div style="display:flex;justify-content:space-between;font-weight:700;font-size:1.15rem;padding:10px 0;border-top:2px solid #ddd">
        <span>Total received</span><span>${money(info.amount + info.tip)}</span>
      </div>
    </div>
    <p style="text-align:center;color:var(--text-light);font-size:.8rem;margin-top:12px">Saved to the Bookings sheet.</p>`;
}

// ─────────────────────────────────────────
//  DONE (salon only — finished client early)
// ─────────────────────────────────────────
async function performDone() {
  const bookingId = window._doneId;
  const btn = document.getElementById("btn-do-done");
  btn.disabled = true;
  btn.textContent = "Processing…";

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=done&bookingId=${encodeURIComponent(bookingId)}`);
    const data = await r.json();

    if (data.success) {
      const freedMsg = data.freedMinutes > 0
        ? `<strong>${data.freedMinutes} min</strong> freed up — now open for new bookings.`
        : `The appointment is marked complete.`;
      showInvoicePanel(bookingId,
        `<p style="text-align:center;color:#2e7d32;font-weight:700;margin-bottom:4px">✅ Marked as Done</p>` +
        `<p style="text-align:center;color:var(--text-light);font-size:.85rem;margin-bottom:16px">${freedMsg}</p>`);
    } else {
      alert(data.message || "Unable to mark done. Please try again.");
      btn.disabled = false;
      btn.textContent = "✅ Yes, Done";
    }
  } catch (e) {
    alert("Connection error. Please try again.");
    btn.disabled = false;
    btn.textContent = "✅ Yes, Done";
  }
}

// ─────────────────────────────────────────
//  NO-SHOW (salon only — customer didn't arrive)
// ─────────────────────────────────────────
async function performNoShow() {
  const bookingId = window._noshowId;
  const btn = document.getElementById("btn-do-noshow");
  btn.disabled = true;
  btn.textContent = "Processing…";

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=noshow&bookingId=${encodeURIComponent(bookingId)}`);
    const data = await r.json();

    if (data.success) {
      document.getElementById("panel-noshow").innerHTML = `
        <div class="success-icon" style="background:#6a1b9a">🚫</div>
        <h2 style="color:#6a1b9a;text-align:center">Marked as No-Show</h2>
        <p style="text-align:center;color:var(--text-light)">
          <strong>${data.name || ""}</strong>'s slot on ${data.date || ""} at ${data.time || ""}<br>
          has been freed up for new bookings.
        </p>`;
    } else {
      alert(data.message || "Unable to mark no-show. Please try again.");
      btn.disabled = false;
      btn.textContent = "🚫 Yes, No-Show";
    }
  } catch (e) {
    alert("Connection error. Please try again.");
    btn.disabled = false;
    btn.textContent = "🚫 Yes, No-Show";
  }
}

// ─────────────────────────────────────────
//  DECLINE (salon only — from email link)
// ─────────────────────────────────────────
async function performDecline() {
  const bookingId = window._declineId;
  const btn = document.getElementById("btn-do-decline");
  btn.disabled = true;
  btn.textContent = "Processing…";

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=decline&bookingId=${encodeURIComponent(bookingId)}`);
    const data = await r.json();

    if (data.success) {
      document.getElementById("panel-decline").innerHTML = `
        <div class="success-icon">✓</div>
        <h2 style="color:#2e7d32;text-align:center">Booking Declined</h2>
        <p style="text-align:center;color:var(--text-light);margin-bottom:20px">
          The customer has been notified.<br>The time slot is now available for other bookings.
        </p>`;
    } else {
      alert(data.message || "Unable to decline. Please try again.");
      btn.disabled = false;
      btn.textContent = "✕ Yes, Decline";
    }
  } catch (e) {
    alert("Connection error. Please try again.");
    btn.disabled = false;
    btn.textContent = "✕ Yes, Decline";
  }
}

// ─────────────────────────────────────────
//  CANCEL (from email link)
// ─────────────────────────────────────────
async function performCancel() {
  const bookingId = window._cancelId;
  const btn = document.getElementById("btn-do-cancel");
  btn.disabled = true;
  btn.textContent = "Cancelling…";

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=cancel&bookingId=${encodeURIComponent(bookingId)}`);
    const data = await r.json();

    if (data.success) {
      document.getElementById("panel-cancel").innerHTML = `
        <div class="success-icon">✓</div>
        <h2 style="color:#2e7d32;text-align:center">Appointment Cancelled</h2>
        <p style="text-align:center;color:var(--text-light);margin-bottom:20px">
          Your appointment has been cancelled. A confirmation email has been sent.
        </p>
        <button class="btn-primary" onclick="location.href=location.pathname">
          Book New Appointment
        </button>`;
    } else {
      alert(data.message || "Unable to cancel. Please call us.");
      btn.disabled = false;
      btn.textContent = "Yes, Cancel";
    }
  } catch (e) {
    alert("Connection error. Please try again.");
    btn.disabled = false;
    btn.textContent = "Yes, Cancel";
  }
}

// ─────────────────────────────────────────
//  RESCHEDULE (from email link)
// ─────────────────────────────────────────
let rCalYear, rCalMonth, rDate = null, rTime = null;

async function loadReschedule(bookingId) {
  const currentDiv = document.getElementById("reschedule-current");
  currentDiv.innerHTML = `<p style="text-align:center;color:var(--text-light);font-size:.9rem">Loading…</p>`;

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=getBooking&bookingId=${encodeURIComponent(bookingId)}`);
    const data = await r.json();

    if (!data.success) {
      currentDiv.innerHTML = `<p style="text-align:center;color:#c62828">${data.message || "Booking not found."}</p>`;
      document.getElementById("reschedule-picker").style.display = "none";
      return;
    }

    if (data.status === "CANCELLED" || data.status === "DECLINED") {
      currentDiv.innerHTML = `<p style="text-align:center;color:#c62828">This booking has been ${data.status.toLowerCase()} and cannot be rescheduled.</p>`;
      document.getElementById("reschedule-picker").style.display = "none";
      return;
    }

    window._rescheduleBooking = data;

    currentDiv.innerHTML = `
      <p style="font-size:.78rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--text-light);margin-bottom:10px">Current Appointment</p>
      ${row("Date",     data.date)}
      ${row("Time",     fmtTime(data.time))}
      ${row("Stylist",  data.stylist)}
      ${row("Services", data.services)}`;

    const now = new Date();
    rCalYear  = now.getFullYear();
    rCalMonth = now.getMonth();
    renderRCalendar();

  } catch(e) {
    currentDiv.innerHTML = `<p style="text-align:center;color:#c62828">Connection error. Please try again.</p>`;
  }
}

function renderRCalendar() {
  document.getElementById("r-month-label").textContent = `${MONTHS[rCalMonth]} ${rCalYear}`;
  const cal = document.getElementById("r-calendar");
  cal.innerHTML = "";

  DAYS.forEach(d => {
    const h = document.createElement("div");
    h.className = "cal-hdr";
    h.textContent = d;
    cal.appendChild(h);
  });

  const today   = new Date(); today.setHours(0,0,0,0);
  const maxDate = new Date(today);
  maxDate.setMonth(maxDate.getMonth() + CFG.maxBookAheadMonths);

  const firstDow = new Date(rCalYear, rCalMonth, 1).getDay();
  const daysInMo = new Date(rCalYear, rCalMonth + 1, 0).getDate();

  for (let i = 0; i < firstDow; i++) {
    const e = document.createElement("div");
    e.className = "cal-day empty";
    cal.appendChild(e);
  }

  for (let d = 1; d <= daysInMo; d++) {
    const date   = new Date(rCalYear, rCalMonth, d);
    const dow    = date.getDay();
    const past   = date < today;
    const tooFar = date > maxDate;
    const open   = CFG.openDays.includes(dow);
    const avail  = !past && !tooFar && open;

    const isToday    = date.getTime() === today.getTime();
    const isSelected = rDate &&
      rDate.getFullYear() === rCalYear &&
      rDate.getMonth()    === rCalMonth &&
      rDate.getDate()     === d;

    const el = document.createElement("div");
    el.textContent = d;

    let cls = "cal-day";
    if      (isSelected) cls += " selected";
    else if (past)       cls += " past";
    else if (!open || tooFar) cls += " closed";
    else                 cls += " available";
    if (isToday && !isSelected) cls += " today";

    el.className = cls;
    if (avail) el.addEventListener("click", () => rPickDate(new Date(rCalYear, rCalMonth, d)));
    cal.appendChild(el);
  }
}

function rPickDate(date) {
  rDate = date;
  rTime = null;
  document.getElementById("btn-do-reschedule").disabled = true;
  renderRCalendar();
  rFetchSlots(date);
}

async function rFetchSlots(date) {
  const sec  = document.getElementById("r-time-slots-section");
  const wrap = document.getElementById("r-time-slots");
  sec.style.display = "block";
  wrap.innerHTML = `<div class="slots-loading">Loading times…</div>`;

  document.getElementById("r-selected-date-label").textContent =
    `— ${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;

  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?action=slots&date=${fmtDate(date)}&excludeId=${encodeURIComponent(window._rescheduleId)}`);
    const data = await r.json();
    S.bookedSlots = data.booked || [];
  } catch {
    S.bookedSlots = [];
  }

  const bk       = window._rescheduleBooking;
  const totalDur = Number(bk.duration);
  const savedDate = S.date;
  S.date = date;

  const slots = genSlots(totalDur, rDate);
  wrap.innerHTML = "";

  if (!slots.length) {
    wrap.innerHTML = `<p style="color:var(--text-light);font-size:.88rem">No available times for this date.</p>`;
    S.date = savedDate;
    return;
  }

  slots.forEach(({ label, val }) => {
    const el = document.createElement("div");
    el.className = "slot";
    el.textContent = label;
    if (rTime === val) el.classList.add("selected");
    el.addEventListener("click", () => {
      rTime = val;
      // Update selection visually without re-fetching (avoids race condition)
      document.querySelectorAll("#r-time-slots .slot").forEach(s => s.classList.remove("selected"));
      el.classList.add("selected");
      document.getElementById("btn-do-reschedule").disabled = false;
    });
    wrap.appendChild(el);
  });

  S.date = savedDate;
}

function rPrevMonth() {
  rCalMonth--; if (rCalMonth < 0) { rCalMonth = 11; rCalYear--; }
  rDate = null; rTime = null;
  renderRCalendar();
  document.getElementById("r-time-slots-section").style.display = "none";
  document.getElementById("btn-do-reschedule").disabled = true;
}

function rNextMonth() {
  rCalMonth++; if (rCalMonth > 11) { rCalMonth = 0; rCalYear++; }
  rDate = null; rTime = null;
  renderRCalendar();
  document.getElementById("r-time-slots-section").style.display = "none";
  document.getElementById("btn-do-reschedule").disabled = true;
}

async function submitReschedule() {
  const btn = document.getElementById("btn-do-reschedule");
  btn.disabled = true;
  btn.textContent = "Rescheduling…";

  const params = new URLSearchParams({
    action:    "reschedule",
    bookingId: window._rescheduleId,
    date:      fmtDate(rDate),
    time:      rTime,
  });

  const ctrl    = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 60000);
  try {
    const r    = await fetch(`${CFG.SCRIPT_URL}?${params}`, { signal: ctrl.signal });
    clearTimeout(timeout);
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error("Invalid response from server. Please redeploy Apps Script."); }

    if (data.success) {
      document.getElementById("panel-reschedule").innerHTML = `
        <div class="success-icon" style="background:#e65100;font-size:1.5rem">🔄</div>
        <h2 style="color:#e65100;text-align:center">Appointment Rescheduled!</h2>
        <p style="text-align:center;color:var(--text-light);margin:12px 0 24px">
          Your new appointment is confirmed for<br>
          <strong>${fmtDateLabel(rDate)}</strong> at <strong>${fmtTime(rTime)}</strong>.<br>
          A confirmation email has been sent.
        </p>
        <button class="btn-primary" onclick="location.href=location.pathname">
          Book Another Appointment
        </button>`;
    } else {
      alert(data.message || "Unable to reschedule. Please try again.");
      btn.disabled = false;
      btn.textContent = "🔄 Confirm Reschedule";
    }
  } catch(e) {
    clearTimeout(timeout);
    alert(e.name === "AbortError"
      ? "Request timed out. Please try again."
      : (e.message || "Connection error. Please try again."));
    btn.disabled = false;
    btn.textContent = "🔄 Confirm Reschedule";
  }
}

// ─────────────────────────────────────────
//  RESET
// ─────────────────────────────────────────
function resetForm() {
  S = { selected: new Set(), date: null, time: null, bookedSlots: [], customer: {} };
  ["inp-name","inp-phone","inp-email","inp-notes"].forEach(id => {
    document.getElementById(id).value = "";
  });
  const carrierEl0 = document.getElementById("inp-carrier");
  if (carrierEl0) carrierEl0.value = "";
  const carrierGrp0 = document.getElementById("carrier-group");
  if (carrierGrp0) carrierGrp0.style.display = "none";
  buildServices();
  document.getElementById("service-summary").classList.remove("visible");
  document.getElementById("btn-step1").disabled = true;
  document.getElementById("btn-step2").disabled = true;
  // Khôi phục nút Confirm (sau lần book trước nó bị để disabled + "Submitting…")
  const confirmBtn = document.getElementById("btn-confirm");
  confirmBtn.disabled = false;
  confirmBtn.textContent = "✓ Confirm Booking";
  document.getElementById("time-slots-section").style.display = "none";
  const now = new Date();
  calYear = now.getFullYear(); calMonth = now.getMonth();
  goToStep(1);
  renderCalendar();
}

function toggleCarrier() {
  const email = document.getElementById("inp-email");
  const grp   = document.getElementById("carrier-group");
  if (!email || !grp) return;
  grp.style.display = email.value.trim() ? "none" : "block";
}

// ─────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────
function getSelected() {
  return Object.values(SERVICES).flat().filter(s => S.selected.has(s.id));
}
function getTotalDur() {
  return getSelected().reduce((t, s) => t + s.dur, 0);
}
function pad(n) { return String(n).padStart(2, "0"); }
function fmtDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function fmtDateLabel(d) {
  const dow = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  return `${dow[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
function fmtTime(val) {
  const [h, m] = val.split(":").map(Number);
  const per = h < 12 ? "AM" : "PM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${pad(m)} ${per}`;
}
function calcEnd(startVal, dur) {
  const [h, m] = startVal.split(":").map(Number);
  const total  = h * 60 + m + dur;
  return `${pad(Math.floor(total/60))}:${pad(total%60)}`;
}

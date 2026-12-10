// OD / exemption screen. All numbers come from the college SIS (see DATA.md).
(function () {
  "use strict";

  var STATUS = { NV: "Not verified", PV: "Partially verified", V: "Verified", R: "Rejected", W: "Withdrawn" };

  function el(tag, style, text) {
    var n = document.createElement(tag);
    if (style) n.style.cssText = style;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function num(v) { var n = Number(v); return v === null || v === undefined || v === "" || !isFinite(n) ? null : n; }

  // yyyy-mm-dd in phone time; accepts ISO strings, timestamps and dd-mm-yyyy.
  function day(v) {
    var m = typeof v === "string" && v.match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (m) return m[3] + "-" + m[2] + "-" + m[1];
    var d = new Date(v);
    if (v === null || v === undefined || isNaN(d)) return "";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function sessionName(s) { return String(typeof s === "string" ? s : (s && s.session) || "").toLowerCase(); }

  // Absent hours that fall inside each exemption. One hour is never counted twice.
  function match(exemptions, absent) {
    var used = {};
    var order = { V: 0, PV: 1, NV: 2, R: 3, W: 4 };
    return (exemptions || []).slice()
      .sort(function (a, b) { return (order[a.status] === undefined ? 5 : order[a.status]) - (order[b.status] === undefined ? 5 : order[b.status]); })
      .map(function (x) {
        var from = day(x.fromDate), to = day(x.toDate) || from;
        var wanted = (x.sessions || []).map(sessionName).filter(Boolean);
        var dead = x.status === "R" || x.status === "W";
        var hours = [];
        (absent || []).forEach(function (rec) {
          var d = day(rec && rec.date);
          if (dead || !d || !from || d < from || d > to) return;
          (rec.sessions || []).forEach(function (s, i) {
            if (wanted.length && wanted.indexOf(sessionName(s)) < 0) return;
            var key = d + "|" + i + "|" + (s.courseCode || "") + "|" + (s.startTime || "");
            if (used[key]) return;
            used[key] = true;
            hours.push({ date: d, course: s.courseCode || s.courseTitle || "?" });
          });
        });
        return { raw: x, from: from, to: to, hours: hours, counted: x.status === "NV" || x.status === "PV", dead: dead };
      });
  }

  function verdict(attended, entered) {
    var pct = (attended / entered) * 100;
    if (pct >= 75) {
      return { pct: pct, text: "You can miss " + Math.floor(attended / 0.75 - entered + 1e-9) + " more hours and stay at 75%." };
    }
    return { pct: pct, text: "Attend next " + Math.ceil((0.75 * entered - attended) / 0.25 - 1e-9) + " hours to reach 75%." };
  }

  var CARD = "background:#131a2a;border:1px solid #263247;border-radius:14px;padding:14px;margin:0 0 12px";
  var DIM = "color:#94a3b8;font-size:12px;margin:4px 0 0";

  function section(parent, title) {
    var c = el("div", CARD);
    c.appendChild(el("div", "font-weight:800;margin-bottom:6px", title));
    parent.appendChild(c);
    return c;
  }

  function render(body, data) {
    body.textContent = "";
    var s = data.summary || {};
    var entered = num(s.enteredTillDate), present = num(s.presentCountTillDate), withEx = num(s.presentWithExemptionCountTillDate);

    var official = section(body, "School's numbers");
    [["Without OD", s.netPresentPercentageTillDate, present], ["With OD / exemption", s.netPresentExcemptionPercentage, withEx]].forEach(function (r) {
      official.appendChild(el("div", "display:flex;justify-content:space-between;padding:3px 0",
        r[0] + ": " + (r[1] === undefined || r[1] === null ? "-" : r[1] + "%") + "  (" + (r[2] === null ? "-" : r[2]) + " / " + (entered === null ? "-" : entered) + " h)"));
    });
    official.appendChild(el("div", DIM, "OD hours the school has counted: " + (num(s.exemptionCountTillDate) === null ? "-" : s.exemptionCountTillDate)));

    var rows = data.exemptions ? match(data.exemptions, data.absent) : [];
    var calc = section(body, "My OD calculation (estimate)");
    var big = el("div", "font-size:34px;font-weight:900");
    var note = el("div", DIM);
    var extra = el("input", "width:90px;margin-left:8px;padding:6px;border-radius:8px;border:1px solid #334155;background:#0b0f19;color:#fff;font-size:16px");
    extra.type = "number";
    extra.min = "0";
    extra.inputMode = "numeric";

    function update() {
      var base = withEx !== null ? withEx : present;
      if (base === null || !entered) { big.textContent = "-"; note.textContent = "School has not sent hour counts yet."; return; }
      var add = rows.reduce(function (t, r) { return t + (r.counted ? r.hours.length : 0); }, 0) + Math.max(0, Math.floor(Number(extra.value) || 0));
      var attended = Math.min(entered, base + add);
      var v = verdict(attended, entered);
      big.textContent = v.pct.toFixed(2) + "%";
      big.style.color = v.pct >= 75 ? "#34d399" : "#fb7185";
      note.textContent = attended + " / " + entered + " h (school " + base + " + " + (attended - base) + " OD h). " + v.text;
    }
    extra.addEventListener("input", update);
    calc.appendChild(big);
    calc.appendChild(note);
    var line = el("label", "display:block;margin-top:10px;font-size:13px", "Extra OD hours not applied yet:");
    line.appendChild(extra);
    calc.appendChild(line);
    calc.appendChild(el("div", DIM, "Ticked OD below is added. Pending OD is ticked. Tick a verified OD only if the school's number does not include it."));

    var list = section(body, "My OD / exemptions");
    if (!data.exemptions) list.appendChild(el("div", DIM, "Could not load the OD list: " + (data.errors.exemptions || "unknown error")));
    else if (!rows.length) list.appendChild(el("div", DIM, "No OD or exemption applied in SIS."));
    if (data.exemptions && !data.absent) list.appendChild(el("div", DIM, "Absent hours did not load, so OD hours cannot be matched."));
    rows.forEach(function (r) {
      var row = el("label", "display:flex;gap:10px;padding:8px 0;border-top:1px solid #263247;" + (r.dead ? "opacity:.5" : ""));
      var box = el("input", "width:20px;height:20px;flex:none");
      box.type = "checkbox";
      box.checked = r.counted;
      box.disabled = r.dead;
      box.addEventListener("change", function () { r.counted = box.checked; update(); });
      var text = el("div");
      text.appendChild(el("div", "font-weight:700", (r.raw.exemptionType || r.raw.category || "Exemption") + " - " + (STATUS[r.raw.status] || r.raw.status || "")));
      text.appendChild(el("div", DIM, r.from + (r.to !== r.from ? " to " + r.to : "") + (r.raw.reason ? " - " + r.raw.reason : "")));
      text.appendChild(el("div", DIM, r.hours.length + " absent hour(s) covered" + (r.hours.length ? ": " + r.hours.map(function (h) { return h.course; }).join(", ") : "")));
      row.appendChild(box);
      row.appendChild(text);
      list.appendChild(row);
    });
    update();

    var subjects = data.subjects && data.subjects.attendanceDetails;
    var sub = section(body, "Subject wise (school's numbers)");
    if (!subjects || !subjects.length) sub.appendChild(el("div", DIM, data.errors.subjects ? "Could not load: " + data.errors.subjects : "No subject records yet."));
    (subjects || []).forEach(function (item) {
      var h = item.hours || {}, p = item.percentage || {};
      var row = el("div", "padding:8px 0;border-top:1px solid #263247");
      row.appendChild(el("div", "font-weight:700", ((item.course && item.course.code) || "") + " " + ((item.course && item.course.title) || "")));
      row.appendChild(el("div", DIM, "Present " + (h.present || 0) + " / " + (h.total || 0) + " h = " + (p.present || 0) + "%  |  OD " + (h.exemption || 0) + " h, with OD " + (p.exemption || 0) + "%"));
      sub.appendChild(row);
    });

    var where = section(body, "Where your data lives");
    [
      "Password check: accounts.psgitech.ac.in (college login server)",
      "Attendance, OD, marks, timetable: laudea.psgitech.ac.in/sis (college server)",
      "Saved login: this iPhone's Keychain only",
      "No Render or other server is used"
    ].forEach(function (t) { where.appendChild(el("div", "font-size:13px;padding:2px 0", t)); });
  }

  var FIELD = "display:block;width:100%;box-sizing:border-box;margin:4px 0 10px;padding:10px;border-radius:10px;border:1px solid #334155;background:#0b0f19;color:#fff;font-size:16px";
  var PRIMARY = "width:100%;padding:12px;border-radius:10px;border:0;background:#6366f1;color:#fff;font-weight:800;font-size:16px";

  function field(parent, label, node) {
    parent.appendChild(el("div", "font-size:13px;color:#cbd5e1", label));
    node.style.cssText = FIELD;
    parent.appendChild(node);
    return node;
  }

  function option(select, value, text) {
    var o = el("option", null, text);
    o.value = value;
    select.appendChild(o);
  }

  function input(type) { var i = el("input"); i.type = type; return i; }

  function base64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(",")[1]); };
      reader.onerror = function () { reject(new Error("Could not read the PDF.")); };
      reader.readAsDataURL(file);
    });
  }

  function time12(t) {
    var p = String(t || "").split(":"), h = parseInt(p[0], 10);
    return isNaN(h) ? "" : (h % 12 || 12) + ":" + p[1] + " " + (h >= 12 ? "PM" : "AM");
  }

  // Local midnight of yyyy-mm-dd, sent the way the school page sends it.
  function midnight(v) { var p = v.split("-"); return new Date(p[0], p[1] - 1, p[2]).toISOString(); }

  async function applyForm(card, refresh) {
    card.textContent = "";
    card.appendChild(el("div", "font-weight:800;margin-bottom:6px", "Apply OD / exemption"));
    var status = el("div", "font-size:13px;margin-top:8px", "Loading form from school...");
    card.appendChild(status);
    var meta;
    try { meta = await window.laudeaOdForm(); }
    catch (err) { status.textContent = "Could not load the form: " + err.message; return; }
    if (!meta.types.length) { status.textContent = "School lists no exemption types for you."; return; }
    status.remove();

    var type = field(card, "Exemption type", el("select"));
    option(type, "", "Choose");
    meta.types.forEach(function (t, i) { option(type, String(i), t.exemptionType); });
    var category = field(card, "Category", el("select"));
    var from = field(card, "From date", input("date"));
    var to = field(card, "To date", input("date"));
    from.max = to.max = day(new Date());
    var sessionBox = el("div", "margin-bottom:10px");
    card.appendChild(sessionBox);
    var reason = field(card, "Reason", el("textarea"));
    reason.rows = 3;
    var proof = field(card, "Proof (PDF, max 10 MB, optional)", input("file"));
    proof.accept = "application/pdf";
    var send = el("button", PRIMARY, "Submit to college");
    send.type = "button";
    card.appendChild(send);
    card.appendChild(status);
    status.textContent = "";

    var picks = [];
    function sync() {
      var bySession = category.value === "Session";
      to.disabled = bySession;
      if (bySession) to.value = from.value;
      sessionBox.style.display = bySession ? "block" : "none";
    }
    meta.sessions.forEach(function (s) {
      var line = el("label", "display:flex;gap:10px;align-items:center;padding:6px 0;font-size:14px");
      var box = input("checkbox");
      box.style.cssText = "width:20px;height:20px";
      var timeRange = time12(s.start) + " - " + time12(s.end);
      line.appendChild(box);
      line.appendChild(el("span", null, s.session + "  (" + timeRange + ")"));
      sessionBox.appendChild(line);
      picks.push({ box: box, value: { timeRange: timeRange, session: s.session } });
    });
    type.addEventListener("change", function () {
      category.textContent = "";
      var chosen = meta.types[Number(type.value)];
      var allowed = type.value === "" || !chosen ? [] : ["Day", "Session"].filter(function (c) { return String(chosen.category || "").indexOf(c) >= 0; });
      allowed.forEach(function (c) { option(category, c, c); });
      sync();
    });
    category.addEventListener("change", sync);
    from.addEventListener("change", sync);
    sync();

    var busy = false;
    send.addEventListener("click", async function () {
      if (busy) return;
      var chosen = type.value === "" ? null : meta.types[Number(type.value)];
      var bySession = category.value === "Session";
      var sessions = bySession ? picks.filter(function (p) { return p.box.checked; }).map(function (p) { return p.value; }) : undefined;
      var file = proof.files && proof.files[0];
      var end = bySession ? from.value : to.value;
      var problem = !chosen ? "Choose an exemption type." : !category.value ? "Choose a category." :
        !from.value || !end ? "Choose the dates." : end < from.value ? "To date is before From date." :
        end > day(new Date()) ? "School does not accept future dates." :
        bySession && !sessions.length ? "Tick at least one session." : !reason.value.trim() ? "Write a reason." :
        file && !/\.pdf$/i.test(file.name) ? "Proof must be a PDF." : file && file.size > 10 * 1024 * 1024 ? "PDF is over 10 MB." : "";
      if (problem) { status.textContent = problem; return; }
      if (!window.confirm("Send to college?\n\n" + chosen.exemptionType + " (" + category.value + ")\n" + from.value + (end !== from.value ? " to " + end : "") +
        (bySession ? "\n" + sessions.map(function (s) { return s.session; }).join(", ") : "") + "\n" + reason.value.trim() + "\n" + (file ? "Proof: " + file.name : "No proof attached"))) return;
      busy = true;
      send.disabled = true;
      status.textContent = "Sending...";
      try {
        await window.laudeaApplyOd({
          exemption: { category: category.value, type: chosen.exemptionType, id: chosen._id },
          date: { from: midnight(from.value), to: midnight(end) },
          sessions: sessions,
          reason: reason.value.trim(),
          file: file ? { name: file.name, base64: await base64(file) } : null
        });
        window.alert("Applied. It stays 'Not verified' until college staff check it.");
        refresh();
      } catch (err) {
        status.textContent = "Not sent: " + err.message;
        busy = false;
        send.disabled = false;
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var open = el("button", "position:fixed;right:14px;bottom:calc(env(safe-area-inset-bottom) + 96px);z-index:9998;width:58px;height:58px;border-radius:50%;border:0;background:#6366f1;color:#fff;font-weight:900;font-size:17px;box-shadow:0 6px 18px rgba(0,0,0,.45);display:none", "OD");
    open.type = "button";
    var panel = el("div", "position:fixed;inset:0;z-index:10000;background:#0b0f19;color:#e2e8f0;overflow:auto;display:none;padding:calc(env(safe-area-inset-top) + 12px) 14px calc(env(safe-area-inset-bottom) + 24px);font-family:-apple-system,system-ui,sans-serif");
    var top = el("div", "display:flex;justify-content:space-between;align-items:center;margin-bottom:12px");
    var close = el("button", "padding:8px 14px;border-radius:999px;border:1px solid #475569;background:transparent;color:#cbd5e1", "Close");
    close.type = "button";
    top.appendChild(el("div", "font-size:20px;font-weight:900", "OD / Exemption"));
    top.appendChild(close);
    var body = el("div");
    panel.appendChild(top);
    panel.appendChild(body);
    document.body.appendChild(open);
    document.body.appendChild(panel);

    close.addEventListener("click", function () { panel.style.display = "none"; });
    async function load() {
      body.textContent = "Loading from college SIS...";
      try {
        render(body, await window.laudeaOdData());
        var card = el("div", CARD);
        var start = el("button", PRIMARY, "Apply OD / exemption");
        start.type = "button";
        start.addEventListener("click", function () { applyForm(card, load); });
        card.appendChild(start);
        body.insertBefore(card, body.firstChild);
      } catch (err) { body.textContent = "Could not load: " + err.message; }
    }
    open.addEventListener("click", function () {
      panel.style.display = "block";
      load();
    });

    // Show the button only while signed in (no password box on screen).
    function check() {
      var signedIn = window.laudeaSignedIn && window.laudeaSignedIn() && !document.querySelector('input[type="password"]');
      open.style.display = signedIn ? "block" : "none";
      if (!signedIn) panel.style.display = "none";
    }
    new MutationObserver(function () { setTimeout(check, 100); }).observe(document.getElementById("root"), { childList: true, subtree: true });
    check();
  });
})();

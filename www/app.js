// Screens. Data comes from api.js. Text is always set as text, never as HTML.
(function () {
  "use strict";

  var STATUS = { NV: "Not verified", PV: "Partly verified", V: "Verified", R: "Rejected", W: "Withdrawn" };
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var TABS = [["home", "Attendance"], ["od", "OD"], ["marks", "Marks"], ["time", "Timetable"]];
  var CORE = ["summary", "student", "subjects", "present", "absent", "exemptions"];
  var CACHE = "att_cache";

  var data = {}, errors = {}, busy = {}, roll = null, tab = "home", savedAt = null, banner = "";
  var pickedDay = Math.min(Math.max(new Date().getDay() - 1, 0), 5);
  var generation = 0; // changes on logout, so late replies are dropped

  var main = document.querySelector("main"), nav = document.querySelector("nav");

  function h(tag, cls) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      n.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
    }
    return n;
  }
  function button(cls, text, onClick) {
    var b = h("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  // ---------- numbers ----------
  function num(v) { var n = Number(v); return v === null || v === undefined || v === "" || !isFinite(n) ? null : n; }
  function pct(a, b) { return b ? Math.round((a / b) * 1000) / 10 : null; }
  function show(v) { return v === null ? "-" : (Math.round(v * 10) / 10) + "%"; }
  function tone(v) { return v === null ? "soft" : v >= 75 ? "safe" : "short"; }

  function advice(attended, total) {
    if (!total) return "";
    var skip = Math.floor(attended / 0.75 - total + 1e-9);
    if (skip > 0) return "You can skip " + skip + (skip === 1 ? " hour" : " hours");
    if (attended >= 0.75 * total) return "Do not skip the next hour";
    var need = Math.ceil((0.75 * total - attended) / 0.25 - 1e-9);
    return "Attend the next " + need + (need === 1 ? " hour" : " hours") + " to reach 75%";
  }

  // yyyy-mm-dd in phone time; accepts ISO strings, timestamps and dd-mm-yyyy.
  function day(v) {
    var m = typeof v === "string" && v.match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (m) return m[3] + "-" + m[2] + "-" + m[1];
    var d = new Date(v);
    if (v === null || v === undefined || isNaN(d)) return "";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function nice(iso) { return iso ? iso.split("-").reverse().join("-") : ""; }
  function list(v) { return Array.isArray(v) ? v : []; }
  function sessionName(s) { return String(typeof s === "string" ? s : (s && s.session) || "").toLowerCase(); }
  function waiting(status) { return status === "NV" || status === "PV"; }

  // Absent hours that fall inside each exemption. One hour is never counted twice.
  function exemptionRows() {
    var used = {}, order = { V: 0, PV: 1, NV: 2, R: 3, W: 4 };
    function rank(x) { return order[x.status] === undefined ? 5 : order[x.status]; }
    return list(data.exemptions).slice()
      .sort(function (a, b) { return rank(a) - rank(b); })
      .map(function (x) {
        var from = day(x.fromDate), to = day(x.toDate) || from;
        var wanted = (x.sessions || []).map(sessionName).filter(Boolean);
        var dead = x.status === "R" || x.status === "W";
        var hours = [];
        list(data.absent).forEach(function (rec) {
          var d = day(rec && rec.date);
          if (dead || !d || !from || d < from || d > to) return;
          (rec.sessions || []).forEach(function (s, i) {
            if (wanted.length && wanted.indexOf(sessionName(s)) < 0) return;
            var key = d + "|" + i + "|" + (s.courseCode || "") + "|" + (s.startTime || "");
            if (used[key]) return;
            used[key] = true;
            hours.push(s.courseCode || s.courseTitle || "?");
          });
        });
        return { raw: x, from: from, to: to, hours: hours };
      });
  }

  // Per subject, without and with OD. School figures first; otherwise counted from the hour records.
  function subjectRows() {
    var pending = {}, covered = {};
    exemptionRows().forEach(function (r) {
      r.hours.forEach(function (code) {
        covered[code] = (covered[code] || 0) + 1;
        if (waiting(r.raw.status)) pending[code] = (pending[code] || 0) + 1;
      });
    });
    var school = list(data.subjects && data.subjects.attendanceDetails).map(function (item) {
      var hrs = item.hours || {}, p = item.percentage || {}, c = item.course || {};
      var present = num(hrs.present) || 0, od = num(hrs.exemption) || 0, total = num(hrs.total) || 0;
      return {
        code: c.code || "", title: c.title || c.code || "?", present: present, od: od, total: total,
        without: num(p.present) !== null ? num(p.present) : pct(present, total),
        withOd: num(p.exemption) !== null ? num(p.exemption) : pct(present + od, total),
        pending: pending[c.code] || 0, counted: false
      };
    });
    var known = school.map(function (r) { return r.code; }), by = {};
    ["present", "absent"].forEach(function (key) {
      list(data[key]).forEach(function (rec) {
        (rec.sessions || []).forEach(function (s) {
          var code = s.courseCode || s.courseTitle;
          if (!code || known.indexOf(code) >= 0) return;
          by[code] = by[code] || { code: code, title: s.courseTitle || code, present: 0, absent: 0 };
          by[code][key]++;
        });
      });
    });
    var counted = Object.keys(by).map(function (code) {
      var s = by[code], total = s.present + s.absent, od = Math.min(s.absent, covered[code] || 0);
      return {
        code: code, title: s.title, present: s.present, od: od, total: total,
        without: pct(s.present, total), withOd: pct(s.present + od, total), pending: 0, counted: true
      };
    });
    return school.concat(counted).sort(function (a, b) {
      return (a.withOd === null ? 101 : a.withOd) - (b.withOd === null ? 101 : b.withOd);
    });
  }

  function totals() {
    var s = data.summary || {};
    var entered = num(s.enteredTillDate);
    var present = num(s.presentCountTillDate), withOd = num(s.presentWithExemptionCountTillDate);
    var without = num(s.netPresentPercentageTillDate), w = num(s.netPresentExcemptionPercentage);
    return {
      entered: entered, present: present, withHours: withOd === null ? present : withOd,
      without: without !== null ? without : pct(present, entered),
      withOd: w !== null ? w : pct(withOd, entered),
      pending: exemptionRows().reduce(function (n, r) { return n + (waiting(r.raw.status) ? r.hours.length : 0); }, 0)
    };
  }

  // ---------- shared pieces ----------
  function bar(without, withOd) {
    var el = h("div", "bar " + tone(withOd === null ? without : withOd));
    if (without !== null && withOd !== null && withOd > without) {
      var od = h("i", "od");
      od.style.left = Math.min(without, 100) + "%";
      od.style.width = Math.max(Math.min(withOd, 100) - without, 0) + "%";
      el.appendChild(od);
    }
    var base = h("i");
    base.style.width = Math.min(without || 0, 100) + "%";
    el.appendChild(base);
    el.appendChild(h("b"));
    return el;
  }

  function status(names) {
    var out = [];
    if (banner) out.push(h("div", "note bad", banner));
    var failed = names.filter(function (n) { return errors[n]; });
    if (failed.length) out.push(h("div", "note bad", "Could not load " + failed.join(", ") + ". " + errors[failed[0]]));
    if (names.some(function (n) { return busy[n]; })) out.push(h("div", "soft", savedAt ? "Updating from college..." : "Loading from college..."));
    return out;
  }

  // ---------- screens ----------
  var openSubject = {};

  function home() {
    var t = totals(), s = data.student || {};
    var name = s.name || [s.firstName, s.lastName].filter(Boolean).join(" ") || roll;
    var out = [h("header", null,
      h("div", null, h("h1", null, name), h("div", "soft", roll + (savedAt ? ". Updated " + new Date(savedAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""))),
      button("link", "Refresh", refresh))];
    out = out.concat(status(CORE));

    if (data.summary) {
      var main_ = t.withOd === null ? t.without : t.withOd;
      out.push(h("div", "sheet total",
        h("div", "pct " + tone(main_), show(main_)),
        h("div", null, "with OD. " + show(t.without) + " without."),
        bar(t.without, t.withOd),
        h("div", "name", advice(t.withHours, t.entered)),
        t.pending && t.entered ? h("div", "soft", "If your pending OD (" + t.pending + " h) is approved: " + show(pct(Math.min(t.entered, t.withHours + t.pending), t.entered))) : null));
    }

    var rows = subjectRows();
    if (rows.length) {
      out.push(h("h2", null, "Subjects, lowest first"));
      var sheet = h("div", "sheet");
      rows.forEach(function (r) {
        var d = h("details", "row",
          h("summary", null,
            h("div", "line", h("span", "name", r.title), h("span", "pct " + tone(r.withOd), show(r.withOd))),
            bar(r.without, r.withOd),
            h("div", "line soft", h("span", null, advice(r.present + r.od, r.total)), h("span", null, show(r.without) + " without OD"))),
          h("div", "more",
            h("div", "pair", h("span", null, "Code"), h("span", null, r.code)),
            h("div", "pair", h("span", null, "Present"), h("span", null, r.present + " of " + r.total + " h")),
            h("div", "pair", h("span", null, "OD hours"), h("span", null, r.od)),
            r.pending ? h("div", "pair", h("span", null, "If pending OD is approved"), h("span", null, show(pct(Math.min(r.total, r.present + r.od + r.pending), r.total)))) : null,
            r.counted ? h("div", "soft", "Counted by this app from your hour records, including pending OD.") : null));
        d.open = !!openSubject[r.code];
        d.addEventListener("toggle", function () { openSubject[r.code] = d.open; });
        sheet.appendChild(d);
      });
      out.push(sheet);
    }
    return out;
  }

  function od() {
    var t = totals();
    var out = [h("header", null, h("h1", null, "OD and exemption"))];
    out = out.concat(status(["summary", "absent", "exemptions"]));
    out.push(button("primary", "Apply for OD", applyScreen));

    if (data.summary && t.entered) {
      var result = h("div", "name");
      var extra = h("input");
      extra.type = "number"; extra.min = "0"; extra.inputMode = "numeric"; extra.id = "extra"; extra.placeholder = "0";
      var count = function () {
        var more = Math.max(0, num(extra.value) || 0);
        var have = Math.min(t.entered, t.withHours + t.pending + more);
        result.textContent = show(pct(have, t.entered)) + ". " + advice(have, t.entered);
      };
      extra.addEventListener("input", count);
      count();
      var label = h("label", null, "Extra OD hours you expect");
      label.htmlFor = "extra";
      out.push(h("h2", null, "If your OD is approved"),
        h("div", "sheet", h("div", "row",
          h("div", "soft", "School figure " + show(t.withOd) + (t.pending ? ", plus " + t.pending + " h pending" : "") + ". Estimate only."),
          label, extra, h("div", "more", result))));
    }

    out.push(h("h2", null, "Your applications"));
    var sheet = h("div", "sheet");
    exemptionRows().forEach(function (r) {
      var x = r.raw;
      sheet.appendChild(h("div", "row",
        h("div", "line", h("span", "name", x.exemptionType || "Exemption"), h("span", x.status === "V" ? "safe" : x.status === "R" ? "short" : "soft", STATUS[x.status] || x.status || "")),
        h("div", "soft", nice(r.from) + (r.to !== r.from ? " to " + nice(r.to) : "")),
        x.reason ? h("div", null, x.reason) : null,
        h("div", "soft", r.hours.length ? r.hours.length + " absent h covered: " + r.hours.join(", ") : "No absent hours covered")));
    });
    if (!sheet.children.length) sheet.appendChild(h("div", "row soft", data.exemptions ? "No applications yet." : "Nothing loaded yet."));
    out.push(sheet);
    return out;
  }

  function mark(m) {
    var v = m && (m.actual !== undefined && m.actual !== null ? m.actual : m);
    if (!v) return null;
    var got = num(v.secured), max = num(v.max);
    return got === null || max === null || max <= 0 ? null : got + " / " + max;
  }

  function marks() {
    var out = [h("header", null, h("h1", null, "CA marks"))].concat(status(["marks"]));
    var sheet = h("div", "sheet");
    list(data.marks).forEach(function (m) {
      var det = m.testDetails || {};
      var row = h("div", "row", h("div", "line", h("span", "name", m.courseTitle || m.courseCode), h("span", "pct", mark(det.total) || "-")), h("div", "soft", m.courseCode || ""));
      list(det.components).forEach(function (c, i) {
        row.appendChild(h("div", "pair", h("span", null, c.name || "Test " + (i + 1)), h("span", null, mark(c.marks) || "-")));
      });
      sheet.appendChild(row);
    });
    if (!sheet.children.length && !busy.marks && !errors.marks) sheet.appendChild(h("div", "row soft", "No marks entered yet."));
    out.push(sheet);
    return out;
  }

  function time() {
    var out = [h("header", null, h("h1", null, "Timetable"))].concat(status(["timetable"]));
    var tt = data.timetable;
    if (!tt || !tt.timeTable) {
      if (!busy.timetable && !errors.timetable) out.push(h("div", "sheet", h("div", "row soft", "The college has not set a timetable for your section.")));
      return out;
    }
    var days = h("div", "days");
    DAYS.forEach(function (name, i) {
      var b = button(null, name, function () { pickedDay = i; draw(); });
      b.setAttribute("aria-pressed", String(i === pickedDay));
      days.appendChild(b);
    });
    out.push(days);
    var sheet = h("div", "sheet"), timings = tt.sessionTimings || {};
    for (var n = 1; n <= (tt.noOfSessions || 7); n++) {
      var key = "session" + n;
      var hit = tt.timeTable.filter(function (e) { return e.dayKey === "day" + (pickedDay + 1) && e.sessionKey === key; })[0];
      var slot = hit && hit.slot && hit.slot[0];
      var course = (slot && slot.courseDetails) || {};
      sheet.appendChild(h("div", "row",
        h("div", "soft", timings[key] || "Hour " + n),
        slot ? h("div", "name", course.courseTitle || course.courseCode) : h("div", "soft", "Free"),
        slot ? h("div", "soft", (course.courseCode || "") + " " + list(slot.facultyDetails).map(function (f) { return f.facultyName; }).join(", ")) : null));
    }
    out.push(sheet);
    return out;
  }

  // ---------- apply for OD ----------
  function time12(t) {
    var p = String(t || "").split(":"), hr = parseInt(p[0], 10);
    return isNaN(hr) ? "" : (hr % 12 || 12) + ":" + p[1] + " " + (hr >= 12 ? "PM" : "AM");
  }
  // Local midnight of yyyy-mm-dd, sent the way the school page sends it.
  function midnight(v) { var p = v.split("-"); return new Date(p[0], p[1] - 1, p[2]).toISOString(); }

  function field(parent, text, node) {
    node.id = "f" + parent.children.length;
    var label = h("label", null, text);
    label.htmlFor = node.id;
    parent.appendChild(label);
    parent.appendChild(node);
    return node;
  }
  function option(select, value, text) { var o = h("option", null, text); o.value = value; select.appendChild(o); }
  function input(type) { var i = h("input"); i.type = type; return i; }
  function base64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(",")[1]); };
      reader.onerror = function () { reject(new Error("Could not read the PDF.")); };
      reader.readAsDataURL(file);
    });
  }

  var applying = false; // keeps a background refresh from wiping a half-filled form

  async function applyScreen() {
    applying = true;
    var mine = generation;
    var form = h("div");
    var message = h("div", "note", "Loading the form from college...");
    main.textContent = "";
    main.appendChild(h("header", null, h("h1", null, "Apply for OD"), button("link", "Cancel", closeApply)));
    main.appendChild(form);
    main.appendChild(message);
    window.scrollTo(0, 0);

    var meta;
    try { meta = await window.Api.odForm(); }
    catch (err) { message.className = "note bad"; message.textContent = "Could not load the form. " + err.message; return; }
    if (mine !== generation || !applying) return;
    if (!meta.types.length) { message.textContent = "The college lists no exemption types for you."; return; }
    message.hidden = true;

    var type = field(form, "Type", h("select"));
    option(type, "", "Choose");
    meta.types.forEach(function (t, i) { option(type, String(i), t.exemptionType); });
    var category = field(form, "Day or session", h("select"));
    var from = field(form, "From", input("date"));
    var to = field(form, "To", input("date"));
    from.max = to.max = day(new Date());
    var boxes = h("div");
    form.appendChild(boxes);
    var picks = meta.sessions.map(function (s) {
      var box = input("checkbox");
      var range = time12(s.start) + " - " + time12(s.end);
      boxes.appendChild(h("label", "check", box, s.session + ", " + range));
      return { box: box, value: { timeRange: range, session: s.session } };
    });
    var reason = field(form, "Reason", h("textarea"));
    reason.rows = 3;
    var proof = field(form, "Proof as PDF, up to 10 MB (optional)", input("file"));
    proof.accept = "application/pdf";
    var send = button("primary", "Send to college", submit);
    form.appendChild(send);

    function sync() {
      var bySession = category.value === "Session";
      to.disabled = bySession;
      if (bySession) to.value = from.value;
      boxes.hidden = !bySession;
    }
    type.addEventListener("change", function () {
      category.textContent = "";
      var chosen = meta.types[Number(type.value)];
      if (type.value !== "" && chosen) {
        ["Day", "Session"].forEach(function (c) { if (String(chosen.category || "").indexOf(c) >= 0) option(category, c, c); });
      }
      sync();
    });
    category.addEventListener("change", sync);
    from.addEventListener("change", sync);
    sync();

    var sending = false;
    function say(text) { message.hidden = false; message.className = "note bad"; message.textContent = text; }
    async function submit() {
      if (sending) return;
      var chosen = type.value === "" ? null : meta.types[Number(type.value)];
      var bySession = category.value === "Session";
      var sessions = bySession ? picks.filter(function (p) { return p.box.checked; }).map(function (p) { return p.value; }) : undefined;
      var file = proof.files && proof.files[0];
      var end = bySession ? from.value : to.value;
      var problem = !chosen ? "Choose a type." : !category.value ? "Choose day or session." :
        !from.value || !end ? "Choose the dates." : end < from.value ? "The To date is before the From date." :
        end > day(new Date()) ? "The college does not accept future dates." :
        bySession && !sessions.length ? "Tick at least one session." : !reason.value.trim() ? "Write a reason." :
        file && !/\.pdf$/i.test(file.name) ? "The proof must be a PDF." : file && file.size > 10 * 1024 * 1024 ? "The PDF is over 10 MB." : "";
      if (problem) { say(problem); return; }
      if (!window.confirm("Send to college?\n\n" + chosen.exemptionType + " (" + category.value + ")\n" + nice(from.value) + (end !== from.value ? " to " + nice(end) : "") +
        (bySession ? "\n" + sessions.map(function (s) { return s.session; }).join(", ") : "") + "\n" + reason.value.trim() + "\n" + (file ? "Proof: " + file.name : "No proof attached"))) return;
      sending = true;
      send.disabled = true;
      send.textContent = "Sending...";
      try {
        await window.Api.applyOd({
          exemption: { category: category.value, type: chosen.exemptionType, id: chosen._id },
          date: { from: midnight(from.value), to: midnight(end) },
          sessions: sessions,
          reason: reason.value.trim(),
          file: file ? { name: file.name, base64: await base64(file) } : null
        });
        window.alert("Sent. It stays Not verified until college staff check it.");
        closeApply();
        refresh();
      } catch (err) {
        say("Not sent. " + err.message);
        sending = false;
        send.disabled = false;
        send.textContent = "Send to college";
      }
    }
  }
  function closeApply() { applying = false; draw(); }

  // ---------- loading ----------
  function remember() {
    try { localStorage.setItem(CACHE, JSON.stringify({ roll: roll, at: savedAt, data: data })); } catch (e) { /* storage full: skip */ }
  }
  function recall() {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE));
      if (c && c.roll === roll) { data = c.data || {}; savedAt = c.at; return; }
    } catch (e) { /* no saved copy */ }
    data = {}; savedAt = null;
  }

  async function load(name) {
    if (busy[name]) return;
    var mine = generation;
    busy[name] = true;
    delete errors[name];
    draw();
    try {
      var value = await window.Api.load(name);
      if (mine !== generation) return;
      data[name] = value;
      if (name === "summary") savedAt = Date.now();
      remember();
    } catch (err) {
      if (mine !== generation) return;
      errors[name] = err.message;
    }
    busy[name] = false;
    draw();
  }

  // Only what the open screen needs, all at once. Each part appears as it arrives.
  function refresh() {
    banner = "";
    CORE.forEach(load);
    if (tab === "marks") load("marks");
    if (tab === "time") load("timetable");
  }

  var fresh = {};
  function openTab(name) {
    tab = name;
    applying = false;
    var extra = name === "marks" ? "marks" : name === "time" ? "timetable" : null;
    if (extra && !fresh[extra]) { fresh[extra] = true; load(extra); }
    draw();
    window.scrollTo(0, 0);
  }

  // ---------- frame ----------
  var SCREENS = { home: home, od: od, marks: marks, time: time };

  function draw() {
    if (!roll || applying) return;
    nav.hidden = false;
    var y = window.scrollY;
    var typing = document.activeElement && document.activeElement.id === "extra" ? document.activeElement.value : null;
    main.textContent = "";
    SCREENS[tab]().forEach(function (n) { main.appendChild(n); });
    if (tab === "home") main.appendChild(button("link", "Log out", logout));
    if (typing !== null) {
      var box = document.getElementById("extra");
      if (box) { box.value = typing; box.dispatchEvent(new Event("input")); box.focus(); }
    }
    window.scrollTo(0, y);
    TABS.forEach(function (t, i) {
      if (t[0] === tab) nav.children[i].setAttribute("aria-current", "page");
      else nav.children[i].removeAttribute("aria-current");
    });
  }

  function reset() {
    generation++;
    roll = null; data = {}; errors = {}; busy = {}; fresh = {}; savedAt = null; banner = ""; openSubject = {};
    tab = "home"; applying = false;
  }

  async function logout() {
    if (!window.confirm("Log out and remove your saved login from this phone?")) return;
    reset();
    localStorage.removeItem(CACHE);
    await window.Api.logout();
    loginScreen("");
  }

  function loginScreen(problem) {
    reset();
    nav.hidden = true;
    main.textContent = "";
    var form = h("form", "login", h("h1", null, "Attendance"), h("div", "soft", "Your college SIS login. It is saved only on this phone."));
    var user = field(form, "Roll number", input("text"));
    user.autocomplete = "username"; user.autocapitalize = "characters";
    var pass = field(form, "Password", input("password"));
    pass.autocomplete = "current-password";
    var go = h("button", "primary", "Log in");
    var message = h("div", "note bad", problem);
    message.hidden = !problem;
    form.appendChild(go);
    form.appendChild(h("label", null, ""));
    form.appendChild(message);
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var id = user.value.trim();
      function say(text) { message.hidden = false; message.textContent = text; }
      if (!/^[A-Za-z0-9]{4,}$/.test(id) || !pass.value) { say("Enter your roll number and password."); return; }
      go.disabled = true; go.textContent = "Logging in..."; message.hidden = true;
      try {
        await window.Api.login(id, pass.value);
        roll = id;
        recall();
        draw();
        refresh();
      } catch (err) {
        say(err.message === "INVALID_CREDENTIALS" ? "Wrong roll number or password." : "Could not reach the college. Check your internet and try again.");
        go.disabled = false; go.textContent = "Log in";
      }
    });
    main.appendChild(form);
  }

  async function start() {
    TABS.forEach(function (t) { nav.appendChild(button(null, t[1], function () { openTab(t[0]); })); });
    var saved = await window.Api.saved();
    if (!saved) { loginScreen(""); return; }
    // Show the last copy at once, then fetch fresh numbers behind it.
    roll = saved;
    recall();
    banner = "";
    var mine = generation;
    CORE.forEach(function (n) { busy[n] = true; });
    draw();
    try {
      await window.Api.resume();
      if (mine !== generation) return;
      busy = {};
      refresh();
    } catch (err) {
      if (mine !== generation) return;
      busy = {};
      if (err.message === "INVALID_CREDENTIALS" || /no longer works|log in again/i.test(err.message)) { loginScreen(err.message); return; }
      banner = "Could not reach the college. Showing the last saved numbers.";
      draw();
    }
  }

  start();
})();

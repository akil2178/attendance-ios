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
  var demo = false, keep = true; // sample data; "Stay logged in"
  var PRIVACY = [
    ["What the app uses", "Your roll number and password, and what the college sends back: attendance, OD applications, marks, timetable and your profile."],
    ["Where it goes", "Only to the college's own servers, accounts.psgitech.ac.in and laudea.psgitech.ac.in, over an encrypted connection. The developer runs no server and receives nothing. No ads, no analytics, no tracking."],
    ["What stays on this phone", "If Stay logged in is on, your login is kept in the phone's secure key store, and the last numbers are kept so the app opens at once. Your last OD reasons are kept to save typing."],
    ["How to delete it", "Log out. That removes the saved login and the saved numbers, and ends the session at the college. Log out before you delete the app. Records held by the college stay with the college."],
    ["Who made this", "A student. It is not an official college app. Questions: github.com/akil2178/attendance-ios/issues"]
  ];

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

  function hourKey(d, s, i) { return d + "|" + i + "|" + (s.courseCode || "") + "|" + (s.startTime || ""); }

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
            var key = hourKey(d, s, i);
            if (used[key]) return;
            used[key] = true;
            hours.push(s.courseCode || s.courseTitle || "?");
          });
        });
        return { raw: x, from: from, to: to, hours: hours, dead: dead, used: used };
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
      return (a.without === null ? 101 : a.without) - (b.without === null ? 101 : b.without);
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
    var el = h("div", "bar " + tone(without));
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
    if (demo) out.push(h("div", "note", "Sample data. Nothing here is real, and nothing is sent to the college."));
    if (banner) out.push(h("div", "note bad", banner));
    var failed = names.filter(function (n) { return errors[n]; });
    if (failed.length) out.push(h("div", "note bad", "Could not load " + failed.join(", ") + ". " + errors[failed[0]]));
    return out;
  }
  function loading(names) { return names.some(function (n) { return busy[n]; }); }

  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  // Line icons, drawn on a 24 x 24 grid.
  var ICONS = {
    home: "M5 20V10M12 20V4M19 20v-7",
    od: "M7 3h7l4 4v14H7zM14 3v4h4M10 14l2 2 4-4",
    marks: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6-4.5-4.1 6-.7z",
    time: "M4 6h16v15H4zM4 10h16M8 3v5M16 3v5",
    refresh: "M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"
  };
  function icon(name) {
    var s = svg("svg", { viewBox: "0 0 24 24", width: "22", height: "22", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
    s.appendChild(svg("path", { d: ICONS[name] }));
    return s;
  }

  function ring(without, withOd) {
    var box = h("div", "ring " + tone(without));
    var s = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" });
    function arc(cls, length, start) {
      s.appendChild(svg("circle", { class: cls, cx: 60, cy: 60, r: 50, pathLength: 100, "stroke-dasharray": length + " " + (100 - length), "stroke-dashoffset": -(start || 0) }));
    }
    arc("track", 100);
    var base = Math.min(without || 0, 100), top = Math.min(withOd || 0, 100);
    if (top > base) arc("od", top, 0);
    arc("base", base);
    arc("goal", 0.7, 74.65);
    box.appendChild(s);
    box.appendChild(h("div", "mid", h("div", "pct", show(without)), h("div", "soft", "without OD")));
    return box;
  }

  function masthead(title, sub) {
    var crest = h("img");
    crest.src = "crest.png";
    crest.alt = "PSG iTech crest";
    var again = button("icon" + (loading(CORE) ? " spin" : ""), null, refresh);
    again.setAttribute("aria-label", "Refresh");
    again.appendChild(icon("refresh"));
    return h("div", "mast", h("div", "who", crest, h("div", "grow", h("h1", null, title), h("div", "sub", sub)), again));
  }

  function updated() {
    if (loading(CORE)) return "Updating from college...";
    if (demo) return "Sample data";
    return savedAt ? "Updated " + new Date(savedAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : roll;
  }

  // ---------- screens ----------
  var openSubject = {}, introDone = false;

  function home() {
    var t = totals(), s = data.student || {};
    var name = s.name || [s.firstName, s.lastName].filter(Boolean).join(" ") || roll;
    var out = [masthead(name, roll + (s.department ? ", " + s.department : "") + (s.currentSem ? ", semester " + s.currentSem : ""))];

    var top = h("div", "lift");
    if (data.summary) {
      var main_ = t.without === null ? t.withOd : t.without;
      var card = h("div", "sheet hero" + (introDone ? "" : " intro"),
        ring(main_, t.withOd),
        h("div", "facts",
          h("div", "big", advice(t.present === null ? t.withHours : t.present, t.entered)),
          h("div", "soft", show(t.withOd) + " with OD"),
          t.entered ? h("div", "soft", (t.present === null ? t.withHours : t.present) + " of " + t.entered + " hours present") : null,
          t.pending && t.entered ? h("div", "soft", show(pct(Math.min(t.entered, t.withHours + t.pending), t.entered)) + " if pending OD is approved") : null));
      introDone = true;
      top.appendChild(card);
    } else {
      top.appendChild(h("div", "sheet", h("div", "row soft", loading(CORE) ? "Loading your attendance..." : "No attendance figures yet.")));
    }
    out.push(top);
    out.push(h("div", "soft quiet", updated()));
    out = out.concat(status(CORE));

    var rows = subjectRows();
    if (rows.length) {
      var below = rows.filter(function (r) { return r.without !== null && r.without < 75; }).length;
      out.push(h("h2", null, below ? below + (below === 1 ? " subject" : " subjects") + " below 75%" : "All subjects are above 75%"));
      var sheet = h("div", "sheet");
      rows.forEach(function (r) {
        var d = h("details", "row",
          h("summary", null,
            h("div", "line", h("span", "name", r.title), h("span", "pct " + tone(r.without), show(r.without))),
            bar(r.without, r.withOd),
            h("div", "line soft", h("span", null, advice(r.present, r.total)), h("span", null, show(r.withOd) + " with OD"))),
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
    out.push(h("div", "quiet links", button("link", "Privacy", privacyScreen), button("link", demo ? "Leave sample data" : "Log out", logout)));
    return out;
  }

  // Days with absent hours that no waiting or verified application covers. Newest first.
  function claimDays() {
    var rows = exemptionRows();
    var used = rows.length ? rows[0].used : {};
    var days = {};
    list(data.absent).forEach(function (rec) {
      var d = day(rec && rec.date);
      if (!d) return;
      (rec.sessions || []).forEach(function (s, i) {
        if (used[hourKey(d, s, i)]) return;
        days[d] = days[d] || { date: d, codes: [], names: [], applied: rows.some(function (r) { return !r.dead && d >= r.from && d <= r.to; }) };
        days[d].codes.push(s.courseCode || s.courseTitle || "?");
        days[d].names.push(sessionName(s));
      });
    });
    return Object.keys(days).sort().reverse().map(function (k) { return days[k]; });
  }

  var filter = "all", allDays = false;
  var FILTERS = [["all", "All"], ["wait", "Waiting"], ["V", "Verified"], ["R", "Rejected"]];

  function od() {
    var t = totals(), s = data.summary || {};
    var out = [masthead("OD and exemption", updated())];

    var counted = num(s.presentWithExemptionCountTillDate) !== null && t.present !== null ? Math.max(0, t.withHours - t.present) : null;
    function stat(value, text, cls) { return h("div", null, h("div", "pct " + (cls || ""), value), h("div", "soft", text)); }
    out.push(h("div", "lift", h("div", "sheet stats",
      stat(counted === null ? "-" : counted + " h", "counted"),
      stat(data.exemptions ? t.pending + " h" : "-", "waiting"),
      stat(data.summary && t.entered ? show(pct(Math.min(t.entered, t.withHours + t.pending), t.entered)) : "-", "if approved"))));
    out = out.concat(status(["summary", "absent", "exemptions"]));
    out.push(button("secondary", "Apply for any date", function () { applyScreen(null); }));

    var days = claimDays();
    out.push(h("h2", null, "Missed hours you can claim"));
    var claims = h("div", "sheet");
    days.slice(0, allDays ? days.length : 6).forEach(function (d) {
      var when = new Date(d.date + "T00:00:00");
      var gain = t.entered ? pct(Math.min(t.entered, t.withHours + t.pending + d.codes.length), t.entered) : null;
      claims.appendChild(h("div", "row claim",
        h("div", "date", h("strong", null, when.getDate()), h("span", null, when.toLocaleString([], { month: "short" }))),
        h("div", "grow",
          h("div", "name", d.codes.length + " h" + (gain === null ? " missed" : ", claim for " + show(gain))),
          h("div", "soft", d.codes.join(", ")),
          d.applied ? h("div", "soft short", "You already applied for part of this day") : null),
        button("pill", "Claim", function () { applyScreen(d); })));
    });
    if (!days.length) claims.appendChild(h("div", "row soft", data.absent ? "No unclaimed absent hours." : loading(["absent"]) ? "Loading..." : "Nothing loaded yet."));
    out.push(claims);
    if (days.length > 6) out.push(h("div", "quiet", button("link", allDays ? "Show fewer" : "Show all " + days.length + " days", function () { allDays = !allDays; draw(); })));

    out.push(h("h2", null, "Your applications"));
    var chips = h("div", "chips");
    FILTERS.forEach(function (f) {
      var b = button("chip", f[1], function () { filter = f[0]; draw(); });
      b.setAttribute("aria-pressed", String(filter === f[0]));
      chips.appendChild(b);
    });
    out.push(chips);
    var sheet = h("div", "sheet");
    exemptionRows()
      .filter(function (r) { return filter === "all" || (filter === "wait" ? waiting(r.raw.status) : r.raw.status === filter); })
      .sort(function (a, b) { return b.from.localeCompare(a.from); })
      .forEach(function (r) {
        var x = r.raw;
        sheet.appendChild(h("div", "row",
          h("div", "line", h("span", "name", x.exemptionType || "Exemption"), h("span", "tag " + (x.status === "V" ? "safe" : x.status === "R" ? "short" : "soft"), STATUS[x.status] || x.status || "")),
          h("div", "soft", nice(r.from) + (r.to !== r.from ? " to " + nice(r.to) : "")),
          x.reason ? h("div", null, x.reason) : null,
          h("div", "soft", r.hours.length ? r.hours.length + " absent h covered: " + r.hours.join(", ") : "No absent hours covered")));
      });
    if (!sheet.children.length) sheet.appendChild(h("div", "row soft", data.exemptions ? "Nothing here." : "Nothing loaded yet."));
    out.push(sheet);
    return out;
  }
  // One score as the college sends it. Marks can be numbers or codes (A, M, NE).
  function score(v) {
    if (!v || v.max === undefined || v.max === null) return "-";
    var got = v.secured;
    if (got === null || got === undefined || got === "") got = "-";
    else if (num(got) !== null) got = Math.round(num(got) * 100) / 100;
    return got + " / " + v.max;
  }

  var openMarks = {}; // which subjects are dropped down

  function marks() {
    var out = [masthead("Assessment marks", loading(["marks"]) ? "Updating from college..." : "Continuous assessment")].concat(status(["marks"]));
    var wrap = h("div", out.length === 1 ? "lift" : "");
    var coded = false;
    function code(v) {
      if (v && /^(A|M|NE)$/.test(String(v.secured))) coded = true;
      return score(v);
    }
    list(data.marks).forEach(function (m, index) {
      var det = m.testDetails || {}, total = det.total || {};
      var key = m.courseCode || m.courseTitle;
      var card = h("details", "sheet subject",
        h("summary", "row line",
          h("div", "grow", h("div", "name", m.courseTitle || m.courseCode), h("div", "soft", m.courseCode || "")),
          h("div", "final", h("div", "pct", score(total.scaled || total.actual || total)), h("div", "soft", "Summary")),
          h("span", "chevron")));

      // Same order as the college page: each assessment, its tests, then its total and final score.
      var parts = list(det.components);
      parts.forEach(function (c, i) {
        var table = h("table");
        table.appendChild(h("thead", null, h("tr", null, h("th", null, c.name || "Assessment " + (i + 1)), h("th", null, "Obtained"), h("th", null, "Scaled"))));
        var body = h("tbody");
        list(c.sub || c.subComponents).forEach(function (s, k) {
          var v = s.marks || {};
          body.appendChild(h("tr", null, h("td", null, s.name || "Test " + (k + 1)), h("td", null, code(v.actual || v)), h("td", null, code(v.scaled))));
        });
        table.appendChild(body);
        var own = c.marks || {};
        card.appendChild(table);
        card.appendChild(h("div", "scores",
          h("span", null, "Total score ", h("strong", null, code(own.actual || own))),
          h("span", null, "Final score ", h("strong", null, code(own.scaled)))));
      });
      if (!parts.length) card.appendChild(h("div", "row soft", "No tests entered yet."));

      card.open = openMarks[key] === undefined ? index === 0 : openMarks[key];
      card.addEventListener("toggle", function () { openMarks[key] = card.open; });
      wrap.appendChild(card);
    });
    if (!wrap.children.length && !busy.marks && !errors.marks) wrap.appendChild(h("div", "sheet", h("div", "row soft", "No tests registered yet.")));
    out.push(wrap);
    if (coded) out.push(h("div", "soft quiet", "A: absent. M: malpractice. NE: not entered."));
    return out;
  }
  function time() {
    var out = [masthead("Timetable", loading(["timetable"]) ? "Updating from college..." : "Your class week")].concat(status(["timetable"]));
    var tt = data.timetable;
    if (!tt || !tt.timeTable) {
      if (!busy.timetable && !errors.timetable) out.push(h("div", "sheet", h("div", "row soft", "The college has not set a timetable for your section.")));
      return out;
    }
    var days = h("div", "days" + (out.length === 1 ? " lift" : ""));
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
  var formMeta = null, formRequest = null; // types and sessions, fetched ahead so the form opens at once
  var MEMORY = "att_apply"; // last type and recent reasons, on this phone only

  function memory() {
    try { return JSON.parse(localStorage.getItem(MEMORY)) || {}; } catch (e) { return {}; }
  }
  function loadForm() {
    if (!formRequest) {
      var mine = generation;
      formRequest = window.Api.odForm().then(function (m) {
        if (mine === generation) { formMeta = m; formRequest = null; }
        return m;
      }, function (err) {
        if (mine === generation) formRequest = null;
        throw err;
      });
    }
    return formRequest;
  }

  // claim: a day from the "Missed hours" list, or null for a blank form.
  async function applyScreen(claim) {
    applying = true;
    var mine = generation;
    var form = h("div", "sheet row lift");
    var message = h("div", "note", "Loading the form from college...");
    var cancel = button("icon", "\u2715", closeApply);
    cancel.setAttribute("aria-label", "Cancel");
    main.textContent = "";
    main.appendChild(h("div", "mast", h("div", "who", h("div", "grow", h("h1", null, "Apply for OD"), h("div", "sub", "Nothing is sent until you confirm")), cancel)));
    main.appendChild(form);
    main.appendChild(message);
    window.scrollTo(0, 0);

    var meta = formMeta;
    if (!meta || !meta.types.length) {
      form.hidden = true;
      try { meta = await loadForm(); }
      catch (err) { message.className = "note bad"; message.textContent = "Could not load the form. " + err.message; return; }
      form.hidden = false;
    }
    if (mine !== generation || !applying || !form.isConnected) return;
    if (!meta.types.length) { form.hidden = true; message.textContent = "The college lists no exemption types for you."; return; }
    message.hidden = true;
    var type = field(form, "Type", h("select"));
    option(type, "", "Choose");
    meta.types.forEach(function (t, i) { option(type, String(i), t.exemptionType); });
    var category = field(form, "Day or session", h("select"));
    var dates = h("div", "pair-fields"), left = h("div"), right = h("div");
    dates.appendChild(left);
    dates.appendChild(right);
    form.appendChild(dates);
    var from = input("date"), to = input("date");
    function dated(parent, id, text, node) {
      node.id = id;
      var label = h("label", null, text);
      label.htmlFor = id;
      parent.appendChild(label);
      parent.appendChild(node);
    }
    dated(left, "from", "From", from);
    dated(right, "to", "To", to);
    from.max = to.max = day(new Date());
    var boxes = h("div");
    form.appendChild(boxes);
    var picks = meta.sessions.map(function (s) {
      var box = input("checkbox");
      var range = time12(s.start) + " - " + time12(s.end);
      boxes.appendChild(h("label", "check", box, s.session + ", " + range));
      return { box: box, value: { timeRange: range, session: s.session } };
    });
    var saved = memory();
    var reason = field(form, "Reason", h("textarea"));
    reason.rows = 3;
    if (saved.reasons && saved.reasons.length) {
      var chips = h("div", "chips");
      saved.reasons.forEach(function (text) {
        chips.appendChild(button("chip", text.length > 40 ? text.slice(0, 38) + "..." : text, function () { reason.value = text; }));
      });
      var gap = h("div", "more");
      gap.appendChild(chips);
      form.appendChild(gap);
    }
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
    function fillCategories() {
      category.textContent = "";
      var chosen = meta.types[Number(type.value)];
      if (type.value !== "" && chosen) {
        ["Day", "Session"].forEach(function (c) { if (String(chosen.category || "").indexOf(c) >= 0) option(category, c, c); });
      }
      sync();
    }
    type.addEventListener("change", fillCategories);
    category.addEventListener("change", sync);
    from.addEventListener("change", sync);

    // Fill in what is already known.
    var usual = meta.types.length === 1 ? 0 : meta.types.map(function (t) { return t._id; }).indexOf(saved.type);
    if (usual >= 0) type.value = String(usual);
    fillCategories();
    if (claim) {
      from.value = to.value = claim.date;
      picks.forEach(function (p) { p.box.checked = claim.names.indexOf(sessionName(p.value)) >= 0; });
    }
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
      var overlap = exemptionRows().some(function (r) { return !r.dead && from.value <= r.to && end >= r.from; });
      if (!window.confirm("Send to college?\n\n" + (overlap ? "You already have an application covering these dates.\n\n" : "") + chosen.exemptionType + " (" + category.value + ")\n" + nice(from.value) + (end !== from.value ? " to " + nice(end) : "") +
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
        var text = reason.value.trim();
        if (!demo && keep) localStorage.setItem(MEMORY, JSON.stringify({ type: chosen._id, reasons: [text].concat((saved.reasons || []).filter(function (x) { return x !== text; })).slice(0, 3) }));
        window.alert(demo ? "Sample data: nothing was sent to the college." : "Sent. It stays Not verified until college staff check it.");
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
    if (demo || !keep) return;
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
    var mine = generation;
    Promise.all(CORE.map(load)).then(function () {
      if (mine !== generation) return;
      // Marks, timetable and the OD form load quietly, so their screens open with no wait.
      load("marks");
      load("timetable");
      formMeta = null;
      loadForm().catch(function () { /* the form screen retries and reports it */ });
    });
  }
  function openTab(name) {
    tab = name;
    applying = false;
    render();
    window.scrollTo(0, 0);
  }

  // ---------- frame ----------
  var SCREENS = { home: home, od: od, marks: marks, time: time };

  var pending = null;
  function draw() {
    if (pending === null) pending = setTimeout(render, 16);
  }
  function render() {
    clearTimeout(pending);
    pending = null;
    if (!roll || applying) return;
    nav.hidden = false;
    var y = window.scrollY;
    main.textContent = "";
    SCREENS[tab]().forEach(function (n) { main.appendChild(n); });
    window.scrollTo(0, y);
    TABS.forEach(function (t, i) {
      if (t[0] === tab) nav.children[i].setAttribute("aria-current", "page");
      else nav.children[i].removeAttribute("aria-current");
    });
  }

  function reset() {
    generation++;
    roll = null; data = {}; errors = {}; busy = {}; savedAt = null; banner = ""; openSubject = {}; openMarks = {}; introDone = false;
    formMeta = null; formRequest = null; filter = "all"; allDays = false;
    tab = "home"; applying = false; demo = false; keep = true;
  }

  // ---------- privacy ----------
  function privacyScreen() {
    applying = true; // stops a background refresh from replacing this page
    var back = button("icon", "✕", function () { if (roll) closeApply(); else loginScreen(""); });
    back.setAttribute("aria-label", "Close");
    main.textContent = "";
    main.appendChild(h("div", "mast", h("div", "who", h("div", "grow", h("h1", null, "Privacy"), h("div", "sub", "What happens to your data")), back)));
    var sheet = h("div", "sheet lift");
    PRIVACY.forEach(function (p) { sheet.appendChild(h("div", "row", h("div", "name", p[0]), h("div", null, p[1]))); });
    main.appendChild(sheet);
    window.scrollTo(0, 0);
  }

  async function logout() {
    var sample = demo;
    if (!sample && !window.confirm("Log out and remove your saved login from this phone?")) return;
    reset();
    if (!sample) { localStorage.removeItem(CACHE); localStorage.removeItem(MEMORY); }
    await window.Api.logout();
    loginScreen("");
  }

  function loginScreen(problem) {
    reset();
    nav.hidden = true;
    main.textContent = "";
    var crest = h("img");
    crest.src = "crest.png";
    crest.alt = "PSG iTech crest";
    var form = h("form", "login", crest, h("h1", null, "Attendance"), h("div", "soft", "Unofficial student app. Your login goes only to the college."));
    var user = field(form, "Roll number", input("text"));
    user.autocomplete = "username"; user.autocapitalize = "characters";
    var pass = field(form, "Password", input("password"));
    pass.autocomplete = "current-password";
    var stay = input("checkbox");
    stay.checked = true;
    form.appendChild(h("label", "check", stay, "Stay logged in on this phone"));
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
        await window.Api.login(id, pass.value, stay.checked);
        roll = id;
        keep = stay.checked;
        if (keep) recall(); else { localStorage.removeItem(CACHE); localStorage.removeItem(MEMORY); }
        draw();
        refresh();
      } catch (err) {
        say(err.message === "INVALID_CREDENTIALS" ? "Wrong roll number or password." : "Could not reach the college. Check your internet and try again.");
        go.disabled = false; go.textContent = "Log in";
      }
    });
    main.appendChild(form);
    main.appendChild(button("secondary", "Try with sample data", function () {
      demo = true;
      roll = window.Api.demo();
      draw();
      refresh();
    }));
    main.appendChild(h("div", "quiet", button("link", "Privacy", privacyScreen)));
  }

  // Android back button: close the open form, then go to Attendance, then leave.
  function backButton() {
    var app = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!app || !app.addListener) return;
    app.addListener("backButton", function () {
      if (applying && !roll) loginScreen("");
      else if (applying) closeApply();
      else if (roll && tab !== "home") openTab("home");
      else app.exitApp();
    });
  }

  async function start() {
    backButton();
    TABS.forEach(function (t) {
      var b = button(null, null, function () { openTab(t[0]); });
      b.appendChild(icon(t[0]));
      b.appendChild(document.createTextNode(t[1]));
      nav.appendChild(b);
    });
    var saved = await window.Api.saved();
    if (!saved) { localStorage.removeItem(CACHE); localStorage.removeItem(MEMORY); loginScreen(""); return; }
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

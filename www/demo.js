// Sample data for "Try with sample data": no login and no network.
// App store reviewers use this because they have no college account.
(function () {
  "use strict";

  function ago(days) {
    var d = new Date();
    d.setDate(d.getDate() - days);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  var COURSES = [
    { code: "SAMPLE101", title: "Engineering Mathematics", present: 34, od: 2, total: 48, staff: "Sample Staff A" },
    { code: "SAMPLE102", title: "Programming in C", present: 41, od: 1, total: 46, staff: "Sample Staff B" },
    { code: "SAMPLE103", title: "Engineering Physics", present: 29, od: 3, total: 40, staff: "Sample Staff C" },
    { code: "SAMPLE104", title: "Communicative English", present: 22, od: 0, total: 24, staff: "Sample Staff D" }
  ];

  function percent(a, b) { return Math.round((a / b) * 10000) / 100; }
  function sum(key) { return COURSES.reduce(function (n, c) { return n + c[key]; }, 0); }
  function hour(i, n) { return { courseCode: COURSES[i].code, courseTitle: COURSES[i].title, session: "Hour " + n, startTime: "0" + (8 + n) + ":00" }; }

  function score(secured, max) { return { secured: secured, max: max }; }
  function test(name, got, max, scaledMax) {
    return { name: name, marks: { actual: score(got, max), scaled: score(Math.round((got / max) * scaledMax * 100) / 100, scaledMax) } };
  }
  function assessment(name, a, b) {
    var got = a + b;
    return {
      name: name,
      sub: [test("CAT", a, 50, 12), test("Assignment", b, 10, 8)],
      marks: { actual: score(got, 60), scaled: score(Math.round((got / 60) * 200) / 10, 20) }
    };
  }

  function make() {
    var entered = sum("total"), present = sum("present"), od = sum("od");
    var timetable = [];
    for (var d = 1; d <= 5; d++) {
      for (var s = 1; s <= 4; s++) {
        var c = COURSES[(d + s) % COURSES.length];
        timetable.push({ dayKey: "day" + d, sessionKey: "session" + s, slot: [{ courseDetails: { courseCode: c.code, courseTitle: c.title }, facultyDetails: [{ facultyName: c.staff }] }] });
      }
    }
    return {
      summary: {
        enteredTillDate: entered, presentCountTillDate: present, presentWithExemptionCountTillDate: present + od,
        netPresentPercentageTillDate: percent(present, entered), netPresentExcemptionPercentage: percent(present + od, entered)
      },
      student: { name: "Sample Student", department: "Sample Department", currentSem: 1 },
      subjects: {
        attendanceDetails: COURSES.map(function (c) {
          return {
            course: { code: c.code, title: c.title },
            hours: { present: c.present, exemption: c.od, total: c.total },
            percentage: { present: percent(c.present, c.total), exemption: percent(c.present + c.od, c.total) }
          };
        })
      },
      present: [{ date: ago(1), sessions: [hour(1, 1), hour(3, 2)] }],
      absent: [
        { date: ago(3), sessions: [hour(0, 1), hour(2, 2)] },
        { date: ago(9), sessions: [hour(0, 3)] },
        { date: ago(16), sessions: [hour(2, 1), hour(1, 4)] }
      ],
      exemptions: [
        { exemptionType: "On Duty", status: "NV", fromDate: ago(9), toDate: ago(9), reason: "Sample: department symposium", sessions: [] },
        { exemptionType: "On Duty", status: "V", fromDate: ago(30), toDate: ago(29), reason: "Sample: inter-college event", sessions: [] }
      ],
      marks: COURSES.map(function (c, i) {
        return {
          courseCode: c.code, courseTitle: c.title,
          testDetails: {
            components: [assessment("Continuous Assessment 1", 38 + i * 3, 8), assessment("Continuous Assessment 2", 41 + i * 2, 9)],
            total: { scaled: score(30 + i * 2, 40) }
          }
        };
      }),
      timetable: {
        timeTable: timetable, noOfSessions: 4,
        sessionTimings: { session1: "9:00 - 9:50", session2: "9:50 - 10:40", session3: "11:00 - 11:50", session4: "11:50 - 12:40" }
      }
    };
  }

  var data = null;
  window.Demo = {
    roll: "SAMPLE",
    reset: function () { data = make(); },
    load: function (name) { return Promise.resolve(JSON.parse(JSON.stringify(data[name]))); },
    form: function () {
      return Promise.resolve({
        types: [{ _id: "od", exemptionType: "On Duty", category: "Day,Session" }, { _id: "medical", exemptionType: "Medical", category: "Day" }],
        sessions: [{ session: "Hour 1", start: "09:00", end: "09:50" }, { session: "Hour 2", start: "09:50", end: "10:40" }, { session: "Hour 3", start: "11:00", end: "11:50" }, { session: "Hour 4", start: "11:50", end: "12:40" }]
      });
    },
    // Kept in memory only; gone when the app closes.
    apply: function (a) {
      data.exemptions.push({ exemptionType: a.exemption.type, status: "NV", fromDate: a.date.from, toDate: a.date.to, reason: a.reason, sessions: a.sessions || [] });
      return Promise.resolve();
    }
  };
})();

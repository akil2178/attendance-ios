// In-app replacement for server/server.cjs (local-only mode).
// The web UI calls http://127.0.0.1:5000/api on a phone; those calls are answered here,
// and the college SIS is reached with Capacitor's native HTTP (no CORS, no Render).
(function () {
  "use strict";

  var API = "http://127.0.0.1:5000/api";
  var SIS_BASE = "https://laudea.psgitech.ac.in";
  var CLIENT_ID = "student";
  var REDIRECT_URI = SIS_BASE + "/sis/";
  var KEYCLOAK = { authUrl: "https://accounts.psgitech.ac.in", realm: "psgitech", clientId: "laudea" };
  var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  var SIS_HEADERS = { "User-Agent": UA, Accept: "application/json, text/plain, */*", Origin: SIS_BASE, Referer: SIS_BASE + "/sis/" };
  var CRED_KEY = "laudea_login";

  var SETTINGS = {
    maintenanceMode: false,
    maintenanceMessage: "",
    visibleFields: {
      netPresentExcemptionPercentage: true, totalworkingTillDate: true, presentCountTillDate: true,
      presentWithExemptionCountTillDate: true, absentCountTillDate: true, exemptionCountTillDate: true,
      enteredTillDate: true, notEnteredTillDate: true, purePercentage: true, timetable: true,
      calculator: true, marks: true
    }
  };

  var session = null; // { rollNumber, localToken, accessToken, refreshToken, expiresAt, clientId, nodeId }

  function plugin(name) {
    var p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name];
    if (!p) throw new Error(name + " is not available");
    return p;
  }

  // ---------- native HTTP ----------
  async function http(method, url, opts) {
    opts = opts || {};
    var res = await plugin("CapacitorHttp").request({
      method: method,
      url: url,
      headers: opts.headers || {},
      data: opts.body,
      responseType: "text",
      disableRedirects: !!opts.manualRedirect,
      connectTimeout: 20000,
      readTimeout: 20000
    });
    var headers = {};
    Object.keys(res.headers || {}).forEach(function (k) { headers[k.toLowerCase()] = res.headers[k]; });
    var data = res.data;
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      headers: headers,
      text: typeof data === "string" ? data : JSON.stringify(data),
      json: function () { return typeof data === "string" ? JSON.parse(data) : data; }
    };
  }

  function form(params) { return new URLSearchParams(params).toString(); }

  // ---------- Keycloak ----------
  function decodeHtml(v) {
    return String(v).replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); });
  }

  function htmlAttr(tag, name) {
    var m = String(tag).match(new RegExp("\\b" + name + "\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)", "i"));
    return m ? decodeHtml(m[1].replace(/^["']|["']$/g, "")) : "";
  }

  function parseLoginForm(html) {
    var f = String(html).match(/<form\b[^>]*id\s*=\s*["']kc-form-login["'][^>]*>/i);
    if (!f) return null;
    var inputs = (String(html).match(/<input\b[^>]*>/gi) || [])
      .map(function (t) { return { name: htmlAttr(t, "name"), value: htmlAttr(t, "value") }; })
      .filter(function (i) { return i.name; });
    return { action: htmlAttr(f[0], "action"), inputs: inputs };
  }

  function loginPageError(html) {
    var m = String(html).match(/<(?:span|div)\b[^>]*(?:id\s*=\s*["']input-error["']|class\s*=\s*["'][^"']*kc-feedback-text[^"']*["'])[^>]*>([\s\S]*?)<\/(?:span|div)>/i);
    var text = (m ? m[1] : String(html)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (/invalid username or password|invalid credentials/i.test(text)) return "INVALID_CREDENTIALS";
    return null;
  }

  function tokenUrl() { return KEYCLOAK.authUrl + "/realms/" + KEYCLOAK.realm + "/protocol/openid-connect/token"; }

  function postToken(params) {
    return http("POST", tokenUrl(), {
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, Accept: "application/json" },
      body: form(params)
    });
  }

  function asTokens(data, clientId) {
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + Math.max((data.expires_in || 300) - 30, 30) * 1000,
      clientId: clientId
    };
  }

  // Same flow as the SIS web app: login form, redirect with a code, code for token.
  async function browserLogin(rollNumber, password) {
    try { await plugin("CapacitorCookies").clearAllCookies(); } catch (e) { /* fresh jar if possible */ }
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    var state = Array.from(bytes, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    var authEndpoint = KEYCLOAK.authUrl + "/realms/" + KEYCLOAK.realm + "/protocol/openid-connect/auth?" +
      form({ client_id: CLIENT_ID, response_type: "code", scope: "openid", redirect_uri: REDIRECT_URI, state: state });
    var page = await http("GET", authEndpoint, {
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": UA }, manualRedirect: true
    });
    var loginForm = parseLoginForm(page.text);
    if (!loginForm) return null;

    var fields = new URLSearchParams();
    loginForm.inputs.forEach(function (i) { fields.set(i.name, i.value); });
    fields.set("username", rollNumber);
    fields.set("password", password);
    fields.set("login", "Log in");

    var url = loginForm.action, method = "POST", code = null;
    for (var step = 0; step < 6 && !code; step++) {
      var res = await http(method, url, {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: KEYCLOAK.authUrl, Referer: authEndpoint, "User-Agent": UA
        },
        body: method === "POST" ? fields.toString() : undefined,
        manualRedirect: true
      });
      if (res.status >= 300 && res.status < 400) {
        if (!res.headers.location) return null;
        var next = new URL(res.headers.location, url);
        var frag = new URLSearchParams(next.hash.replace(/^#/, ""));
        var got = next.searchParams.get("code") || frag.get("code");
        if (got) {
          var back = next.searchParams.get("state") || frag.get("state");
          if (back && back !== state) return null;
          code = got;
          break;
        }
        if (next.origin !== new URL(KEYCLOAK.authUrl).origin) return null;
        url = next.toString();
        method = "GET";
        continue;
      }
      if (loginPageError(res.text) === "INVALID_CREDENTIALS") throw new Error("INVALID_CREDENTIALS");
      return null;
    }
    if (!code) return null;
    var tr = await postToken({ grant_type: "authorization_code", client_id: CLIENT_ID, code: code, redirect_uri: REDIRECT_URI });
    if (!tr.ok) return null;
    var data = tr.json();
    return data.access_token ? asTokens(data, CLIENT_ID) : null;
  }

  async function passwordLogin(rollNumber, password) {
    var base = { grant_type: "password", client_id: KEYCLOAK.clientId, username: rollNumber, password: password };
    var res = await postToken(Object.assign({ scope: "openid offline_access" }, base));
    if (!res.ok && (res.status === 500 || /invalid_scope|offline_access/i.test(res.text))) res = await postToken(base);
    if (!res.ok) {
      if (/"invalid_grant"/.test(res.text)) throw new Error("INVALID_CREDENTIALS");
      return null;
    }
    return asTokens(res.json(), KEYCLOAK.clientId);
  }

  // ---------- SIS ----------
  async function sisGet(path, token) {
    var res = await http("GET", SIS_BASE + "/" + path, {
      headers: Object.assign({ Authorization: "Bearer " + token }, SIS_HEADERS)
    });
    if (!res.ok) {
      var err = new Error("SIS returned " + res.status);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async function sisGetPreferred(paths, token) {
    var last;
    for (var i = 0; i < paths.length; i++) {
      try { return await sisGet(paths[i], token); }
      catch (err) {
        last = err;
        if (err.status !== 403 && err.status !== 404) throw err;
      }
    }
    throw last;
  }

  async function refresh() {
    if (!session || !session.refreshToken) return null;
    var res = await postToken({ grant_type: "refresh_token", client_id: session.clientId, refresh_token: session.refreshToken });
    if (!res.ok) return null;
    var data = res.json();
    Object.assign(session, asTokens(data, session.clientId), { refreshToken: data.refresh_token || session.refreshToken });
    return session.accessToken;
  }

  // SIS GET with the current session; renews the token when it expires.
  async function authed(paths) {
    var token = Date.now() < session.expiresAt ? session.accessToken : await refresh();
    if (!token) token = await relogin();
    try { return await sisGetPreferred(paths, token); }
    catch (err) {
      if (err.status !== 401) throw err;
      token = (await refresh()) || (await relogin());
      return sisGetPreferred(paths, token);
    }
  }

  function normalizeStudent(raw, roll) {
    raw = raw || {};
    return {
      name: raw.name || [raw.firstName, raw.lastName].filter(Boolean).join(" ") || roll,
      rollNumber: raw.rollNumber || roll,
      degreeName: raw.degreeName || raw.degree || "",
      department: raw.department || raw.programmeName || "",
      currentSem: raw.currentSem || raw.semester || null,
      section: raw.section || "",
      email: raw.email || roll + "@psgitech.ac.in",
      contactNo: raw.contactNo || raw.phone || "",
      nodeId: String(raw.nodeId || "1"),
      identity: raw.identity || { bloodGroup: raw.bloodGroup || "" },
      basic: raw.basic || {},
      tutorDetails: raw.tutorDetails || {},
      displayPicture: raw.displayPicture || raw.photo || null
    };
  }

  // ---------- saved login (iOS Keychain) ----------
  async function loadLogin() {
    try { return JSON.parse((await plugin("SecureStoragePlugin").get({ key: CRED_KEY })).value); }
    catch (e) { return null; }
  }
  async function saveLogin(rollNumber, password) {
    try { await plugin("SecureStoragePlugin").set({ key: CRED_KEY, value: JSON.stringify({ rollNumber: rollNumber, password: password }) }); }
    catch (e) { console.warn("Could not save login", e && e.message); }
  }
  async function forgetLogin() {
    try { await plugin("SecureStoragePlugin").remove({ key: CRED_KEY }); } catch (e) { /* nothing saved */ }
  }

  // ---------- login ----------
  async function signIn(rollNumber, password) {
    var accepted = false;
    var methods = [browserLogin, passwordLogin];
    for (var i = 0; i < methods.length; i++) {
      var tokens = null;
      try { tokens = await methods[i](rollNumber, password); }
      catch (err) {
        if (err.message === "INVALID_CREDENTIALS") throw err;
        console.warn("Login method failed", err.message);
      }
      if (!tokens) continue;
      accepted = true;
      var results = await Promise.allSettled([
        sisGetPreferred(["sis/attendance/" + rollNumber, "sis/Attendance/" + rollNumber], tokens.accessToken),
        sisGet("sis/students/" + rollNumber, tokens.accessToken)
      ]);
      if (results[0].status !== "fulfilled" || !results[0].value) continue;
      var student = results[1].status === "fulfilled" ? results[1].value : null;
      session = Object.assign({
        rollNumber: rollNumber,
        localToken: "local-" + Date.now() + "-" + Math.random().toString(36).slice(2),
        nodeId: student && student.nodeId != null ? String(student.nodeId) : null
      }, tokens);
      return { student: student, attendance: results[0].value };
    }
    throw new Error(accepted ? "NO_ATTENDANCE" : "UNREACHABLE");
  }

  async function relogin() {
    var saved = await loadLogin();
    if (!saved || !session || saved.rollNumber !== session.rollNumber) throw new Error("Session ended. Please log in again.");
    var localToken = session.localToken;
    await signIn(saved.rollNumber, saved.password);
    session.localToken = localToken; // the UI keeps using the token it already has
    return session.accessToken;
  }

  // ---------- local API ----------
  async function route(method, path, body, auth) {
    var m;
    if (path === "/ping" || path === "/health") return [200, { status: "ok" }];
    if (path === "/admin/settings" && method === "GET") return [200, SETTINGS];
    if (path.indexOf("/admin/") === 0) return [403, { error: "Admin portal is not part of the phone app." }];

    if ((m = path.match(/^\/login\/([^/]+)$/)) && method === "POST") {
      var roll = decodeURIComponent(m[1]).trim();
      var password = body && body.password;
      if (!/^[A-Za-z0-9]{4,}$/.test(roll)) return [400, { error: "Invalid roll number format" }];
      if (!password || !password.trim()) return [400, { error: "Password is required" }];
      try {
        var data = await signIn(roll, password);
        await saveLogin(roll, password);
        return [200, { accessToken: session.localToken, student: normalizeStudent(data.student, roll), attendance: data.attendance }];
      } catch (err) {
        if (err.message === "INVALID_CREDENTIALS") {
          await forgetLogin(); // stop retrying an old password
          return [401, { error: "Invalid roll number or password" }];
        }
        if (err.message === "NO_ATTENDANCE") return [502, { error: "Signed in to the college SIS, but it refused access to attendance data. Please try again later." }];
        return [502, { error: "Could not reach the college SIS. Check your internet connection and try again." }];
      }
    }

    if (!session || auth !== "Bearer " + session.localToken) return [401, { error: "Please log in again." }];
    if (path.indexOf("/refresh/") === 0) return [200, { accessToken: session.localToken }];
    var r = session.rollNumber;
    try {
      if (path === "/student/" + r) {
        var s = await authed(["sis/students/" + r]);
        if (s && s.nodeId != null) session.nodeId = String(s.nodeId);
        return [200, normalizeStudent(s, r)];
      }
      if (path === "/attendance/" + r) return [200, await authed(["sis/attendance/" + r, "sis/Attendance/" + r])];
      if (path === "/attendance/present/" + r) return [200, await authed(["sis/attendance/present/" + r, "sis/Attendance/present/" + r])];
      if (path === "/attendance/absent/" + r) return [200, await authed(["sis/attendance/absent/" + r, "sis/Attendance/absent/" + r])];
      if (path === "/marks/" + r) return [200, await authed(["sis/ca/marks/v2/" + r])];
      if ((m = path.match(/^\/timetable\/([^/]+)\/([^/]+)$/)) && m[2] === r) {
        var node = m[1] !== "auto" && m[1] !== "1" ? m[1] : session.nodeId || "1";
        return [200, await authed(["sis/time/table/" + encodeURIComponent(node) + "/" + r])];
      }
    } catch (err) {
      console.warn("SIS request failed", path, err.message);
      return [502, { error: err.message }];
    }
    return [404, { error: "Not found" }];
  }

  // ---------- data for the OD screen (od.js) ----------
  window.laudeaSignedIn = function () { return !!session; };
  window.laudeaOdData = async function () {
    if (!session) throw new Error("Please log in first.");
    var r = session.rollNumber;
    var wanted = {
      summary: ["sis/attendance/" + r, "sis/Attendance/" + r],
      absent: ["sis/attendance/absent/" + r, "sis/Attendance/absent/" + r],
      present: ["sis/attendance/present/" + r, "sis/Attendance/present/" + r],
      exemptions: ["sis/remote/exemptions/" + r],
      subjects: ["sis/attendance/subject/wise/record/" + r]
    };
    var out = { errors: {} };
    await Promise.all(Object.keys(wanted).map(async function (name) {
      try {
        var data = await authed(wanted[name]);
        // The subject-wise reply wraps its content in "data".
        out[name] = name === "subjects" && data && data.data ? data.data : data;
      } catch (err) {
        out[name] = null;
        out.errors[name] = err.message;
      }
    }));
    if (out.exemptions && !Array.isArray(out.exemptions)) out.exemptions = null;
    if (out.absent && !Array.isArray(out.absent)) out.absent = null;
    if (out.present && !Array.isArray(out.present)) out.present = null;
    return out;
  };

  // ---------- apply for OD / exemption (same requests as the SIS web page) ----------
  window.laudeaOdForm = async function () {
    if (!session) throw new Error("Please log in first.");
    var r = session.rollNumber;
    var types = await authed(["sis/remote/exemption/types/" + r]);
    var sessions = [];
    try { sessions = await authed(["sis/remote/exemption/sessions/" + r]); } catch (e) { /* only needed for Session category */ }
    return { types: Array.isArray(types) ? types : [], sessions: Array.isArray(sessions) ? sessions : [] };
  };

  function serverMessage(res) {
    try { var d = res.json(); if (d && d.message) return d.message; } catch (e) { /* not JSON */ }
    return "School server replied " + res.status;
  }

  // PDF goes to the school's file store first; the application only carries its path.
  async function uploadProof(file) {
    var r = session.rollNumber;
    var student = await authed(["sis/students/" + r]);
    var query = form({ fileName: (student.rollNumber || r) + "_" + file.name, batchYear: student.batchYear || "", type: "certificate" });
    var target = await authed(["sis/students/uploadUrl?" + query]);
    if (!target || !target.signedUrl) throw new Error("School did not give an upload address.");
    var res = await plugin("CapacitorHttp").request({
      method: "PUT",
      url: target.signedUrl,
      headers: { "Content-Type": "application/pdf" },
      data: file.base64,
      dataType: "file",
      connectTimeout: 60000,
      readTimeout: 60000
    });
    if (res.status < 200 || res.status >= 300) throw new Error("PDF upload failed (" + res.status + ").");
    return { url: target.filePath, contentType: "application/pdf", originalName: file.name };
  }

  window.laudeaApplyOd = async function (application) {
    if (!session) throw new Error("Please log in first.");
    var data = {
      exemption: application.exemption,
      date: application.date,
      sessions: application.sessions,
      reason: application.reason,
      rollNumber: session.rollNumber.toUpperCase()
    };
    if (application.file) data.attachment = await uploadProof(application.file);
    // Make sure the token is good first, then send once. Never resend by itself.
    await authed(["sis/students/" + session.rollNumber]);
    var res;
    try {
      res = await http("POST", SIS_BASE + "/sis/remote/exemption/", {
        headers: Object.assign({}, SIS_HEADERS, { Authorization: "Bearer " + session.accessToken, "Content-Type": "application/json" }),
        body: JSON.stringify({ data: data })
      });
    } catch (e) {
      throw new Error("Connection dropped while sending. Check your OD list before trying again.");
    }
    if (!res.ok) throw new Error(serverMessage(res));
  };

  var realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    var url = typeof input === "string" ? input : input && input.url;
    if (!url || url.indexOf(API) !== 0) return realFetch(input, init);
    init = init || {};
    var body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch (e) { /* not JSON */ }
    var headers = init.headers || {};
    var out = await route((init.method || "GET").toUpperCase(), url.slice(API.length).split("?")[0], body, headers.Authorization);
    return new Response(JSON.stringify(out[1]), { status: out[0], headers: { "Content-Type": "application/json" } });
  };

  // ---------- stay logged in: fill and submit the login form once per launch ----------
  function setValue(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var saved = await loadLogin();
    var submitted = false;

    var forget = document.createElement("button");
    forget.type = "button";
    forget.textContent = "Forget saved login";
    forget.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 12px);z-index:9999;padding:8px 14px;border-radius:999px;border:1px solid #475569;background:#0b0f19;color:#cbd5e1;font-size:13px;display:none";
    forget.addEventListener("click", async function () {
      await forgetLogin();
      saved = null;
      submitted = true;
      forget.style.display = "none";
    });
    document.body.appendChild(forget);

    async function check() {
      var pass = document.querySelector('input[autocomplete="current-password"]');
      var user = document.querySelector('input[autocomplete="username"]');
      if (!pass || !user) { forget.style.display = "none"; return; }
      saved = await loadLogin();
      forget.style.display = saved ? "block" : "none";
      if (!saved || submitted) return;
      submitted = true;
      setValue(user, saved.rollNumber);
      setValue(pass, saved.password);
      setTimeout(function () { if (user.form) user.form.requestSubmit(); }, 100);
    }

    var timer = null;
    new MutationObserver(function (records) {
      if (records.every(function (rec) { return rec.target === forget; })) return;
      clearTimeout(timer);
      timer = setTimeout(check, 150);
    }).observe(document.getElementById("root"), { childList: true, subtree: true });
    check();
  });
})();

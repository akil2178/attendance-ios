// College data only: login, SIS requests, OD apply. No screen code in this file.
(function () {
  "use strict";

  var SIS_BASE = "https://laudea.psgitech.ac.in";
  var CLIENT_ID = "student";
  var REDIRECT_URI = SIS_BASE + "/sis/";
  var KEYCLOAK = { authUrl: "https://accounts.psgitech.ac.in", realm: "psgitech", clientId: "laudea" };
  var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  var SIS_HEADERS = { "User-Agent": UA, Accept: "application/json, text/plain, */*", Origin: SIS_BASE, Referer: SIS_BASE + "/sis/" };
  var CRED_KEY = "laudea_login";

  var session = null; // { rollNumber, accessToken, refreshToken, expiresAt, clientId, nodeId, demo }
  var unsaved = null; // password kept in memory only, when "Stay logged in" is off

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

    // The password is only ever posted to the college login server.
    if (new URL(loginForm.action, authEndpoint).origin !== new URL(KEYCLOAK.authUrl).origin) return null;
    var url = new URL(loginForm.action, authEndpoint).toString(), method = "POST", code = null;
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

  // ---------- saved login (iOS Keychain) ----------
  async function loadLogin() {
    try { return JSON.parse((await plugin("SecureStoragePlugin").get({ key: CRED_KEY })).value); }
    catch (e) { return null; }
  }
  async function saveLogin(record) {
    try { await plugin("SecureStoragePlugin").set({ key: CRED_KEY, value: JSON.stringify(record) }); }
    catch (e) { console.warn("Could not save login", e && e.message); }
  }
  async function forgetLogin() {
    try { await plugin("SecureStoragePlugin").remove({ key: CRED_KEY }); } catch (e) { /* nothing saved */ }
  }

  // ---------- sign in ----------
  async function signIn(rollNumber, password, keep) {
    var methods = [browserLogin, passwordLogin];
    for (var i = 0; i < methods.length; i++) {
      var tokens = null;
      try { tokens = await methods[i](rollNumber, password); }
      catch (err) {
        if (err.message === "INVALID_CREDENTIALS") throw err;
        console.warn("Login method failed", err.message);
      }
      if (!tokens) continue;
      session = Object.assign({ rollNumber: rollNumber, nodeId: null }, tokens);
      var record = { rollNumber: rollNumber, password: password, refreshToken: tokens.refreshToken, clientId: tokens.clientId };
      if (keep === false) { unsaved = record; await forgetLogin(); }
      else { unsaved = null; await saveLogin(record); }
      return;
    }
    throw new Error("UNREACHABLE");
  }

  // One renewal at a time: parallel requests share it, so logins never run over each other.
  var renewing = null;
  function renew() {
    if (!renewing) {
      renewing = (async function () {
        var token = await refresh();
        if (token) return token;
        var saved = unsaved || await loadLogin();
        if (!saved || !session || saved.rollNumber !== session.rollNumber) throw new Error("Please log in again.");
        try { await signIn(saved.rollNumber, saved.password, !unsaved); }
        catch (err) {
          if (err.message === "INVALID_CREDENTIALS") { await forgetLogin(); throw new Error("Your password no longer works. Log in again."); }
          throw err;
        }
        return session.accessToken;
      })().finally(function () { renewing = null; });
    }
    return renewing;
  }

  // SIS GET with the current session; renews the token when it expires.
  async function authed(paths) {
    if (!session) throw new Error("Please log in first.");
    var token = Date.now() < session.expiresAt ? session.accessToken : await renew();
    try { return await sisGetPreferred(paths, token); }
    catch (err) {
      if (err.status !== 401) throw err;
      return sisGetPreferred(paths, await renew());
    }
  }

  // ---------- what the screens read ----------
  function both(path) { return ["sis/attendance/" + path, "sis/Attendance/" + path]; }

  var LOADERS = {
    summary: function (r) { return authed(["sis/attendance/" + r, "sis/Attendance/" + r]); },
    present: function (r) { return authed(both("present/" + r)); },
    absent: function (r) { return authed(both("absent/" + r)); },
    exemptions: function (r) { return authed(["sis/remote/exemptions/" + r]); },
    subjects: async function (r) {
      var d = await authed(["sis/attendance/subject/wise/record/" + r]);
      return d && d.data ? d.data : d; // the reply wraps its content in "data"
    },
    marks: function (r) { return authed(["sis/ca/marks/v2/" + r]); },
    student: async function (r) {
      var s = await authed(["sis/students/" + r]);
      if (s && s.nodeId != null) session.nodeId = String(s.nodeId);
      return s;
    },
    timetable: async function (r) {
      if (!session.nodeId) await LOADERS.student(r);
      return authed(["sis/time/table/" + encodeURIComponent(session.nodeId || "1") + "/" + r]);
    }
  };

  // ---------- apply for OD / exemption (same requests as the SIS web page) ----------
  async function odForm() {
    if (!session) throw new Error("Please log in first.");
    if (session.demo) return window.Demo.form();
    var r = session.rollNumber;
    var types = await authed(["sis/remote/exemption/types/" + r]);
    var sessions = [];
    try { sessions = await authed(["sis/remote/exemption/sessions/" + r]); } catch (e) { /* only needed for Session category */ }
    return { types: Array.isArray(types) ? types : [], sessions: Array.isArray(sessions) ? sessions : [] };
  }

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
    if (!target || !/^https:\/\//i.test(target.signedUrl || "")) throw new Error("School did not give a safe upload address.");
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

  async function applyOd(application) {
    if (!session) throw new Error("Please log in first.");
    if (session.demo) return window.Demo.apply(application);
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
  }

  // Ends the session at the college too, so the saved token stops working.
  async function signOut() {
    var old = session && !session.demo ? session : null;
    var wasDemo = session && session.demo;
    session = null;
    unsaved = null;
    if (wasDemo) return; // sample data never touched the saved login
    await forgetLogin();
    if (old && old.refreshToken) {
      try {
        await http("POST", KEYCLOAK.authUrl + "/realms/" + KEYCLOAK.realm + "/protocol/openid-connect/logout", {
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
          body: form({ client_id: old.clientId, refresh_token: old.refreshToken })
        });
      } catch (e) { /* offline: the phone copy is already gone */ }
    }
    try { await plugin("CapacitorCookies").clearAllCookies(); } catch (e) { /* none */ }
  }

  window.Api = {
    demo: function () { window.Demo.reset(); session = { demo: true, rollNumber: window.Demo.roll }; return session.rollNumber; },
    // Open with the saved login. Returns the roll number, or null when nothing is saved.
    saved: async function () { var s = await loadLogin(); return s ? s.rollNumber : null; },
    resume: async function () {
      var s = await loadLogin();
      if (!s) throw new Error("Please log in.");
      // A saved refresh token is one request; the full password login is the fallback.
      session = { rollNumber: s.rollNumber, nodeId: null, accessToken: null, refreshToken: s.refreshToken, clientId: s.clientId, expiresAt: 0 };
      await renew();
    },
    login: signIn,
    logout: signOut,
    load: function (name) {
      if (!session) return Promise.reject(new Error("Please log in first."));
      return session.demo ? window.Demo.load(name) : LOADERS[name](session.rollNumber);
    },
    odForm: odForm,
    applyOd: applyOd
  };
})();

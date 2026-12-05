/* SnowScope Web core: config, ads, Firebase sign-in, Pro entitlement, hotels, app link, shared UI.
   Every page sets <html data-root="">  (or "../" one folder down) and calls SS.start(). */
(() => {
  "use strict";
  // absolute base of the site (pages under /resorts/ say data-root="../"); stays right after history.pushState
  const ROOT = new URL(document.documentElement.dataset.root || "./", location.href).href;
  const FB_VER = "10.14.1";
  const NOADS = document.documentElement.dataset.noads === "1";      // account / sources pages: never ads
  const S = { cfg: null, api: null, apiAlt: null, user: null, idToken: null, me: null, state: "anon", pro: false, noAds: false,
              fb: null, listeners: [] };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  async function getJSON(url, opt) {
    const r = await fetch(url, opt);
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return r.json();
  }

  // ------------------------------------------------------------------ units (owner 2026-11-02: US units)
  // Data stays metric everywhere; only what is written on screen changes. Metric: cm, m, km, °C, km/h. US: in, ft, mi,
  // °F, mph. Default by the visitor (not the map): a US time zone, or en-US as the first browser language outside
  // Europe / Africa; Canada stays metric. Remembered in localStorage "ss_units". In US mode number and unit are joined
  // by a no-break space so i18n.js can translate "+{a} in new" on its metric key and swap the unit back.
  const U = (() => {
    const US_TZ = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Boise|Detroit|Juneau|Sitka|Nome|Adak|Menominee|Metlakatla|Yakutat|Indiana\/.*|Kentucky\/.*|North_Dakota\/.*)|Pacific\/Honolulu|US\/.*)$/;
    const guess = () => {
      let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* old browser */ }
      if (US_TZ.test(tz)) return "us";
      const l0 = String((navigator.languages && navigator.languages[0]) || navigator.language || "");
      return /^en-US$/i.test(l0) && !/^(Europe|Africa|Atlantic\/(Canary|Madeira|Azores|Reykjavik))/.test(tz) && !/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal|Regina|St_Johns|Whitehorse|Yellowknife)/.test(tz) ? "us" : "metric";
    };
    let mode = null;
    try { const v = localStorage.getItem("ss_units"); if (v === "us" || v === "metric") mode = v; } catch { /* private */ }
    if (!mode) mode = guess();
    const us = () => mode === "us";
    const sp = () => (us() ? "\u00a0" : " ");
    // grouping in the page language (fix 0.9.34b): en "2,472", fr "2 472" (narrow no-break space), de / Darija "2.472"
    // (Latin digits), it / es "2472" (ICU: no grouping under 10 000). The separators are never a plain space or a
    // no-break space, so i18n.js still finds "{a} m" / "+{a} in new" keys and its unit swap is untouched.
    const LOCN = () => (window.I18N && I18N.locale) || "en-GB";
    const loc = (n) => { try { return n.toLocaleString(LOCN(), { numberingSystem: "latn" }); } catch { return String(n); } };
    // depth / new snow: in with 1 decimal under 10 in, whole above; cm whole
    const dep = (cm) => { if (cm == null || isNaN(cm)) return "–"; if (!us()) return String(Math.round(cm)); const i = cm / 2.54; return i < 9.95 ? String(Math.round(i * 10) / 10) : String(Math.round(i)); };
    const du = () => (us() ? "in" : "cm");
    const depth = (cm) => dep(cm) + sp() + du();
    const ev = (m) => (m == null || isNaN(m) ? "–" : loc(Math.round(us() ? m * 3.28084 : m)));
    const eu = () => (us() ? "ft" : "m");
    const elev = (m) => ev(m) + sp() + eu();
    const dv = (km) => { const v = us() ? km / 1.609344 : km; return v < 10 ? String(Math.round(v * 10) / 10) : loc(Math.round(v)); };
    const dvu = () => (us() ? "mi" : "km");
    const dist = (km) => dv(km) + sp() + dvu();
    const tv = (c) => (c == null || isNaN(c) ? null : Math.round(us() ? c * 9 / 5 + 32 : c));
    const tu = () => (us() ? "°F" : "°C");
    const wv = (kmh) => (kmh == null || isNaN(kmh) ? null : Math.round(us() ? kmh / 1.609344 : kmh));
    const wu = () => (us() ? "mph" : "km/h");
    const wind = (kmh) => wv(kmh) + sp() + wu();
    // a "round" number in the display unit for thresholds / scale labels written in metric (25 km -> 15 mi, 100 cm -> 40 in)
    const nice = (v) => { const a = Math.abs(v); const st = a >= 1000 ? 500 : a >= 200 ? 50 : a >= 40 ? 10 : a >= 10 ? 5 : a >= 2 ? 1 : 0.5; return Math.round(v / st) * st; };
    const depN = (cm) => (us() ? nice(cm / 2.54) : cm);          // tick / scale labels
    const elN = (m) => (us() ? nice(m * 3.28084) : m);
    const kmN = (km) => (us() ? nice(km / 1.609344) : km);
    const set = (v) => { mode = v === "us" ? "us" : "metric"; try { localStorage.setItem("ss_units", mode); } catch { /* private */ } };
    return { us, set, mode: () => mode, sp, dep, du, depth, ev, eu, elev, dv, dvu, dist, tv, tu, wv, wu, wind, depN, elN, kmN, nice, num: loc };
  })();

  // ------------------------------------------------------------------ config
  async function loadConfig() {
    const [cfg, site] = await Promise.all([
      getJSON(ROOT + "web_config.json?v=" + Math.floor(Date.now() / 6e5)).catch(() => ({})),
      getJSON(ROOT + "config.json", { cache: "no-store" }).catch(() => null)]);
    S.cfg = cfg || {};
    const alt = site && (site.fallback || site.api);  // config.json: "api" (apps) + "fallback" = the tunnel (docs/RAILWAY.md)
    const tunnel = alt ? String(alt).replace(/\/$/, "") : null;
    const fixed = S.cfg.site && S.cfg.site.api_url ? String(S.cfg.site.api_url).replace(/\/$/, "") : null;
    S.api = fixed || tunnel;                          // stable API address first, the tunnel as the fallback
    S.apiAlt = fixed && tunnel && tunnel !== fixed ? tunnel : null;
    S.apiPc = null;                                   // 2026-11-05: app DB moved to Railway -> one host for everything
  }
  // Accounts, payments, Studio jobs, visit counter, community writes stay on the PC until the app DB moves to Railway
  // (docs/RAILWAY.md §5): those paths use S.apiPc when the site's main API is another host.
  const PC_ONLY = /^\/v1\/(me\b|billing\/|studio\/(?!demos)|hit\b|account|users\/|devices|ref\/|challenge|community|obs\/|profiles?\b|feed\b|location|rules)/;
  function base(path) { return S.apiPc && PC_ONLY.test(path) ? S.apiPc : S.api; }
  // ------------------------------------------------------------------ app store links (iPhone App Store + Google Play)
  // iPhone / iPad -> App Store, Android -> Google Play, desktop -> the download page (both badges + QR). iPadOS
  // Safari says "Macintosh": a touch screen tells it apart from a Mac.
  function platform() {
    const ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "android";
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1)) return "ios";
    return "desktop";
  }
  const appCfg = () => (S.cfg && S.cfg.app) || {};
  const playLive = () => { const a = appCfg(); return !!(a.play_live && a.play_package); };
  const iosLive = () => { const a = appCfg(); return !!(a.ios_live && /^\d{6,12}$/.test(String(a.ios_id || ""))); };
  /** App Store listing; ct = Apple campaign (App Store Connect -> App Analytics -> Campaigns), pt = provider token. */
  function appStoreUrl(campaign) {
    if (!iosLive()) return "";
    const a = appCfg(), ct = String(campaign || "web").replace(/[^A-Za-z0-9_\-]/g, "").slice(0, 40) || "web";
    return "https://apps.apple.com/app/id" + a.ios_id + "?" + (a.ios_pt ? "pt=" + encodeURIComponent(a.ios_pt) + "&" : "") + "ct=" + ct + "&mt=8";
  }
  /** Google Play listing; with a campaign: utm_* for the listing stats (follow.js adds the install referrer). */
  function playStoreUrl(campaign, medium) {
    if (!playLive()) return "";
    const u = "https://play.google.com/store/apps/details?id=" + encodeURIComponent(appCfg().play_package);
    return campaign ? u + "&utm_source=snowscope.app&utm_medium=" + encodeURIComponent(medium || "web") + "&utm_campaign=" + encodeURIComponent(campaign) : u;
  }
  function downloadUrl(campaign) {
    const u = appCfg().get_app_url || "download/";
    const baseU = /^https?:/.test(u) ? u : ROOT + u;
    if (!campaign) return baseU;
    return baseU + (baseU.includes("?") ? "&" : "?") + "c=" + encodeURIComponent(String(campaign).replace(/[^A-Za-z0-9_\-]/g, "").slice(0, 40));
  }
  /** "Get the app" for this device: the store of this phone, the both-stores page on a computer. */
  function appUrl(campaign, medium) {
    const p = platform();
    if (p === "ios") return appStoreUrl(campaign) || downloadUrl(campaign);
    if (p === "android") return playStoreUrl(campaign, medium) || downloadUrl(campaign);
    return iosLive() || !playLive() ? downloadUrl(campaign) : playStoreUrl(campaign, medium);
  }

  // ------------------------------------------------------------------ API (Pro data; the free page never needs it)
  async function api(path, opt = {}) {
    try { return await api1(path, opt); }
    catch (e) {
      if (e.down && S.apiPc && PC_ONLY.test(path)) return api1(path, { ...opt, base: S.api });   // PC down: main host
      if (!e.down || !S.apiAlt) throw e;
      [S.api, S.apiAlt] = [S.apiAlt, S.api];           // the other address answered last time: swap and retry once
      return api1(path, opt);
    }
  }
  async function api1(path, { auth = true, timeout = 12000, base: b0 = null } = {}) {
    if (!S.api) { const e = new Error("no api"); e.down = true; throw e; }
    const b = b0 || base(path);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    const headers = {};
    if (auth && S.idToken) headers.Authorization = "Bearer " + S.idToken;
    try {
      const r = await fetch(b + path, { headers, signal: ctl.signal });
      if (r.status === 402) {
        // regional Pro (Morocco lifetime = High Atlas only): {reason:"pro_scope", scope:["ATLAS"], upsell:"subscription"}
        let b = null; try { b = await r.json(); } catch { /* no body */ }
        const d = b && (typeof b.detail === "object" && b.detail ? b.detail : b);
        const scoped = !!d && (d.reason === "pro_scope" || d.detail === "pro_scope");
        const e = new Error(scoped ? "pro_scope" : "pro_required"); e.status = 402; e.scope = scoped ? d.scope : null; throw e;
      }
      if (r.status >= 500 || r.status === 429) { const e = new Error("down"); e.down = true; e.status = r.status; throw e; }
      if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
      return await r.json();
    } catch (e) {
      if (e.name === "AbortError" || e instanceof TypeError) e.down = true;   // network / tunnel / CORS failure
      throw e;
    } finally { clearTimeout(t); }
  }
  // Mapbox / MapLibre: attach the token to Pro tile requests going to our API
  function transformRequest(url) {
    if (S.api && S.idToken && url.startsWith(S.api)) return { url, headers: { Authorization: "Bearer " + S.idToken } };
    return { url };
  }

  // ------------------------------------------------------------------ ads (AdSense, config-driven)
  // House fallback of every ad slot (owner 2026-11-09 "no ads at all": AdSense approval still pending, so Google fills
  // nothing). It is visible from the first paint and stays until AdSense reports data-ad-status="filled"; unfilled,
  // blocked tag, declined consent or no AdSense id -> the house unit stays. Order: a date-aware Stay22 lodging card
  // for the slot's place (data-lat/lon/place/day), else the Google Play app card (or Pro when web Pro is on).
  // Pro / ad-free members never get here (Ads.hideAll). Beacon: /ad/slot/<kind>/house_<stay|app|pro>.
  // Several slots on one page (blog: infeed + banner + resort) alternate Stay22 / app, starting with Stay22, so a page
  // never stacks the same sponsored card.
  let houseN = 0;
  function houseAd(el) {
    const d = el.dataset, kind = d.ad || "slot";
    // ad density (AdSense review 2026-11-16): no Stay22 house card where the panel / post already has its Stays card
    const box = el.closest("#pbody, article, main"), hasStay = !!(box && box.querySelector("details.stays, [data-staycard]"));
    const stay = d.lat && d.lon && S.cfg && S.cfg.stay22 && !staysHidden() && !hasStay && houseN++ % 2 === 0;
    if (stay) {
      let u = stayLink(+d.lat, +d.lon, d.place || "", d.day || null);
      if (u) {
        u = u.replace("campaign=snowscope_web", "campaign=snowscope_web_slot_" + kind.replace(/[^a-z0-9_]/g, ""));
        hit("/ad/slot/" + kind + "/house_stay", "ads", "hs|" + kind);
        return '<a class="housead" target="_blank" rel="sponsored noopener" data-s22="slot_' + esc(kind) + '" href="' + esc(u) + '"><span class="hl">Sponsored</span><span class="ic"><span class="ms f">hotel</span></span>' +
          "<span><b>" + esc(window.I18N ? I18N.tu("Sleep near {a}", d.place || "the slopes") : "Sleep near " + (d.place || "the slopes")) + "</b><small>Hotels and chalets for your dates</small></span></a>";
      }
    }
    if (webPro()) {
      hit("/ad/slot/" + kind + "/house_pro", "ads", "hp|" + kind);
      return '<a class="housead pro" href="' + ROOT + 'pricing/"><span class="hl">Sponsored</span><span class="ic"><span class="ms f">workspace_premium</span></span>' +
        "<span><b>SnowScope Pro</b><small>Every peak named, 3D videos, no ads · monthly or season</small></span></a>";
    }
    if (inApp()) return "";                           // never an install prompt inside the iPhone / Android apps
    const p = platform(), ios = p === "ios" && iosLive(), droid = p === "android" && playLive();
    const kclean = kind.replace(/[^a-z0-9_]/g, "");
    const url = appUrl("house_" + kclean, "house_ad");
    hit("/ad/slot/" + kind + "/house_app" + (ios ? "_ios" : droid ? "" : "_desk"), "ads", "ha|" + kind);
    const [b, sm] = ios ? ["SnowScope for iPhone", "Morning powder push alerts & 3D snow map · Free"]
      : droid || !iosLive() ? ["SnowScope for Android", "Summit AI peak scanner & morning powder alerts · Free"]
      : ["SnowScope on your phone", "Morning powder push alerts & 3D snow map · iPhone & Android"];
    return '<a class="housead app" data-house="app" data-app-link="house_' + esc(kclean) + '" href="' + esc(url) + '"' + (/^https:/.test(url) ? ' target="_blank" rel="noopener"' : "") +
      '><span class="hl app">Free App</span><span class="ic"><span class="ms f">' + (ios ? "phone_iphone" : "downhill_skiing") + "</span></span>" +
      "<span><b>" + b + "</b><small>" + sm + "</small></span></a>";
  }
  const Ads = {
    loaded: false,
    client() { const c = ((S.cfg && S.cfg.adsense) || {}).client || ""; return /^ca-pub-\d{10,20}$/.test(c) ? c : ""; },
    allowed() { return !!this.client() && !S.noAds && !NOADS; },
    start() {
      if (!this.allowed()) { this.hideAll(); return; }
      if (!this.loaded) {
        // Google's own consent message (AdSense -> Privacy & messaging, EEA/UK/CH) is served by this tag itself and
        // runs before any personalised ad request; no homemade cookie wall.
        const s = document.createElement("script");
        s.async = true; s.crossOrigin = "anonymous";
        s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(this.client());
        s.onload = () => this.flush();
        document.head.appendChild(s);
        this.loaded = true;
        document.querySelectorAll("[data-ad-choices]").forEach((e) => { e.hidden = false; });
      }
      document.querySelectorAll("[data-ad]").forEach((el) => this.fill(el));
    },
    fill(el) {
      if (!this.allowed() || el.dataset.filled) return;
      const a = S.cfg.adsense || {};
      const slot = a["slot_" + el.dataset.ad];
      // house ad first (until AdSense is approved and fills the unit): a Stay22 card or the Pro card, alternating
      const house = houseAd(el);
      if (!/^\d{5,20}$/.test(slot || "")) {
        el.innerHTML = house; el.hidden = !house; el.dataset.filled = "1"; el.classList.add("filled", "house"); return;
      }
      const fluid = el.dataset.ad === "infeed" && a.infeed_layout_key;
      // the unit keeps its width while collapsed (height 0): Google measures availableWidth at push time and logs an
      // error for a display:none unit; it is unrolled only once Google says "filled", the house ad shows until then
      el.innerHTML = '<div class="adl" hidden>Advertisement</div><div class="housewrap">' + house + '</div><div class="adslot" style="height:0;overflow:hidden">' +
        '<ins class="adsbygoogle" style="display:block;min-height:250px" data-ad-client="' +
        esc(this.client()) + '" data-ad-slot="' + esc(slot) + '"' +
        (fluid ? ' data-ad-format="fluid" data-ad-layout-key="' + esc(a.infeed_layout_key) + '"'
         // AdSense native formats (owner creates the units, pastes slot_inarticle / slot_multiplex in web_config):
         // in-article between paragraphs of a blog post, multiplex (related-content grid) at the end of a post
         : el.dataset.ad === "inarticle" ? ' data-ad-format="fluid" data-ad-layout="in-article" style="text-align:center"'
         : el.dataset.ad === "multiplex" ? ' data-ad-format="autorelaxed"'
               : ' data-ad-format="auto" data-full-width-responsive="true"') + "></ins></div>";
      el.hidden = false; el.dataset.filled = "1"; el.classList.add("filled");
      this.flush();
      const ins = el.querySelector("ins.adsbygoogle"), hw = el.querySelector(".housewrap"), sl = el.querySelector(".adslot");
      // fill-rate beacon (/ad/slot/<kind>/adsense_filled|adsense_unfilled): how often Google fills vs the house unit
      if (ins && hw) new MutationObserver(() => { const v = ins.getAttribute("data-ad-status"), f = v === "filled"; hw.hidden = f; sl.style.height = f ? "" : "0"; el.querySelector(".adl").hidden = !f;
        if (v) hit("/ad/slot/" + el.dataset.ad + "/adsense_" + v, "ads", "as|" + el.dataset.ad + "|" + v); })
        .observe(ins, { attributes: true, attributeFilter: ["data-ad-status"] });
      // responsive units: Google sets "height: auto !important" inline on every fixed-height ancestor so the ad can
      // grow (2026-11-18: the phone resort sheet #panel became ~7600 px tall and opened mid-content, so the snow numbers
      // and the Stays card were never on screen). The slot wrapper may grow; outside it the override is undone.
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        if (n.dataset.adGuard) continue;
        n.dataset.adGuard = "1";
        const fix = () => { if (n.style.getPropertyPriority("height") === "important") n.style.removeProperty("height"); };
        new MutationObserver(fix).observe(n, { attributes: true, attributeFilter: ["style"] });
      }
    },
    flush() {       // one push per <ins> still on the page and not yet served; pushes queued before the tag loaded
      // used to outnumber the units after a panel re-render ("All 'ins' elements ... already have ads")
      const a = (window.adsbygoogle = window.adsbygoogle || []);
      if (!a.loaded) return;                           // the tag flushes itself once loaded (s.onload)
      for (const ins of document.querySelectorAll("ins.adsbygoogle:not([data-adsbygoogle-status])")) {
        if (!ins.isConnected) continue;
        try { a.push({}); } catch { return; }
      }
    },
    hideAll() {
      document.querySelectorAll("[data-ad]").forEach((el) => { el.hidden = true; el.innerHTML = ""; delete el.dataset.filled; });
      document.querySelectorAll("ins.adsbygoogle").forEach((el) => el.remove());   // Auto ads placed by Google
      document.querySelectorAll("[data-ad-choices]").forEach((e) => { e.hidden = true; });
    },
    choices() {   // "Privacy & cookie choices": Google's revocation entry point
      window.googlefc = window.googlefc || {}; window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
      window.googlefc.callbackQueue.push(() => { try { window.googlefc.showRevocationMessage(); } catch { /* not in EEA */ } });
    },
  };

  // ------------------------------------------------------------------ Firebase sign-in (same project as the app)
  function fbEnabled() {
    const f = (S.cfg && S.cfg.firebase) || {};
    return !!(f.apiKey && f.authDomain && f.projectId && f.appId);
  }
  let authP = null;
  function ensureAuth() { if (!authP) authP = initAuth().catch((e) => { console.warn("sign-in unavailable", e); authP = null; return false; }); return authP; }
  async function initAuth() {
    if (!fbEnabled()) return false;
    const base = "https://www.gstatic.com/firebasejs/" + FB_VER + "/";
    const [appM, authM] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js")]);
    const f = S.cfg.firebase;
    const app = appM.initializeApp({ apiKey: f.apiKey, authDomain: f.authDomain, projectId: f.projectId, appId: f.appId,
                                     messagingSenderId: f.messagingSenderId || undefined });
    const auth = authM.getAuth(app);
    auth.useDeviceLanguage();
    S.fb = { m: authM, auth };
    return new Promise((resolve) => {
      let first = true;
      authM.onAuthStateChanged(auth, async (u) => {
        S.user = u;
        if (u) { store.set("ss_signed", 1); await refreshToken(); await refreshMe(); }
        else { store.set("ss_signed", null); store.set("ss_ent", null); S.idToken = null; S.me = null; S.state = "anon"; S.pro = false; S.noAds = false; emit(); }
        if (first) { first = false; resolve(true); }
      });
    });
  }
  async function refreshToken(force) {
    if (!S.user) return null;
    try { S.idToken = await S.user.getIdToken(!!force); } catch { S.idToken = null; }
    return S.idToken;
  }
  setInterval(() => { if (S.user) refreshToken(true); }, 45 * 60 * 1000);   // ID tokens live 1 h; tiles read S.idToken
  async function refreshMe() {
    if (!S.user) return;
    S.state = "checking"; emit();
    try {
      const me = await api("/v1/me");
      S.me = me;
      const acc = me.account || {}, ent = me.entitlement || {};
      const paid = acc.tier === "premium" || ent.tier === "premium";
      S.pro = paid || me.gating === false;
      // where Pro applies (owner 2026-11-03): null = everywhere; ["ATLAS"] = the Morocco lifetime (High Atlas only)
      S.scope = me.gating !== false && Array.isArray(ent.scope) && ent.scope.length ? ent.scope.map((x) => String(x).toUpperCase()) : null;
      // ads follow what was PAID (Pro or "remove ads"), not the app's testing phase (gating off = everyone Pro in the
      // apps): before 2026-11-05 every signed-in web visitor was ad-free while gating was off
      S.noAds = paid || !!ent.no_ads;
      S.state = "ok";
      store.set("ss_ent", { uid: S.user.uid, pro: S.pro, noAds: S.noAds, t: Date.now() });
    } catch (e) {
      S.me = null;
      S.scope = null;
      if (e.status === 401) { S.state = "no_account"; S.pro = false; S.noAds = false; store.set("ss_ent", null); }
      else {   // API / tunnel down: keep the last known answer for ads only (no Pro data without the API)
        S.state = "api_down";
        const c = store.get("ss_ent");
        S.noAds = !!(c && c.uid === S.user.uid && c.noAds && Date.now() - c.t < 14 * 864e5);
        S.pro = false;
      }
    }
    emit();
  }
  function emit() {
    if (S.noAds) Ads.hideAll(); else if (S.started) { Ads.start(); LMA.start(); }
    renderAcct();
    S.listeners.forEach((f) => { try { f(S); } catch (e) { console.error(e); } });
  }
  const errText = (e) => {
    const c = (e && e.code) || "";
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return "Wrong e-mail or password.";
    if (/email-already-in-use/.test(c)) return "An account already uses this e-mail. Sign in instead.";
    if (/weak-password/.test(c)) return "Choose a password of at least 8 characters.";
    if (/invalid-email/.test(c)) return "This e-mail address doesn't look right.";
    if (/too-many-requests/.test(c)) return "Too many tries. Wait a minute and try again.";
    if (/popup-closed|cancelled-popup/.test(c)) return "";
    if (/network/.test(c)) return "No connection. Try again.";
    if (/requires-recent-login/.test(c)) return "Please sign in again first.";
    return "Something went wrong. Try again.";
  };
  const Auth = {
    enabled: fbEnabled,
    async google() { const m = S.fb.m; await m.signInWithPopup(S.fb.auth, new m.GoogleAuthProvider()); },
    async signIn(email, pw) { await S.fb.m.signInWithEmailAndPassword(S.fb.auth, email, pw); },
    async signUp(email, pw, name) {
      const m = S.fb.m;
      const cred = await m.createUserWithEmailAndPassword(S.fb.auth, email, pw);
      if (name) await m.updateProfile(cred.user, { displayName: name });
      await m.sendEmailVerification(cred.user);
      track("sign_up", { method: "password" });
    },
    async reset(email) { await S.fb.m.sendPasswordResetEmail(S.fb.auth, email); },
    async verify() { await S.fb.m.sendEmailVerification(S.user); },
    async reload() { await S.user.reload(); S.user = S.fb.auth.currentUser; await refreshToken(true); await refreshMe(); },
    async rename(name) { await S.fb.m.updateProfile(S.user, { displayName: name }); emit(); },
    async signOut() { await S.fb.m.signOut(S.fb.auth); },
    errText,
  };

  // ------------------------------------------------------------------ hotels (Stay22, engine/affiliates.py)
  function nextWeekend(d = new Date()) {
    const day = d.getDay();                          // 0 Sun .. 6 Sat; check in Friday, out Sunday (as the app)
    const add = day === 6 ? 6 : day === 0 ? 5 : (5 - day + 7) % 7;
    const fri = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
    const iso = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
    return [iso(fri), iso(new Date(fri.getFullYear(), fri.getMonth(), fri.getDate() + 2))];
  }
  // Nordic visitors (owner 2026-11-13): partner prices in their currency (Stay22 map + link "currency"), from the page
  // language (sv / nb / fi), else the visitor's time zone; everyone else: Stay22's own choice
  function stayCur() {
    const l = (window.I18N && I18N.lang) || "";
    const byLang = { sv: "SEK", nb: "NOK", fi: "EUR", nl: "EUR" }[l];
    if (byLang) return byLang;
    let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* old browser */ }
    return { "Europe/Stockholm": "SEK", "Europe/Oslo": "NOK", "Arctic/Longyearbyen": "NOK", "Europe/Helsinki": "EUR",
             "Europe/Mariehamn": "EUR", "Europe/Copenhagen": "DKK" }[tz] || null;
  }
  function stayLink(lat, lon, place, day) {
    const s = S.cfg && S.cfg.stay22;
    if (!s || !s.link) return null;
    // date-aware: the chosen day as check-in (if not past), else the next weekend
    const today = new Date().toISOString().slice(0, 10);
    let [cin, cout] = nextWeekend();
    if (day && day > today) { cin = day; const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); cout = d.toISOString().slice(0, 10); }
    const lang = (window.I18N && I18N.lang) || (navigator.language || "en").slice(0, 2).toLowerCase();
    const v = { lat: lat.toFixed(4), lon: lon.toFixed(4), place, checkin: cin, checkout: cout, adults: "2", lang };
    let u = s.link.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? encodeURIComponent(v[k]) : m));
    const cur = stayCur();
    if (cur && !/[?&]currency=/.test(u)) u += (u.includes("?") ? "&" : "?") + "currency=" + cur;
    return u;
  }
  function stayMapUrl(lat, lon, place) {
    const s = S.cfg && S.cfg.stay22;
    if (!s || !s.aid) return null;
    const [cin, cout] = nextWeekend();
    // address + view box, not lat/lng: Stay22 refuses most lat/lng (its reverse geocoder, 2026-11-03, see app.js stayLocs)
    const q = new URLSearchParams({ aid: s.aid, address: place || "", nelat: (lat + 0.035).toFixed(4), nelng: (lon + 0.05).toFixed(4), swlat: (lat - 0.035).toFixed(4), swlng: (lon - 0.05).toFixed(4), checkin: cin,
                                    checkout: cout, adults: "2", campaign: s.campaign || "snowscope_web", maincolor: "1463F3" });
    const cur = stayCur();
    if (cur) q.set("currency", cur);
    return "https://www.stay22.com/embed/gm?" + q.toString();
  }
  /** "Stay near <place>" block: affiliate link + a hotels map that only loads when asked (no third-party load before). */
  // Pro members can hide hotel suggestions (You tab); everyone else sees them (useful + they pay for the site)
  const staysHidden = () => !!(S.pro && store.get("ss_nostay"));
  function stayBlock(lat, lon, place, { map = true, day = null, where = "panel" } = {}) {
    if (staysHidden()) return "";
    let href = stayLink(lat, lon, place, day);
    if (href) href = href.replace("campaign=snowscope_web", "campaign=snowscope_web_" + where);
    if (!href) return "";
    const id = "st" + Math.random().toString(36).slice(2, 8);
    return '<div class="stay"><div class="acts">' +
      '<a class="btn tonal" target="_blank" rel="sponsored noopener" href="' + esc(href) + '"><span class="ms">hotel</span><span class="t">Hotels near ' + esc(place) + "</span></a>" +
      (map ? '<button class="btn ghost" type="button" data-staymap="' + id + '" data-lat="' + lat + '" data-lon="' + lon + '" data-place="' + esc(place) + '"><span class="ms">map</span><span class="t">Hotels map</span></button>' : "") +
      '<span class="partner" tabindex="0" title="Partner link: we may earn a commission from bookings">Partner <span class="ms">info</span></span></div><div id="' + id + '"></div></div>';
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-staymap]");
    if (!b) return;
    const box = $(b.dataset.staymap);
    if (box.firstChild) { box.innerHTML = ""; return; }
    const u = stayMapUrl(+b.dataset.lat, +b.dataset.lon, b.dataset.place);
    if (u) box.innerHTML = '<iframe loading="lazy" title="Hotels near ' + esc(b.dataset.place) + '" src="' + esc(u) + '"></iframe>';
  });

  // ------------------------------------------------------------------ Stay22 script ("Let Me Allez"): turns hotel /
  // booking links into affiliate links and adds its own suggestions. It sets affiliate cookies, so it follows the same
  // rule as ads: free visitors only, never on account pages, and in Europe only after consent in Google's message.
  const LMA = {
    loaded: false,
    want() { const s = S.cfg && S.cfg.stay22; return !!(s && s.aid && s.lma) && !S.noAds && !NOADS; },
    europe() { try { return /^(Europe|Atlantic\/(Canary|Madeira|Azores|Reykjavik|Faroe))/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || ""); } catch { return true; } },
    start() {
      if (this.loaded || this.waiting || !this.want()) return;
      if (this.europe() && PC.granted()) { this.load(); return; }
      // outside Europe (owner 2026-11-19: US+CA 441 visitors, 0 Stay22 clicks, the script waited 8 s for a TCF tool
      // that is never served): load at once; a consent tool already on the page (__tcfapi) is still asked first
      if (!this.europe() && typeof window.__tcfapi !== "function") { this.load(); return; }
      this.waiting = true;
      const go = () => { this.waiting = false; if (this.want()) this.load(); };
      let tries = 0, hooked = false;
      // Europe without a TCF tool: our own partner card after 1.5 s (was 8 s poll + 2.5 s: asked 4 % of EU visitors);
      // a TCF tool that shows up later still wins (the card is taken down while unanswered, its answer is followed)
      if (this.europe()) setTimeout(() => { if (!hooked && !this.loaded) PC.ask(); }, PC.delay());
      const poll = () => {                               // Google's consent message exposes the TCF API (__tcfapi)
        if (typeof window.__tcfapi === "function") {
          hooked = true;
          const card = document.getElementById("pcCard");
          if (card && !PC.get()) card.remove();
          window.__tcfapi("addEventListener", 2, (tc, ok) => {
            if (!ok || !tc || this.loaded) return;
            if (tc.eventStatus !== "tcloaded" && tc.eventStatus !== "useractioncomplete") return;
            if (tc.gdprApplies === false || (tc.purpose && tc.purpose.consents && tc.purpose.consents[1])) go();
            else this.waiting = false;
          });
        } else if (++tries < 16) setTimeout(poll, 500);
        else if (!this.europe()) go();                   // (not reached: outside Europe loads above)
        else this.waiting = false;                       // Europe, no tool: the partner card (asked at 1.5 s) decides
      };
      poll();
    },
    load() {
      const c = S.cfg.stay22;
      this.loaded = true;
      window.Stay22 = window.Stay22 || {};
      // campaign per page type (owner 2026-11-19, "Spark" = these automatic contextual stay links) for the Stay22 Hub stats
      const kind = document.body.dataset.page || (/\/blog\//.test(location.pathname) ? "blog" : /\/resorts\//.test(location.pathname) ? "resort"
        : /(planner|christmas)\.html$/.test(location.pathname) ? "planner" : document.getElementById("map") ? "home" : "page");
      window.Stay22.params = { aid: c.aid, campaign: "snowscope_spark_" + String(kind).replace(/[^a-z0-9_]/gi, "").slice(0, 20), excludes: [], deepStruct: [] };
      // "Nova" (intent-triggered background tab): web_config.json stay22_script.nova (default false); when true the exact
      // parameters of the Stay22 Hub snippet are merged from stay22_script.nova_params (docs/ADS.md "Stay22 Spark / Nova")
      const sc = S.cfg.stay22_script || {};
      if (sc.nova === true && sc.nova_params && typeof sc.nova_params === "object") Object.assign(window.Stay22.params, sc.nova_params);
      const s = document.createElement("script");
      s.async = true; s.src = "https://scripts.stay22.com/letmeallez.js";
      document.head.appendChild(s);
    },
  };

  // ------------------------------------------------------------------ partner consent (owner 2026-11-17: Stay22 loaded
  // for < 10 % of visitors). In Europe the Stay22 map / script waited for Google's consent message (TCF), which is not
  // served on this site (AdSense not approved) -> European visitors never loaded Stay22. Own prompt, only when no TCF
  // tool answers: equal "Allow" / "No thanks" buttons, choice kept in this browser (localStorage ss_pc = {v, t}),
  // asked again 30 days after a "No", changeable any time ("Cookie choices" link -> SS.partnerChoices()).
  // Scope: the travel partner (Stay22) only; Google ads / analytics keep Consent Mode as before.
  const PC = {
    get() { const v = store.get("ss_pc"); return v && (v.v === "y" || v.v === "n") ? v : null; },
    granted() { const v = this.get(); return !!(v && v.v === "y"); },
    set(yes, via) {
      store.set("ss_pc", { v: yes ? "y" : "n", t: Date.now() });
      hit("/ad/stay22/consent/" + (yes ? "allow" : "deny") + "/" + (via || "card"), "stay22");
      document.dispatchEvent(new CustomEvent("ss:pconsent", { detail: { yes } }));
      if (yes) { LMA.waiting = false; LMA.start(); }
    },
    ask() {                                            // a Stay22 surface exists, no TCF tool, Europe, no recent answer
      const v = this.get();
      if (v && (v.v === "y" || Date.now() - v.t < 30 * 864e5)) return;
      const c = S.cfg && S.cfg.stay22;
      if (!c || !c.aid || S.noAds || NOADS || !LMA.europe() || document.getElementById("pcCard") || typeof window.__tcfapi === "function") return;
      if (!document.getElementById("pcCss")) {
        const st = document.createElement("style");
        st.id = "pcCss";
        st.textContent = ".pccard{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9000;" +
          "width:min(520px,calc(100vw - 24px));box-sizing:border-box;background:var(--surface,#fff);color:var(--ink,#0B1220);border:1px solid var(--outline,#D3DAE3);" +
          "border-radius:20px;box-shadow:0 12px 40px rgba(11,18,32,.22);padding:16px 16px 12px;font:inherit;animation:pcup .35s ease-out}" +
          "@keyframes pcup{from{transform:translate(-50%,24px);opacity:0}to{transform:translate(-50%,0);opacity:1}}" +
          ".pccard .pcin{display:flex;gap:12px;align-items:flex-start}.pccard .pci{font-size:30px;color:var(--accent,#1463F3)}" +
          ".pccard b{display:block;font-size:17px;margin:2px 0 4px}.pccard p{margin:0;font-size:14px;line-height:1.4;color:var(--ink2,#364152)}" +
          ".pccard .pcbtn{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.pccard .pcbtn .btn{justify-content:center;min-height:44px;font-weight:700}" +
          ".pccard .pcmore{display:inline-block;margin-top:8px;font-size:12px;color:var(--ink3,#5A6577)}";
        document.head.appendChild(st);
      }
      const el = document.createElement("div");
      el.id = "pcCard"; el.className = "pccard"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Partner cookies");
      el.innerHTML = '<div class="pcin"><span class="ms pci">hotel</span><div class="pctx"><b>See hotel prices near the slopes?</b>' +
        "<p>SnowScope is free. Our travel partner Stay22 shows live prices for places to stay and uses cookies to do it.</p></div></div>" +
        '<div class="pcbtn"><button class="btn ink" data-pc="y">Allow</button><button class="btn ink" data-pc="n">No thanks</button></div>' +
        '<a class="pcmore" href="' + ROOT + 'privacy/">Privacy</a>';
      el.addEventListener("click", (e) => { const b = e.target.closest("[data-pc]"); if (!b) return; this.set(b.dataset.pc === "y", "card"); el.remove(); });
      document.body.appendChild(el);
      hit("/ad/stay22/consent/ask", "stay22");
    },
    // ask once the page has settled: 1.5 s after start (owner 2026-11-19, was 2.5 s; a TCF tool that appears later
    // takes the card down and wins, see LMA.start)
    later() { setTimeout(() => this.ask(), this.delay()); },
    delay() { try { return Math.max(0, 1500 - performance.now()); } catch { return 1500; } },     // ~1.5 s after the page opened
  };
  function partnerChoices() { store.set("ss_pc", null); const c = document.getElementById("pcCard"); if (c) c.remove(); PC.ask(); }

  // may a Stay22 iframe load now? outside Europe yes; in Europe only with Google's consent message saying yes
  // (purpose 1); without an answer the page shows a "load the map" button (an explicit click loads it)
  function stayConsent() {
    return new Promise((ok) => {
      if (!LMA.europe()) { ok(true); return; }
      const own = PC.get();
      if (own) { ok(own.v === "y"); return; }
      let done = false, tries = 0;
      const fin = (v) => { if (!done) { done = true; ok(v); } };
      const poll = () => {
        if (typeof window.__tcfapi === "function") {
          window.__tcfapi("addEventListener", 2, (tc, good) => {
            if (!good || !tc) return;
            if (tc.eventStatus !== "tcloaded" && tc.eventStatus !== "useractioncomplete") return;
            fin(tc.gdprApplies === false || !!(tc.purpose && tc.purpose.consents && tc.purpose.consents[1]));
          });
          setTimeout(() => fin(false), 3000);
        } else if (++tries < 6) setTimeout(poll, 400);
        else fin(false);
      };
      poll();
    });
  }

  // consent given later (the visitor answers the Google consent message after the page opened) -> cb() once
  function stayConsentWatch(cb) {
    let done = false, tries = 0;
    const go = () => { if (!done) { done = true; cb(); } };
    document.addEventListener("ss:pconsent", (e) => { if (e.detail && e.detail.yes) go(); });
    const hook = () => {
      if (typeof window.__tcfapi !== "function") { if (++tries < 40) setTimeout(hook, 1500); return; }
      window.__tcfapi("addEventListener", 2, (tc, good) => {
        if (!good || !tc || (tc.eventStatus !== "tcloaded" && tc.eventStatus !== "useractioncomplete")) return;
        if (tc.gdprApplies === false || (tc.purpose && tc.purpose.consents && tc.purpose.consents[1])) go();
      });
    };
    hook();
  }

  // ------------------------------------------------------------------ modals
  function modal(html, { onClose } = {}) {
    const sc = document.createElement("div");
    sc.className = "scrim";
    sc.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + "</div>";
    const close = () => { sc.remove(); document.removeEventListener("keydown", key); if (onClose) onClose(); };
    const key = (e) => { if (e.key === "Escape") close(); };
    sc.addEventListener("click", (e) => { if (e.target === sc || e.target.closest("[data-close]")) close(); });
    document.addEventListener("keydown", key);
    document.body.appendChild(sc);
    const f = sc.querySelector("input,button:not(.x)"); if (f) setTimeout(() => f.focus(), 30);
    return { el: sc, close };
  }
  const head = (t) => '<div class="hd"><h2>' + t + '</h2><button class="x" data-close aria-label="Close"><span class="ms">close</span></button></div>';

  // Regional Pro (owner 2026-11-03): the Morocco lifetime covers the High Atlas only (engine/domains.py ATLAS box).
  const SCOPE_BOX = { ATLAS: [-10.5, 29.0, -1.5, 36.0] };
  /** Pro at this place ({lat, lng|lon}); everywhere for subscriptions / comp / gating off. */
  // Freemium (owner 2026-11-03, docs/TIERS.md): the website is free for everyone (ads + Stay22 + partners); the old Pro
  // locks and the web checkout come back only with web_config "web_pro_enabled": true (Paddle code kept dormant).
  const webPro = () => !!(S.cfg && S.cfg.web_pro_enabled === true);
  // owner 2026-11-18: sell Pro (monthly / season) on the website without locking anything on it
  const webSell = () => !!(S.cfg && S.cfg.web_sell_enabled === true);
  function proHere(c) {
    if (!webPro()) return true;
    if (!S.pro) return false;
    if (!S.scope) return true;
    const lat = c && +c.lat, lon = c && +(c.lng != null ? c.lng : c.lon);
    if (!c || !isFinite(lat) || !isFinite(lon)) return false;
    return S.scope.some((k) => { const b = SCOPE_BOX[k]; return !!b && lon >= b[0] && lat >= b[1] && lon <= b[2] && lat <= b[3]; });
  }
  /** Pro for a domain / region code ("ATLAS", "ALPS", ...). */
  const proIn = (code) => !webPro() || !!S.pro && (!S.scope || S.scope.includes(String(code || "").toUpperCase()));

  // ------------------------------------------------------------------ Pro split (owner 2026-11-18, docs/TIERS.md)
  // web_config "tiers_mode": "pro" (default "freemium") = the free window is today -2 .. today +2; Pro = every forecast
  // day, the 72 h / 7-day totals and meteogram, the full powder ranking, more powder alerts, any trip date. The static
  // day files cannot be gated by the server, so the site locks them here. Season vs past winters stays free on the
  // website (adUnlock hook for the future rewarded AdSense) and is Pro in the apps (html[data-native]).
  const tiersMode = () => String((S.cfg && S.cfg.tiers_mode) || "freemium");
  const proSplit = () => tiersMode() === "pro";
  const isNative = () => !!document.documentElement.dataset.native;
  /** Inside one of the apps: the iOS shell (html[data-native]) or an Android app web view (html.app, ?app=1). */
  const inApp = () => isNative() || document.documentElement.classList.contains("app");
  const nativePro = () => { try { return isNative() && localStorage.getItem("ss_native_pro") === "1"; } catch { return false; } };
  const isPro = () => !!S.pro || nativePro();
  const FREE_BACK = 2, FREE_AHEAD = 2;
  /** TODO (rewarded AdSense, once AdSense is approved): show a rewarded ad and resolve true when it was watched. */
  function adUnlock(what) { void what; return true; }
  /** true when this Pro feature is locked for the visitor (mode pro, not Pro). */
  function locked(feature) {
    if (!proSplit() || isPro()) return false;
    if (feature === "history" && !isNative()) return !adUnlock("history");    // website: free (later: after an ad)
    return true;
  }
  const dayNum = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  /** a map / resort day outside today -2 .. today +2 (both YYYY-MM-DD) that the visitor cannot open. */
  function dayLocked(d, today) {
    if (!d || !today || !locked("forecast_plus")) return false;
    const k = dayNum(d) - dayNum(today);
    return k < -FREE_BACK || k > FREE_AHEAD;
  }
  const PT = (s) => (window.I18N ? I18N.t(s) : s);
  const PTU = (s, ...v) => (window.I18N && I18N.tu ? I18N.tu(s, ...v) : v.reduce((r, x, i) => r.replace("{" + "ab"[i] + "}", x), s));
  const SELL_TITLE = {
    forecast_plus: "See the whole week with Pro", ranking_full: "See the full powder ranking with Pro",
    alerts_plus: "More powder alerts with Pro", planner_plus: "Plan any date with Pro",
    history: "Compare this season with past winters with Pro",
  };
  const DEF_PRICE = { pro_yearly: "€29.99", pro_monthly: "€4.99" };
  let sellOpen = false;
  const seen = { get() { try { return !!sessionStorage.getItem("ss_sell_seen"); } catch { return false; } },
                 set() { try { sessionStorage.setItem("ss_sell_seen", "1"); } catch { /* private */ } } };
  /** The Pro sales sheet. feature: forecast_plus | ranking_full | alerts_plus | planner_plus | history | "";
      o: {title, line, src} (src = beacon tag: day, card, ranking, alerts, planner, nudge_visit, nudge_snow, ...). */
  function proSell(feature, o = {}) {
    if (sellOpen) return null;
    const src = String(o.src || feature || "pro").replace(/[^a-z0-9_]/gi, "").slice(0, 24) || "pro";
    const native = isNative();
    if (native && window.SSNative && typeof SSNative.paywall === "function") {
      seen.set();
      hit("/pro/sell/" + src + "/show", "web");
      return SSNative.paywall({ feature, title: PT(o.title || SELL_TITLE[feature] || "SnowScope Pro"), line: o.line ? PT(o.line) : "", src });
    }
    const pay = !native && !!(window.SSPay && SSPay.enabled());
    const bullets = ["Every day of the forecast, not just the next 2", "72-hour and 7-day snow totals, hour by hour",
      "The full powder ranking and unlimited powder alerts",
      native ? "Season against past winters, and no ads" : "No ads, here and in the app (same account)"];
    const live = pay || native;
    const plan = (k, name, sub, best) => (live ? '<button type="button" class="psell-plan' + (best ? " best" : "") + '" data-plan="' + k + '">' : '<div class="psell-plan' + (best ? " best" : "") + '">') +
      (best ? '<span class="tag">' + esc(PT("Best value")) + "</span>" : "") + "<b>" + esc(PT(name)) + '</b><span class="pr" data-noi18n data-price-of="' + k + '">' + esc(DEF_PRICE[k]) + "</span><small>" + esc(PT(sub)) + "</small>" + (live ? "</button>" : "</div>");
    const acts = live
      ? '<button type="button" class="btn ski big full" data-plan="pro_yearly"><span class="ms f">workspace_premium</span>' + esc(PT("Get the season pass")) + "</button>" +
        '<button type="button" class="btn ghost big full" style="margin-top:8px" data-plan="pro_monthly">' + esc(PT("Monthly")) + "</button>"
      : '<a class="btn ski big full" data-plan="app" href="' + esc(appUrl("pro_" + src)) + '"><span class="ms f">downhill_skiing</span>' + esc(PT("Get Pro in the app")) + "</a>";
    const scoped = !!(S.pro && S.scope);
    let clicked = false;
    const m = modal(head('<span class="pro"><span class="ms f">workspace_premium</span>PRO</span>') +
      '<div class="psell"><p class="psell-h">' + esc(PT(o.title || SELL_TITLE[feature] || "Get SnowScope Pro")) + "</p>" +
      (o.line ? '<p class="psell-ctx">' + esc(o.line) + "</p>" : "") +
      (scoped ? '<p class="psell-ctx">' + esc(PT("Your Pro covers the High Atlas. Get Pro everywhere")) + "</p>" : "") +
      '<ul class="psell-b">' + bullets.map((b) => '<li><span class="ms f">check_circle</span>' + esc(PT(b)) + "</li>").join("") + "</ul>" +
      '<div class="psell-plans">' + plan("pro_yearly", "Season pass", "for the whole season (1 year)", true) + plan("pro_monthly", "Monthly", "a month, cancel anytime", false) + "</div>" +
      acts + '<button type="button" class="linkbtn psell-no" data-close>' + esc(PT("Not now")) + "</button>" +
      (!native && fbEnabled() && !S.user ? '<button type="button" class="linkbtn psell-in" data-signin>' + esc(PT("Already Pro? Sign in")) + "</button>" : "") +
      "</div>", { onClose: () => { sellOpen = false; if (!clicked) hit("/pro/sell/" + src + "/close", "web"); } });
    sellOpen = true;
    seen.set();
    hit("/pro/sell/" + src + "/show", "web");
    if (window.gtag) try { gtag("event", "pro_sell_show", { placement: src }); } catch { /* ignore */ }
    if (pay && SSPay.locate) SSPay.locate(null).then((r) => {   // Paddle's localized prices when it answers
      m.el.querySelectorAll("[data-price-of]").forEach((el) => { const v = r && r.prices && r.prices[el.dataset.priceOf]; if (v) el.textContent = v; });
    }).catch(() => {});
    m.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-signin]")) { clicked = true; m.close(); signInModal(); return; }
      const b = e.target.closest("[data-plan]");
      if (!b) return;
      const k = b.dataset.plan;
      clicked = true;
      hit("/pro/sell/" + src + "/click_" + (k === "pro_yearly" ? "season" : k === "pro_monthly" ? "monthly" : "app"), "web");
      if (window.gtag) try { gtag("event", "pro_sell_click", { placement: src, plan: k }); } catch { /* ignore */ }
      if (k === "app") return;                              // the link opens the app / store
      e.preventDefault();
      m.close();
      if (native) { if (window.SSNative && SSNative.paywall) SSNative.paywall(); return; }   // App Store 3.1.1: StoreKit only
      SSPay.open(k);
    });
    return m;
  }

  // smart Pro popup (owner 2026-11-18): never on the first visit, never twice in a session, at most once per 3 days per
  // browser, never for Pro, never on account / pricing / legal pages. Moments: (a) 2nd+ visit after ~40 s of use;
  // (b) a resort whose days beyond today +2 bring big new snow; (c) a tap on a locked day / card (proSell directly).
  const NUDGE_GAP = 3 * 864e5, NUDGE_AFTER_S = 40;
  const NO_NUDGE = /(^|\/)(account|pricing|refund|privacy|terms|legal|sources|contact|welcome|about|editorial|jobs)(\.html|\/|$)/;
  const visits = (() => {   // this browser's visit number (a visit = a browser session)
    let n = 0;
    try {
      n = +localStorage.getItem("ss_visits") || 0;
      if (!sessionStorage.getItem("ss_visit")) { n += 1; localStorage.setItem("ss_visits", String(n)); sessionStorage.setItem("ss_visit", "1"); }
    } catch { n = 0; }
    return n;
  })();
  function nudgeOk() {
    if (!proSplit() || isPro() || sellOpen || seen.get() || visits < 2 || NOADS) return false;
    if (NO_NUDGE.test(location.pathname) || /^(account|pricing|refund|legal)$/.test((document.body && document.body.dataset.page) || "")) return false;
    if (document.querySelector(".scrim")) return false;                 // another sheet is open: not now
    let last = 0; try { last = +localStorage.getItem("ss_nudge_at") || 0; } catch { return false; }
    return Date.now() - last >= NUDGE_GAP;
  }
  /** o: {kind: "visit"|"snow", name, cm (week total, cm)} -> true when the popup was shown */
  function proNudge(o = {}) {
    if (!nudgeOk()) return false;
    try { localStorage.setItem("ss_nudge_at", String(Date.now())); } catch { return false; }
    const snow = o.kind === "snow" && o.name && o.cm;
    proSell("forecast_plus", snow
      ? { src: "nudge_snow", title: PTU("{a} gets {b} this week", o.name, U.depth(Math.round(o.cm))),
          line: PT("You see the first 2 days; Pro shows the whole week.") }
      : { src: "nudge_visit", title: "Know when the snow comes, the whole week ahead",
          line: PT("Free shows today and the next 2 days. Pro shows the whole week, the 72-hour and 7-day totals and the full powder ranking.") });
    return true;
  }
  let activeS = 0;
  setInterval(() => {                    // (a) seconds of visible use of this page
    if (document.visibilityState !== "visible" || !S.started || !proSplit()) return;
    activeS += 5;
    if (activeS >= NUDGE_AFTER_S && activeS % 20 === 0) proNudge({ kind: "visit" });
  }, 5000);

  function upsell(what) {
    if (isNative() && window.SSNative && typeof SSNative.paywall === "function") {
      return SSNative.paywall({ line: what || "", src: "upsell" });
    }
    if (proSplit()) return proSell("", { line: what || "", src: "upsell" });   // mode pro: one sales sheet everywhere
    const scoped = !!(S.pro && S.scope);
    const m = modal(head('<span class="pro"><span class="ms f">lock</span>PRO</span>') +
      '<p style="font-size:17px;font-weight:620;margin:6px 0 4px">' + esc(what || "This is a Pro feature") + "</p>" +
      (scoped ? '<p style="margin:0 0 10px"><b>Your Pro covers the High Atlas. Get Pro everywhere</b> (Alps, Pyrenees, North America…) with the monthly plan or the season pass.</p>' : "") +
      (!webPro() ? '<p style="color:var(--ink2);margin:0 0 14px">' + (platform() === "ios"
        ? "Everything on the website is free. In the iPhone app, SnowScope Pro adds every forecast day, the full powder ranking, unlimited powder alerts and no ads."
        : "Everything on the website is free. SnowScope Pro names every peak around you in the Android app, creates 3D videos and removes the ads, here and in the app: €4.99 a month or €29.99 for the whole season (1 year).") + "</p>" : "") +
      (!webPro() ? "" : '<p style="color:var(--ink2);margin:0 0 14px">SnowScope Pro adds the sharper snow map, 15 days instead of 5, new snow, wind, freezing level, satellite snow and the 7-day resort forecast, without ads. Get it in the Android app, then sign in here with the same account.</p>') +
      (window.SSPay && SSPay.enabled() ? '<button class="btn ski big full" data-buy-pro><span class="ms f">workspace_premium</span>Get Pro</button>' +
        '<a class="btn ghost big full" style="margin-top:8px" href="' + esc(appUrl("upsell")) + '"><span class="ms f">downhill_skiing</span>Get the app</a>'
        : '<a class="btn ski big full" href="' + esc(appUrl("upsell")) + '"><span class="ms f">downhill_skiing</span>Get Pro in the app</a>') +
      (fbEnabled() && !S.user ? '<button class="btn ghost big full" style="margin-top:8px" data-signin>Already Pro? Sign in</button>' : "") +
      (S.user && S.state === "no_account" ? '<p class="msg">Open the app once and sign in with this account, then come back.</p>' : "") +
      (S.user && S.state === "api_down" ? '<p class="msg">Pro data is updating, try again in a minute.</p>' : ""));
    m.el.addEventListener("click", (e) => { if (e.target.closest("[data-signin]")) { m.close(); signInModal(); } });
  }

  async function signInModal(mode = "in") {
    if (!fbEnabled()) return;
    if (!S.fb) { await ensureAuth(); if (!S.fb) return; }
    const m = modal(head(mode === "up" ? "Create your account" : "Sign in") +
      '<p style="color:var(--ink2);margin:2px 0 12px">One SnowScope account for the app and the website.</p>' +
      '<button class="btn ghost big full" data-g><img alt="" width="18" height="18" src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg">Continue with Google</button>' +
      '<div class="or">or with e-mail</div><form novalidate>' +
      (mode === "up" ? '<label class="field"><span>Name (optional)</span><input name="name" autocomplete="name" maxlength="60"></label>' : "") +
      '<label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" required></label>' +
      '<label class="field"><span>Password</span><input name="pw" type="password" minlength="8" autocomplete="' + (mode === "up" ? "new-password" : "current-password") + '" required></label>' +
      '<div class="msg" hidden></div>' +
      '<button class="btn ink big full" type="submit">' + (mode === "up" ? "Create account" : "Sign in") + "</button></form>" +
      '<div style="display:flex;justify-content:space-between;margin-top:10px">' +
      (mode === "up" ? '<button class="linkbtn" data-mode="in">I have an account</button>'
                     : '<button class="linkbtn" data-reset>Forgot password?</button><button class="linkbtn" data-mode="up">Create an account</button>') + "</div>");
    const msg = m.el.querySelector(".msg"), form = m.el.querySelector("form");
    const show = (t, cls = "err") => { msg.hidden = !t; msg.className = "msg " + cls; msg.textContent = t; };
    m.el.addEventListener("click", async (e) => {
      if (e.target.closest("[data-g]")) {
        try { await Auth.google(); m.close(); } catch (er) { show(errText(er)); }
      } else if (e.target.closest("[data-mode]")) { m.close(); signInModal(e.target.closest("[data-mode]").dataset.mode); }
      else if (e.target.closest("[data-reset]")) {
        const em = form.email.value.trim();
        if (!em) { show("Type your e-mail first."); return; }
        try { await Auth.reset(em); show("If an account exists, a reset link is on its way to " + em + ".", "ok"); } catch (er) { show(errText(er)); }
      }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const em = form.email.value.trim(), pw = form.pw.value;
      if (!em || pw.length < (mode === "up" ? 8 : 1)) { show(mode === "up" ? "E-mail and a password of at least 8 characters, please." : "E-mail and password, please."); return; }
      form.querySelector("[type=submit]").disabled = true;
      try {
        if (mode === "up") { await Auth.signUp(em, pw, form.name.value.trim()); m.close(); location.href = ROOT + "account.html#verify"; }
        else { await Auth.signIn(em, pw); m.close(); }
      } catch (er) { show(errText(er)); form.querySelector("[type=submit]").disabled = false; }
    });
  }

  // header account widget (#acct)
  function renderAcct() {
    const box = $("acct");
    if (!box) return;
    let h = "";
    if (S.user) {
      const n = (S.user.displayName || S.user.email || "?").trim();
      h = '<a class="avatar" href="' + ROOT + 'account.html" title="Your account" aria-label="Your account">' + esc(n[0].toUpperCase()) + "</a>";
      if (S.pro) h = '<span class="pro hide-s"><span class="ms f">workspace_premium</span>PRO</span>' + h;
    } else if (fbEnabled()) h = '<button class="btn ghost" data-signin>Sign in</button>';
    if (!inApp()) h += '<a class="btn ink hide-s" data-app-link="header" href="' + esc(appUrl("header")) + '">Get the app</a>';
    // ski trip planner (owner 2026-11-19): a clear button on every page, before the account buttons
    if (!/planner\.html$/.test(location.pathname)) h = '<a class="btn plantrip" href="' + ROOT + 'planner.html" aria-label="Plan ski trip" title="Plan ski trip"><span class="ms f">downhill_skiing</span><span class="t">Plan ski trip</span><span class="ts">Plan</span></a>' + h;
    box.innerHTML = h;
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-signin]") && !e.target.closest(".sheet")) signInModal();
    if (e.target.closest("[data-ad-choices]")) { e.preventDefault(); Ads.choices(); }
    const lb = e.target.closest("[data-lang]"); if (lb && window.I18N) I18N.menu(lb);
    if (e.target.closest("[data-find-open]")) { const f = document.querySelector(".find"); f.classList.add("show"); f.querySelector("input").focus(); }
  });

  // ------------------------------------------------------------------ resort search (header)
  let RES = null;
  async function resorts() {
    if (!RES) RES = getJSON(ROOT + "snow/resorts.json?v=" + Math.floor(Date.now() / 36e5)).then((j) => {
      const F = j.fields;
      return { dates: j.dates, rows: j.rows.map((r) => Object.fromEntries(F.map((k, i) => [k, r[i]]))) };
    });
    return RES;
  }
  // mountain towns worldwide (tools/build_places.py, GeoNames CC BY 4.0): [name, alt ('|'), cc, admin1, lat, lon, ele, pop]
  let PLC = null;
  function places() {
    if (!PLC) PLC = getJSON(ROOT + "snow/places.json?v=1").then((j) => j.rows).catch(() => []);
    return PLC;
  }
  const CN = (() => { try { const d = new Intl.DisplayNames([(window.I18N && I18N.lang) || "en"], { type: "region" }); return (c) => { try { return d.of(c); } catch { return c; } }; } catch { return (c) => c; } })();
  function setupFind() {
    const box = document.querySelector(".find");
    if (!box) return;
    const inp = box.querySelector("input"), ul = box.querySelector("ul");
    const norm = (s) => String(s || "").replace(/ß/g, "ss").replace(/[øØ]/g, "o").replace(/[œŒ]/g, "oe").replace(/[æÆ]/g, "ae").replace(/[łŁ]/g, "l")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const umlautAlt = (s) => {
      const t = String(s || "");
      const u = t.replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe").replace(/[üÜ]/g, "ue");
      return u === t ? "" : norm(u);
    };
    const deAscii = (s) => norm(s).replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");
    let sel = -1, items = [];
    const href = (it) => it.slug ? ROOT + "resorts/" + encodeURIComponent(it.slug) + ".html"
      : ROOT + "?p=" + it.lat + "," + it.lon + "&n=" + encodeURIComponent(it.name);
    const draw = () => {
      ul.hidden = !items.length;
      ul.innerHTML = items.map((r, i) => '<li><a class="' + (i === sel ? "on" : "") + '" href="' + href(r) + '" data-i="' + i + '"><span>' +
        (r.slug ? "" : '<span class="ms" aria-hidden="true" style="font-size:16px;vertical-align:-3px;margin-right:4px">location_on</span>') +
        esc(r.short || r.name) + "</span><small>" + esc(r.slug ? r.country : r.sub) + "</small></a></li>").join("");
    };
    const go = (it) => {
      items = []; draw(); inp.blur(); box.classList.remove("show");
      if (it.slug) { if (window.SSApp) window.SSApp.open(it.slug); else location.href = href(it); }
      else if (window.SSApp && window.SSApp.point) window.SSApp.point(it.lat, it.lon, it.name);
      else location.href = href(it);
    };
    ul.addEventListener("mousedown", (e) => { const a = e.target.closest("a"); if (a) { e.preventDefault(); go(items[+a.dataset.i]); } });
    inp.addEventListener("focus", () => { resorts(); places(); });
    // rank: -1 exact name, 0 the name starts with the query, 1 a word of it does, 2 it is inside, 3 another spelling matches
    const rank = (nm, alt, q) => { const n = norm(nm); if (n === q) return -1; if (n.startsWith(q)) return 0; if ((" " + n.replace(/[-'’(),]/g, " ")).includes(" " + q)) return 1;
      if (n.includes(q)) return 2; return alt && norm(alt).split("|").some((a) => a.startsWith(q) || a.includes(" " + q)) ? 3 : 9; };
    inp.addEventListener("input", async () => {
      const raw = inp.value.trim(), q = norm(raw);
      if (q.length < 2) { items = []; draw(); return; }
      const [{ rows }, pl] = await Promise.all([resorts(), places()]);
      if (norm(inp.value.trim()) !== q) return;              // typed on meanwhile
      const rs = rows.map((r) => {
        const sp = r.slug ? r.slug.replace(/_/g, " ") : "";
        const alt = [sp, sp ? deAscii(sp) : "", umlautAlt(r.name)].filter(Boolean).join("|");
        return [r, Math.min(rank(r.name, alt, q), rank(r.name, alt, deAscii(q)))];
      }).filter((x) => x[1] < 9)
        .sort((a, b) => a[1] - b[1] || (b[0].km || 0) - (a[0].km || 0)).slice(0, 5).map((x) => x[0]);
      const ps = [];
      for (const p of pl) { const k = rank(p[0], p[1], q); if (k < 9) ps.push([p, k]); }
      ps.sort((a, b) => a[1] - b[1] || b[0][7] - a[0][7]);    // rows are already by population
      const seen = new Set(rs.map((r) => norm(r.short || r.name)));
      const pi = ps.filter((x) => !seen.has(norm(x[0][0]))).slice(0, 8 - Math.min(rs.length, 4)).map(([p]) => ({
        name: p[0], lat: p[4], lon: p[5], sub: [p[3], CN(p[2])].filter(Boolean).join(", ") + (p[6] ? " · " + (window.U && U.elev ? U.elev(p[6]) : p[6] + " m") : "") }));
      // a town that ranks better than the resorts comes first (typing "Cusco" or "Kathmandu")
      const best = pi.length && ps[0][1] < (rs.length ? rank(rs[0].name, "", q) : 9);
      items = best ? [...pi.slice(0, 4), ...rs.slice(0, 4), ...pi.slice(4)].slice(0, 8) : [...rs.slice(0, 4), ...pi].slice(0, 8);
      sel = -1; draw();
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === "Enter" && items.length) { go(items[Math.max(0, sel)]); }
      else if (e.key === "Escape") { items = []; draw(); box.classList.remove("show"); }
    });
    inp.addEventListener("blur", () => setTimeout(() => { items = []; draw(); box.classList.remove("show"); }, 200));
  }

  // ------------------------------------------------------------------ map library (Mapbox with the owner token, else MapLibre)
  function loadScript(src) { return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); }); }
  function loadCss(href) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l); }
  async function mapLib() {       // MapLibre + free OpenFreeMap styles (no key, no per-load cost)
    loadCss("https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css");
    await loadScript("https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js");
    // Arabic / Hebrew labels (Casablanca, Rabat... on the basemap, Arabic station / resort names): MapLibre shapes
    // right-to-left text only with the RTL plugin (0.2.3: the classic worker build MapLibre 4 can importScripts; 0.3.0 is an ES module and fails); lazy = loaded the first time such a label is on screen
    try {
      const ml = window.maplibregl;
      if (ml && ml.setRTLTextPlugin && (!ml.getRTLTextPluginStatus || ml.getRTLTextPluginStatus() === "unavailable")) {
        const p = ml.setRTLTextPlugin("https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js", true);
        if (p && p.catch) p.catch(() => {});
      }
    } catch { /* already set / old browser: labels stay as before */ }
    return { lib: window.maplibregl, style: "https://tiles.openfreemap.org/styles/liberty", mapbox: false };
  }


  // ------------------------------------------------------------------ start
  // ------------------------------------------------------------------ analytics: GA4 with Consent Mode v2 + own counter
  const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(navigator.userAgent);
  const EEA = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL",
    "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH"];
  function analytics() {
    const id = ((S.cfg && S.cfg.analytics) || {}).ga4_id;
    if (!id || !/^G-[A-Z0-9]{6,12}$/.test(id) || BOT) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // denied by default in Europe until Google's consent message (AdSense Privacy & messaging) updates it
    gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", region: EEA, wait_for_update: 500 });
    gtag("consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" });
    gtag("js", new Date());
    gtag("config", id, { send_page_view: false });
    const sc = document.createElement("script"); sc.async = true; sc.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
    document.head.appendChild(sc);
  }
  function track(name, params) { if (window.gtag && !BOT) try { gtag("event", name, params || {}); } catch { /* ignore */ } }
  let lastPath = null;
  // in-app browsers (Facebook, Instagram, Messenger, TikTok...): they often send no referrer, and Facebook PRELOADS
  // links in a hidden webview before (or without) the tap: views are counted only once the page is really seen
  const IAB = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|musical_ly|BytedanceWebview|Line\//i.test(navigator.userAgent || "");
  const UTM_HOST = {
    ig: "instagram.com", instagram: "instagram.com", reels: "instagram.com",
    fb: "facebook.com", facebook: "facebook.com",
    tt: "tiktok.com", tiktok: "tiktok.com",
    yt: "youtube.com", youtube: "youtube.com",
    reddit: "reddit.com", x: "x.com", twitter: "x.com",
    wa: "whatsapp.com", whatsapp: "whatsapp.com",
    threads: "threads.net", bsky: "bsky.app", bluesky: "bsky.app",
    email: "email.newsletter", newsletter: "email.newsletter",
  };
  function utmHost() {
    try {
      const q = new URLSearchParams(location.search);
      const raw = (q.get("utm_source") || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
      if (raw && raw !== "site") {
        let med = (q.get("utm_medium") || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 16);
        let src = raw;
        const m = /^(ig|instagram|fb|facebook|tt|tiktok|yt|youtube)[_-]([a-z0-9-]+)$/.exec(raw);
        if (m) { src = m[1]; if (!med) med = m[2].slice(0, 16); }
        const host = UTM_HOST[src] || (src.includes(".") ? src : src + ".utm");
        return med && !host.startsWith(med + ".") && host !== "email.newsletter" ? med + "." + host : host;
      }
      if (q.has("igsh") || q.has("igshid")) return "instagram.com";
      if (q.has("fbclid")) return "facebook.com";
      if (q.has("ttclid")) return "tiktok.com";
      if (q.has("gclid")) return "google.com";
    } catch { /* odd query */ }
    return "";
  }
  function refHost() {
    const u = utmHost();
    if (u) return u;
    try { if (document.referrer) return new URL(document.referrer).hostname; } catch { /* odd referrer */ }
    const ua = navigator.userAgent || "";
    return /Instagram/i.test(ua) ? "instagram.com" : /FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua) ? "facebook.com" : /musical_ly|Bytedance/i.test(ua) ? "tiktok.com" : "";
  }
  // returning browser (no id): only the date of this browser's first visit is kept; ret=1 when it is before today
  function retFlag() {
    const today = new Date().toISOString().slice(0, 10);
    const first = store.get("ss_first");
    if (typeof first === "string" && /^\d{4}-\d{2}-\d{2}$/.test(first)) return first < today ? 1 : 0;
    store.set("ss_first", today);
    return store.get("ss_first") === today ? 0 : null;     // storage blocked: unknown
  }
  let RET;
  // the owner's own browsers are not visitors (2026-11-28): open snowscope.app/?me=1 once in a browser; every beacon
  // from it then carries me=1 (the API drops it) and GA4 page views are skipped
  const ME = (() => { try { if (/[?&]me=1(&|$)/.test(location.search)) store.set("ss_me", 1); return store.get("ss_me") ? 1 : undefined; } catch { return undefined; } })();
  function beacon(path, ref, src) {
    if (BOT || !S.api || !navigator.sendBeacon) return;
    if (RET === undefined) RET = retFlag();
    try {
      navigator.sendBeacon(base("/v1/hit") + "/v1/hit", new Blob([JSON.stringify({ path: String(path).slice(0, 200), ref: ref || "", src: src || "web",
        lang: (window.I18N && I18N.lang) || "", ret: RET, me: ME })], { type: "text/plain" }));
    } catch { /* ignore */ }
  }
  function pageView(path) {
    path = path || location.pathname + location.search;
    if (BOT || path === lastPath) return;
    if (document.visibilityState === "hidden" || document.prerendering) {   // preloaded / prerendered: count when shown
      const once = () => { if (document.visibilityState === "visible" && !document.prerendering) { document.removeEventListener("visibilitychange", once); document.removeEventListener("prerenderingchange", once); pageView(path); } };
      document.addEventListener("visibilitychange", once); document.addEventListener("prerenderingchange", once);
      return;
    }
    lastPath = path;
    if (window.gtag && !ME) gtag("event", "page_view", { page_location: location.origin + path, page_path: path, page_title: document.title });
    beacon(path, refHost(), "web");                   // first-party counter: no cookie, hashed + daily-rotating id
  }
  // first-party event beacon (same counter as page views, src "stay22"): /ad/stay22/<placement>/<load|view|click|tap>
  // (docs/WEB.md "Stay22 viewability"); no cookie, no personal data
  const HITS = new Set();
  function hit(path, src, once) {
    if (BOT || !S.api || !navigator.sendBeacon) return;
    if (once) { if (HITS.has(once)) return; HITS.add(once); }
    beacon(path, "", src);
  }
  // time on screen (owner dashboard, 2026-11-16): visible seconds only, sent as /web/time {secs} each time the page is
  // hidden or closed; the server sums them per daily visitor key (no id, no cookie)
  let shownAt = document.visibilityState === "visible" ? Date.now() : 0;
  function flushTime() {
    if (!shownAt) return;
    const secs = Math.round((Date.now() - shownAt) / 1000);
    shownAt = 0;
    if (lastPath === null || secs < 1 || BOT || !S.api || !navigator.sendBeacon) return;
    try {
      navigator.sendBeacon(base("/v1/hit") + "/v1/hit", new Blob([JSON.stringify({ path: "/web/time", src: "web",
        secs: Math.min(secs, 14400), lang: (window.I18N && I18N.lang) || "", me: ME })], { type: "text/plain" }));
    } catch { /* ignore */ }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushTime(); else if (!shownAt) shownAt = Date.now();
  });
  addEventListener("pagehide", flushTime);
  // real person (2026-11-16): crawlers run the page but never touch it; the first tap / mouse move / wheel / key of
  // the page sends /web/human once, and only those visitors count as people on the owner dashboard.
  // Flush after loadConfig() if the visitor already interacted before S.api was known (fix 2026-11-29).
  const HUMAN_EV = ["pointerdown", "pointermove", "touchstart", "wheel", "keydown"];
  let HUMAN = false, humanSent = false;
  function sendHuman() {
    if (humanSent || !HUMAN || BOT || !S.api || !navigator.sendBeacon) return;
    humanSent = true;
    beacon("/web/human", "", "web");
  }
  function human(e) {
    if (e && e.isTrusted === false) return;
    HUMAN_EV.forEach((t) => removeEventListener(t, human, true));
    HUMAN = true;
    sendHuman();
    dispatchEvent(new Event("ss:human"));            // Stay22 cards wait for this (app.js bindStays)
  }
  if (!BOT) HUMAN_EV.forEach((t) => addEventListener(t, human, { capture: true, passive: true }));
  document.addEventListener("click", (e) => {            // "Cookie choices" link (any page)
    const a = e.target.closest("[data-pcchoices]");
    if (a) { e.preventDefault(); partnerChoices(); }
  });
  document.addEventListener("click", (e) => {            // track web-to-app CTA clicks (App Store vs Google Play vs desktop download)
    const a = e.target.closest && e.target.closest("[data-app-link]");
    if (a) {
      const p = platform(), camp = String(a.dataset.appLink || "web").replace(/[^a-z0-9_]/gi, "").slice(0, 32) || "web";
      track("app_click", { platform: p, placement: camp });
      hit("/r/" + (p === "ios" ? "appstore" : p === "android" ? "play" : "download") + "/cta_" + camp, "web");
    }
  }, true);
  document.addEventListener("click", (e) => {            // which Stay22 placement works (no personal data)
    const a = e.target.closest('a[href*="stay22.com"]');
    if (a) {
      const m = /campaign=([a-z0-9_]+)/.exec(a.href);
      track("book_click", { placement: m ? m[1] : "web" });
      const pl = a.dataset.s22 || (m ? m[1].replace(/^snowscope_web_?/, "").replace(/(map|allez)$/, "") : "") || "web";
      hit("/ad/stay22/" + pl + "/click", "stay22");
    }
  }, true);
  // icon font guard: until Material Symbols has loaded, its ligature names ("search", "layers") would show as text
  // (slow networks, font blocked): keep the glyph boxes empty instead (.ms is transparent until html.msok)
  try {
    const ok = () => document.documentElement.classList.add("msok");
    if (document.fonts && document.fonts.load) document.fonts.load('24px "Material Symbols Rounded"', "search").then((f) => { if (f && f.length) ok(); }, () => {});
    else ok();
    if (document.fonts && document.fonts.check && document.fonts.check('24px "Material Symbols Rounded"', "search")) ok();
  } catch { document.documentElement.classList.add("msok"); }
  async function start() {
    await loadConfig();
    sendHuman();
    const cf = ((S.cfg && S.cfg.analytics) || {}).cf_beacon_token;
    if (cf && /^[0-9a-f]{20,40}$/i.test(cf)) {          // Cloudflare Web Analytics: cookieless, no consent needed
      const b = document.createElement("script");
      b.defer = true; b.src = "https://static.cloudflareinsights.com/beacon.min.js";
      b.setAttribute("data-cf-beacon", JSON.stringify({ token: cf }));
      document.head.appendChild(b);
    }
    analytics();
    setupFind();
    // web payments (Paddle overlay checkout, paddle.js): only when the owner config has a client-side token
    if ((webPro() || webSell()) && S.cfg.paddle && S.cfg.paddle.client_token) loadScript(ROOT + "paddle.js").catch(() => {});
    document.querySelectorAll("[data-app-link]").forEach((a) => {
      if (inApp()) { a.hidden = true; return; }
      const camp = a.dataset.appLink || "web";
      a.href = appUrl(camp, "cta");
    });
    // a visitor who was Pro last time: wait (max 4 s) for the sign-in check before any ad loads
    const c = store.get("ss_ent");
    if (c && c.noAds) S.noAds = true;
    renderAcct();
    // Firebase loads only for visitors who signed in before (session restore), on the account page, or on "Sign in"
    const want = fbEnabled() && (store.get("ss_signed") || location.pathname.endsWith("/account.html"));
    const auth = want ? ensureAuth() : Promise.resolve(false);
    if (want) await Promise.race([auth, new Promise((r) => setTimeout(r, 4000))]);
    S.started = true;
    if (!S.user) { S.noAds = false; S.pro = false; }
    emit();
    pageView();
    if (!S.noAds) PC.later();
    planPromo();
    armAppGate();
    return S;
  }
  // ------------------------------------------------------------------ 60-second smart app download gate + mobile bar
  // Shows a big, platform-smart iOS / Android / Desktop QR popup after 60 s of active human browsing across the session.
  // Never shows inside the native apps, never to bots/crawlers, never on legal/account/download pages, and lets the
  // visitor continue using the website cleanly after a short reading pause (4 s), with a 24 h cooldown (7 d after install click).
  const AG_AFTER_S = 60, AG_PAUSE_S = 4, AG_COOLDOWN_MS = 24 * 3600 * 1000, AG_CLICKED_MS = 7 * 864e5;
  const AG_SKIP = /(^|\/)(download|account|pricing|refund|privacy|terms|legal|delete|sources|contact|welcome|studio|404)(\.html|\/|$)/i;
  const AG_FALLBACK_IOS = "6838321925", AG_FALLBACK_PLAY = "snowruler.app";
  const AG_COPY = {
    en: {
      badge_ios: "FREE · iPHONE APP", badge_android: "FREE · ANDROID APP", badge_desktop: "FREE · iPHONE & ANDROID",
      title_ios: "Continue in SnowScope for iPhone", title_android: "Continue in SnowScope for Android",
      title_desktop: "Take SnowScope to the slopes",
      title_resort: "Get live snow alerts for {r} on your phone",
      sub_ios: "Faster than mobile web — built for ski mornings and cold fingers.",
      sub_android: "Faster than mobile web — with offline tools the browser cannot run.",
      sub_desktop: "Scan with your phone camera to unlock alerts and live mountain tools.",
      p1_ios: "Morning powder push alerts for your favourite resorts",
      p2_ios: "Instant 3D snow map, freezing level & snow line",
      p3_ios: "Real vs. machine snow across 2,000+ ski resorts",
      p1_and: "Summit AI offline peak scanner — works in Airplane Mode",
      p2_and: "Morning powder push alerts for your favourite resorts",
      p3_and: "3D snow map, Ski Days tracker & real vs. machine snow",
      p1_dsk: "Morning powder push alerts straight to your phone",
      p2_dsk: "Live 3D snow map & real vs. machine snow breakdown",
      p3_dsk: "Free on iPhone & Android — 2,000+ ski resorts",
      cta_ios: "Download Free on App Store", cta_and: "Get Free on Google Play",
      scan: "Scan with your phone camera",
      wait: "Continue on website ({s}s)", cont: "Continue using website →",
      bar_t: "SnowScope App", bar_s: "Powder alerts & 3D snow map · Free", bar_b: "GET FREE",
    },
    fr: {
      badge_ios: "GRATUIT · APP iPHONE", badge_android: "GRATUIT · APP ANDROID", badge_desktop: "GRATUIT · iPHONE & ANDROID",
      title_ios: "Continuez sur l’app SnowScope iPhone", title_android: "Continuez sur l’app SnowScope Android",
      title_desktop: "Emportez SnowScope sur les pistes",
      title_resort: "Alertes poudreuse en direct pour {r} sur votre téléphone",
      sub_ios: "Plus rapide que le web mobile — pensé pour les matins de ski.",
      sub_android: "Plus rapide que le web — avec des outils hors-ligne exclusifs.",
      sub_desktop: "Scannez avec votre téléphone pour recevoir les alertes neige.",
      p1_ios: "Alertes push poudreuse chaque matin pour vos stations",
      p2_ios: "Carte neige 3D instantanée et limite pluie-neige",
      p3_ios: "Neige naturelle vs neige de culture sur 2 000+ stations",
      p1_and: "Summit AI : identifiez chaque sommet hors-ligne (mode avion)",
      p2_and: "Alertes push poudreuse chaque matin pour vos stations",
      p3_and: "Carte neige 3D, suivi Ski Days et neige naturelle vs canon",
      p1_dsk: "Alertes poudreuse chaque matin sur votre téléphone",
      p2_dsk: "Carte neige 3D et part neige naturelle vs neige de culture",
      p3_dsk: "Gratuit sur iPhone et Android — 2 000+ stations",
      cta_ios: "Télécharger sur l’App Store", cta_and: "Télécharger sur Google Play",
      scan: "Scannez avec l’appareil photo",
      wait: "Continuer sur le site ({s}s)", cont: "Continuer sur le site web →",
      bar_t: "App SnowScope", bar_s: "Alertes poudreuse & carte 3D · Gratuit", bar_b: "OUVRIR",
    },
    de: {
      badge_ios: "KOSTENLOS · iPHONE-APP", badge_android: "KOSTENLOS · ANDROID-APP", badge_desktop: "KOSTENLOS · iPHONE & ANDROID",
      title_ios: "Weiter in der SnowScope iPhone-App", title_android: "Weiter in der SnowScope Android-App",
      title_desktop: "SnowScope direkt auf deinem Handy",
      title_resort: "Live-Powder-Alarme für {r} auf deinem Handy",
      sub_ios: "Schneller als im Browser — gemacht für Skitage am Berg.",
      sub_android: "Schneller als im Browser — inklusive Offline-Gipfelfinder.",
      sub_desktop: "Mit der Handykamera scannen und morgens Powder-Alarme erhalten.",
      p1_ios: "Morgendliche Powder-Push-Alarme für deine Skigebiete",
      p2_ios: "Sofortige 3D-Schneekarte & Schneefallgrenze",
      p3_ios: "Naturschnee vs. Kunstschnee für 2.000+ Skigebiete",
      p1_and: "Summit AI Offline-Gipfelscanner — funktioniert im Flugmodus",
      p2_and: "Morgendliche Powder-Push-Alarme für deine Skigebiete",
      p3_and: "3D-Schneekarte, Skitage & Naturschnee vs. Kunstschnee",
      p1_dsk: "Morgendliche Powder-Push-Alarme direkt aufs Handy",
      p2_dsk: "3D-Schneekarte & Naturschnee vs. Kunstschnee live",
      p3_dsk: "Kostenlos für iPhone & Android — 2.000+ Skigebiete",
      cta_ios: "Gratis im App Store laden", cta_and: "Gratis bei Google Play",
      scan: "Mit der Handykamera scannen",
      wait: "Weiter auf der Website ({s}s)", cont: "Weiter auf der Website →",
      bar_t: "SnowScope App", bar_s: "Powder-Alarme & 3D-Karte · Gratis", bar_b: "LADEN",
    },
    it: {
      badge_ios: "GRATIS · APP iPHONE", badge_android: "GRATIS · APP ANDROID", badge_desktop: "GRATIS · iPHONE & ANDROID",
      title_ios: "Continua nell’app SnowScope per iPhone", title_android: "Continua nell’app SnowScope per Android",
      title_desktop: "Porta SnowScope con te sulle piste",
      title_resort: "Allerte neve fresca per {r} sul tuo telefono",
      sub_ios: "Più veloce del web mobile — pensata per le mattine sulla neve.",
      sub_android: "Più veloce del browser — con funzioni offline esclusive.",
      sub_desktop: "Inquadra col telefono per attivare allerte powder e mappa 3D.",
      p1_ios: "Notifiche push powder ogni mattina per le tue località",
      p2_ios: "Mappa neve 3D istantanea e quota neve",
      p3_ios: "Neve naturale vs artificiale in oltre 2.000 località",
      p1_and: "Summit AI: riconosci ogni cima offline in modalità aereo",
      p2_and: "Notifiche push powder ogni mattina per le tue località",
      p3_and: "Mappa neve 3D, Ski Days e neve naturale vs artificiale",
      p1_dsk: "Notifiche push powder ogni mattina sul telefono",
      p2_dsk: "Mappa neve 3D e neve naturale vs artificiale live",
      p3_dsk: "Gratis su iPhone e Android — oltre 2.000 località",
      cta_ios: "Scarica gratis su App Store", cta_and: "Scarica gratis su Google Play",
      scan: "Inquadra con la fotocamera",
      wait: "Continua sul sito ({s}s)", cont: "Continua sul sito web →",
      bar_t: "App SnowScope", bar_s: "Allerte powder e mappa 3D · Gratis", bar_b: "SCARICA",
    },
    es: {
      badge_ios: "GRATIS · APP iPHONE", badge_android: "GRATIS · APP ANDROID", badge_desktop: "GRATIS · iPHONE & ANDROID",
      title_ios: "Continúa en la app SnowScope para iPhone", title_android: "Continúa en la app SnowScope para Android",
      title_desktop: "Lleva SnowScope a las pistas en tu móvil",
      title_resort: "Alertas de nieve en directo para {r} en tu móvil",
      sub_ios: "Más rápida que la web móvil — hecha para días de esquí.",
      sub_android: "Más rápida que el navegador — con herramientas offline exclusivas.",
      sub_desktop: "Escanea con tu móvil para recibir alertas de nieve fresca.",
      p1_ios: "Alertas push de nieve polvo cada mañana en tus estaciones",
      p2_ios: "Mapa de nieve 3D al instante y cota de nieve",
      p3_ios: "Nieve natural vs artificial en más de 2.000 estaciones",
      p1_and: "Summit AI: identifica cada pico sin conexión (modo avión)",
      p2_and: "Alertas push de nieve polvo cada mañana en tus estaciones",
      p3_and: "Mapa 3D, días de esquí y nieve natural vs cañones",
      p1_dsk: "Alertas push de nieve fresca cada mañana en tu móvil",
      p2_dsk: "Mapa 3D y desglose de nieve natural vs artificial",
      p3_dsk: "Gratis en iPhone y Android — más de 2.000 estaciones",
      cta_ios: "Descargar gratis en App Store", cta_and: "Descargar gratis en Google Play",
      scan: "Escanea con la cámara de tu móvil",
      wait: "Seguir en la web ({s}s)", cont: "Seguir usando la web →",
      bar_t: "App SnowScope", bar_s: "Alertas de nieve y mapa 3D · Gratis", bar_b: "BAJAR",
    },
    ar: {
      badge_ios: "مجاني · تطبيق iPHONE", badge_android: "مجاني · تطبيق ANDROID", badge_desktop: "مجاني · iPHONE و ANDROID",
      title_ios: "كمّل فـ تطبيق SnowScope على آيفون", title_android: "كمّل فـ تطبيق SnowScope على أندرويد",
      title_desktop: "حمّل SnowScope على تيليفونك",
      title_resort: "وصلك تنبيهات الثلج ديال {r} مباشرة فتيليفونك",
      sub_ios: "أسرع من الموقع — مصمّم باش تعرف الثلج والتوقعات في ثانية.",
      sub_android: "أسرع من الموقع — مع ميزات بدون إنترنت ما كايناش فالمتصفح.",
      sub_desktop: "سكاني الكود بتيليفونك باش تفعّل تنبيهات الثلج والخريطة 3D.",
      p1_ios: "تنبيهات الثلج الصباحية للمحطات المفضلة عندك",
      p2_ios: "خريطة الثلج 3D وحدّ تساقط الثلج لحظة بلحظة",
      p3_ios: "الثلج الطبيعي مقابل الاصطناعي لأكثر من 2000 محطة",
      p1_and: "Summit AI: تعرّف على القمم بالكاميرا بدون إنترنت",
      p2_and: "تنبيهات الثلج الصباحية للمحطات المفضلة عندك",
      p3_and: "خريطة الثلج 3D وفرق الثلج الطبيعي والاصطناعي",
      p1_dsk: "تنبيهات الثلج الصباحية مباشرة فتيليفونك",
      p2_dsk: "خريطة الثلج 3D والتوقعات اليومية",
      p3_dsk: "مجاني على iPhone و Android — أكثر من 2000 محطة",
      cta_ios: "حمّلو مجاناً من App Store", cta_and: "حمّلو مجاناً من Google Play",
      scan: "سكاني بكاميرا التيليفون",
      wait: "كمّل فالموقع ({s}ث)", cont: "كمّل فالموقع الإلكتروني ←",
      bar_t: "تطبيق SnowScope", bar_s: "تنبيهات الثلج وخريطة 3D · مجاني", bar_b: "تحميل",
    },
    nl: {
      badge_ios: "GRATIS · iPHONE-APP", badge_android: "GRATIS · ANDROID-APP", badge_desktop: "GRATIS · iPHONE & ANDROID",
      title_ios: "Verder in SnowScope voor iPhone", title_android: "Verder in SnowScope voor Android",
      title_desktop: "Neem SnowScope mee de piste op",
      title_resort: "Live poederalerts voor {r} op je telefoon",
      sub_ios: "Sneller dan de mobiele site — gemaakt voor skidagen en koude vingers.",
      sub_android: "Sneller dan de mobiele site — met offline functies die de browser niet heeft.",
      sub_desktop: "Scan met je telefooncamera voor poederalerts en live bergtools.",
      p1_ios: "Ochtend-poederalerts voor je favoriete skigebieden",
      p2_ios: "Directe 3D-sneeuwkaart, vorstgrens & sneeuwgrens",
      p3_ios: "Natuursneeuw vs. kunstsneeuw in 2.000+ skigebieden",
      p1_and: "Summit AI offline toppen-scanner — werkt in vliegtuigmodus",
      p2_and: "Ochtend-poederalerts voor je favoriete skigebieden",
      p3_and: "3D-sneeuwkaart, Skidagen-tracker & natuur- vs. kunstsneeuw",
      p1_dsk: "Ochtend-poederalerts rechtstreeks op je telefoon",
      p2_dsk: "Live 3D-sneeuwkaart & verhouding natuur- vs. kunstsneeuw",
      p3_dsk: "Gratis op iPhone & Android — 2.000+ skigebieden",
      cta_ios: "Gratis in de App Store", cta_and: "Gratis op Google Play",
      scan: "Scan met je telefooncamera",
      wait: "Verder op de website ({s}s)", cont: "Verder op de website →",
      bar_t: "SnowScope-app", bar_s: "Poederalerts & 3D-sneeuwkaart · Gratis", bar_b: "GRATIS",
    },
  };
  let agArmed = false, agOpen = false;
  function agLang() {
    const raw = String((window.I18N && I18N.lang) || document.documentElement.lang || navigator.language || "en").slice(0, 2).toLowerCase();
    return AG_COPY[raw] ? raw : "en";
  }
  function agStoreUrls(camp) {
    const iosU = appStoreUrl(camp) || ("https://apps.apple.com/app/id" + AG_FALLBACK_IOS + "?ct=" + encodeURIComponent(camp) + "&mt=8");
    const andU = playStoreUrl(camp, "gate") || ("https://play.google.com/store/apps/details?id=" + AG_FALLBACK_PLAY + "&utm_source=snowscope.app&utm_medium=gate&utm_campaign=" + encodeURIComponent(camp));
    return { iosU, andU };
  }
  function agResortName() {
    try {
      const slug = document.body && document.body.dataset && document.body.dataset.slug;
      const rn = document.getElementById("rname");
      if (rn && rn.textContent && rn.textContent.trim().length > 1 && rn.textContent.trim().length < 44) return rn.textContent.trim();
      if (slug && /^\/resorts\//.test(location.pathname)) {
        const h1 = document.querySelector("main h1, article h1, h1");
        const t = h1 && h1.textContent ? h1.textContent.replace(/\s*[-–|·].*$/, "").trim() : "";
        if (t && t.length > 1 && t.length < 44 && !/snowscope/i.test(t)) return t;
      }
    } catch { /* ignore */ }
    return "";
  }
  function agInjectCss() {
    if (document.getElementById("ss-appgate-css")) return;
    const st = document.createElement("style");
    st.id = "ss-appgate-css";
    st.textContent =
      ".housead.app .hl.app{background:#1463F3!important;color:#fff!important;border:0!important}" +
      ".ag-scrim{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;" +
      "background:rgba(8,14,26,.74);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);animation:agFade .24s ease-out;font-family:Inter,system-ui,-apple-system,sans-serif}" +
      "@keyframes agFade{from{opacity:0}to{opacity:1}}@keyframes agPop{from{opacity:0;transform:translateY(18px) scale(.97)}to{opacity:1;transform:none}}" +
      ".ag-card{position:relative;width:100%;max-width:430px;max-height:92vh;overflow-y:auto;border-radius:24px;padding:24px 22px 20px;" +
      "background:var(--surface,#fff);color:var(--ink,#0b1220);box-shadow:0 24px 64px rgba(0,0,0,.38);border:1px solid var(--hair,rgba(15,23,42,.1));" +
      "text-align:center;animation:agPop .28s cubic-bezier(.16,1,.3,1)}" +
      "@media (prefers-color-scheme:dark){.ag-card{background:var(--surface,#121a29);color:var(--ink,#f1f5f9);border-color:var(--hair,rgba(255,255,255,.12))}}" +
      ".ag-x{position:absolute;top:14px;inset-inline-end:14px;width:34px;height:34px;border-radius:50%;border:0;background:var(--surface2,rgba(148,163,184,.16));" +
      "color:var(--ink2,#475569);font-size:18px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:opacity .2s}" +
      ".ag-x:disabled{opacity:.3;cursor:not-allowed}" +
      ".ag-top{display:flex;flex-direction:column;align-items:center;gap:8px;margin-bottom:12px}" +
      ".ag-ico{width:64px;height:64px;border-radius:16px;box-shadow:0 8px 24px rgba(20,99,243,.28)}" +
      ".ag-badge{display:inline-block;padding:4px 11px;border-radius:999px;background:rgba(20,99,243,.12);color:#1463F3;font-size:11px;font-weight:800;letter-spacing:.06em}" +
      ".ag-h{margin:0;font-size:22px;line-height:1.22;font-weight:800;letter-spacing:-.02em;color:inherit}" +
      ".ag-sub{margin:6px 0 14px;font-size:14px;line-height:1.42;color:var(--ink2,#475569)}" +
      ".ag-list{list-style:none;margin:0 0 16px;padding:12px 14px;border-radius:16px;background:var(--surface2,rgba(15,23,42,.04));text-align:start;display:grid;gap:9px}" +
      ".ag-list li{display:flex;align-items:flex-start;gap:9px;font-size:13.5px;line-height:1.35;font-weight:550;color:inherit}" +
      ".ag-list .ag-ck{flex:none;width:20px;height:20px;border-radius:50%;background:#1463F3;color:#fff;font-size:12px;font-weight:800;display:grid;place-items:center;margin-top:1px}" +
      ".ag-qr{display:flex;flex-direction:column;align-items:center;gap:6px;margin:0 0 14px}" +
      ".ag-qr img{width:132px;height:132px;padding:8px;background:#fff;border-radius:14px;border:1px solid rgba(15,23,42,.12);box-shadow:0 4px 14px rgba(0,0,0,.08)}" +
      ".ag-qr span{font-size:12.5px;color:var(--ink2,#475569);font-weight:600}" +
      ".ag-acts{display:flex;flex-direction:column;gap:9px}.ag-acts.two{display:grid;grid-template-columns:1fr 1fr;gap:9px}" +
      ".ag-cta{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:52px;padding:12px 18px;border-radius:14px;text-decoration:none;" +
      "background:#1463F3;color:#fff!important;font-size:15.5px;font-weight:750;box-shadow:0 10px 24px rgba(20,99,243,.32);transition:transform .12s,background .12s}" +
      ".ag-cta:hover{background:#0f52d0;transform:translateY(-1px)}.ag-cta.dark{background:#0b1220;box-shadow:0 8px 20px rgba(0,0,0,.25)}" +
      ".ag-cta.dark:hover{background:#1a2438}.ag-cta svg{width:22px;height:22px;flex:none}" +
      ".ag-acts.two .ag-cta{min-height:46px;padding:10px 10px;font-size:13.5px}" +
      ".ag-cont{margin-top:12px;width:100%;padding:10px;border:0;background:transparent;color:var(--ink2,#64748b);font:inherit;font-size:13.5px;font-weight:620;cursor:pointer;border-radius:10px}" +
      ".ag-cont:disabled{opacity:.55;cursor:default}.ag-cont:not(:disabled):hover{background:var(--surface2,rgba(15,23,42,.05));color:var(--ink,#0b1220)}" +
      ".ag-bar{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:9990;display:flex;align-items:center;gap:10px;" +
      "padding:9px 10px 9px 11px;border-radius:16px;background:#0b1220;color:#fff;box-shadow:0 12px 32px rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.14);" +
      "font-family:Inter,system-ui,-apple-system,sans-serif;animation:agPop .24s ease-out}" +
      "body.app .ag-bar{bottom:calc(66px + env(safe-area-inset-bottom,0px))}" +
      ".ag-bar img{width:38px;height:38px;border-radius:10px;flex:none}" +
      ".ag-bar .ag-bt{flex:1;min-width:0;text-align:start;line-height:1.25}.ag-bar .ag-bt b{display:block;font-size:13.5px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".ag-bar .ag-bt small{display:block;font-size:11.5px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".ag-bar .ag-go{flex:none;padding:8px 13px;border-radius:10px;background:#1463F3;color:#fff!important;text-decoration:none;font-size:12.5px;font-weight:800;white-space:nowrap}" +
      ".ag-bar .ag-bx{flex:none;width:28px;height:28px;border:0;border-radius:50%;background:rgba(255,255,255,.12);color:#cbd5e1;font-size:14px;cursor:pointer;display:grid;place-items:center}" +
      ".ag-dskpill{position:fixed;right:18px;bottom:18px;z-index:9989;display:inline-flex;align-items:center;gap:10px;padding:10px 14px 10px 11px;border-radius:999px;" +
      "background:#0b1220;color:#fff;border:1px solid rgba(255,255,255,.18);box-shadow:0 12px 32px rgba(0,0,0,.35);cursor:pointer;font-family:Inter,system-ui,-apple-system,sans-serif;animation:agPop .24s ease-out}" +
      ".ag-dskpill:hover{background:#1463F3;border-color:rgba(255,255,255,.35)}" +
      ".ag-dskpill img{width:28px;height:28px;border-radius:7px}.ag-dskpill b{font-size:13px;font-weight:750}.ag-dskpill small{font-size:11px;color:#cbd5e1;display:block}" +
      ".ag-dskpill .ag-px{margin-left:4px;width:22px;height:22px;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#cbd5e1;font-size:12px;cursor:pointer;display:grid;place-items:center}" +
      "@media (max-width:480px){.ag-card{padding:20px 18px 16px;border-radius:22px}.ag-h{font-size:20px}.ag-acts.two{grid-template-columns:1fr}}";
    document.head.appendChild(st);
  }
  const SVG_APPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/></svg>';
  const SVG_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#00D7FE" d="M3.6 2.2 13 12l-9.4 9.8c-.4-.3-.6-.8-.6-1.4V3.6c0-.6.2-1.1.6-1.4z"/><path fill="#00F076" d="M16.4 8.7 13 12 3.6 2.2c.3-.2.9-.2 1.4.1z"/><path fill="#FF3A44" d="M16.4 15.3 5 21.7c-.5.3-1.1.3-1.4.1L13 12z"/><path fill="#FFD500" d="M20.7 10.6c.9.5.9 1.4 0 1.9l-4.3 2.8L13 12l3.4-3.3z"/></svg>';

  function showDesktopAppPill() {
    try {
      if (inApp() || isNative() || BOT || AG_SKIP.test(location.pathname)) return;
      if (platform() !== "desktop" || document.querySelector(".ag-dskpill")) return;
      if ((store.get("ss_agdsk_hide") || 0) > Date.now()) return;
      agInjectCss();
      const lg = agLang(), L = AG_COPY[lg];
      const pill = document.createElement("div");
      pill.className = "ag-dskpill";
      pill.setAttribute("role", "button");
      pill.tabIndex = 0;
      pill.innerHTML =
        '<img src="' + esc(ROOT + "icon-192.png") + '" alt="SnowScope" width="28" height="28">' +
        '<div><b>' + esc(L.bar_t) + '</b><small>' + esc(L.bar_s) + '</small></div>' +
        '<button type="button" class="ag-px" aria-label="Close">✕</button>';
      pill.querySelector(".ag-px").addEventListener("click", (e) => {
        e.stopPropagation();
        store.set("ss_agdsk_hide", Date.now() + AG_COOLDOWN_MS);
        pill.remove();
        hit("/web/app_pill/hide_desktop", "web");
      });
      pill.addEventListener("click", () => {
        pill.remove();
        hit("/web/app_pill/open_desktop", "web");
        showAppGate("desktop");
      });
      document.body.appendChild(pill);
      hit("/web/app_pill/show_desktop", "web", "agpill_show");
    } catch { /* ignore */ }
  }

  function showAppBar(forcePlatform) {
    try {
      if (inApp() || isNative()) return;
      if (!forcePlatform && (BOT || AG_SKIP.test(location.pathname))) return;
      const p = forcePlatform || platform();
      if (p === "desktop" || document.querySelector(".ag-bar")) return;
      if ((store.get("ss_agbar_hide") || 0) > Date.now()) return;
      if (document.getElementById("pcCard")) {
        document.addEventListener("ss:pconsent", () => setTimeout(() => showAppBar(forcePlatform), 500), { once: true });
        return;
      }
      agInjectCss();
      const lg = agLang(), L = AG_COPY[lg];
      const { iosU, andU } = agStoreUrls("sticky_bar");
      const href = p === "ios" ? iosU : andU;
      const bar = document.createElement("div");
      bar.className = "ag-bar";
      if (lg === "ar") bar.dir = "rtl";
      bar.innerHTML =
        '<img src="' + esc(ROOT + "icon-192.png") + '" alt="SnowScope" width="38" height="38">' +
        '<div class="ag-bt"><b>' + esc(L.bar_t) + "</b><small>" + esc(L.bar_s) + "</small></div>" +
        '<a class="ag-go" data-app-link="sticky_bar" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(L.bar_b) + "</a>" +
        '<button type="button" class="ag-bx" aria-label="Close">✕</button>';
      bar.querySelector(".ag-bx").addEventListener("click", () => {
        store.set("ss_agbar_hide", Date.now() + AG_COOLDOWN_MS);
        bar.remove();
        hit("/web/app_bar/hide_" + p, "web");
      });
      bar.querySelector(".ag-go").addEventListener("click", () => {
        store.set("ss_agbar_hide", Date.now() + AG_CLICKED_MS);
      });
      document.body.appendChild(bar);
      hit("/web/app_bar/show_" + p, "web", "agbar_show");
    } catch { /* ignore */ }
  }

  function showAppGate(forcePlatform) {
    try {
      if (agOpen || inApp() || isNative()) return false;
      if (!forcePlatform && (BOT || navigator.webdriver || AG_SKIP.test(location.pathname))) return false;
      agInjectCss();
      const p = (forcePlatform === "ios" || forcePlatform === "android" || forcePlatform === "desktop") ? forcePlatform : platform();
      const lg = agLang(), L = AG_COPY[lg];
      const rname = agResortName();
      const { iosU, andU } = agStoreUrls("gate_60s");
      const badge = p === "ios" ? L.badge_ios : p === "android" ? L.badge_android : L.badge_desktop;
      const title = rname ? L.title_resort.replace("{r}", rname) : (p === "ios" ? L.title_ios : p === "android" ? L.title_android : L.title_desktop);
      const sub = p === "ios" ? L.sub_ios : p === "android" ? L.sub_android : L.sub_desktop;
      const perks = p === "ios" ? [L.p1_ios, L.p2_ios, L.p3_ios]
        : p === "android" ? [L.p1_and, L.p2_and, L.p3_and]
        : [L.p1_dsk, L.p2_dsk, L.p3_dsk];
      const acts = p === "ios"
        ? '<div class="ag-acts"><a class="ag-cta" data-ag-store="ios" href="' + esc(iosU) + '" target="_blank" rel="noopener">' + SVG_APPLE + "<span>" + esc(L.cta_ios) + "</span></a></div>"
        : p === "android"
        ? '<div class="ag-acts"><a class="ag-cta" data-ag-store="android" href="' + esc(andU) + '" target="_blank" rel="noopener">' + SVG_PLAY + "<span>" + esc(L.cta_and) + "</span></a></div>"
        : '<div class="ag-qr"><img src="' + esc(ROOT + "qr/app.svg") + '" alt="SnowScope QR" width="132" height="132"><span>' + esc(L.scan) + "</span></div>" +
          '<div class="ag-acts two">' +
          '<a class="ag-cta dark" data-ag-store="ios" href="' + esc(iosU) + '" target="_blank" rel="noopener">' + SVG_APPLE + "<span>App Store</span></a>" +
          '<a class="ag-cta" data-ag-store="android" href="' + esc(andU) + '" target="_blank" rel="noopener">' + SVG_PLAY + "<span>Google Play</span></a></div>";

      const sc = document.createElement("div");
      sc.className = "ag-scrim";
      if (lg === "ar") sc.dir = "rtl";
      sc.innerHTML =
        '<div class="ag-card" role="dialog" aria-modal="true" aria-labelledby="agTitle">' +
        '<button type="button" class="ag-x" disabled aria-label="Close">✕</button>' +
        '<div class="ag-top"><img class="ag-ico" src="' + esc(ROOT + "icon-192.png") + '" alt="SnowScope" width="64" height="64">' +
        '<span class="ag-badge">' + esc(badge) + '</span></div>' +
        '<h2 class="ag-h" id="agTitle">' + esc(title) + "</h2>" +
        '<p class="ag-sub">' + esc(sub) + "</p>" +
        '<ul class="ag-list">' + perks.map((x) => '<li><span class="ag-ck" aria-hidden="true">✓</span><span>' + esc(x) + "</span></li>").join("") + "</ul>" +
        acts +
        '<button type="button" class="ag-cont" disabled>' + esc(L.wait.replace("{s}", String(AG_PAUSE_S))) + "</button>" +
        "</div>";

      agOpen = true;
      try { sessionStorage.setItem("ss_appgate_sess", "1"); } catch { /* private */ }
      if (!forcePlatform) store.set("ss_appgate_at", Date.now());
      let left = AG_PAUSE_S, unlocked = false, clickedStore = false;
      const btnX = sc.querySelector(".ag-x"), btnC = sc.querySelector(".ag-cont");
      const close = (reason) => {
        if (!agOpen) return;
        agOpen = false;
        clearInterval(cd);
        document.removeEventListener("keydown", onKey);
        sc.remove();
        if (!clickedStore && reason === "dismiss") {
          hit("/web/app_gate/dismiss_" + p, "web", "ag_dismiss");
          track("app_gate_dismiss", { platform: p });
          if (p !== "desktop") setTimeout(() => showAppBar(p), 800);
          else setTimeout(() => showDesktopAppPill(), 1200);
        }
      };
      const unlock = () => {
        unlocked = true;
        btnX.disabled = false;
        btnC.disabled = false;
        btnC.textContent = L.cont;
      };
      const cd = setInterval(() => {
        left -= 1;
        if (left <= 0) { clearInterval(cd); unlock(); }
        else btnC.textContent = L.wait.replace("{s}", String(left));
      }, 1000);
      const onKey = (e) => { if (e.key === "Escape" && unlocked) close("dismiss"); };
      document.addEventListener("keydown", onKey);
      btnX.addEventListener("click", () => { if (unlocked) close("dismiss"); });
      btnC.addEventListener("click", () => { if (unlocked) close("dismiss"); });
      sc.addEventListener("click", (e) => { if (e.target === sc && unlocked) close("dismiss"); });
      sc.querySelectorAll("[data-ag-store]").forEach((a) => a.addEventListener("click", () => {
        clickedStore = true;
        const st = a.dataset.agStore;
        store.set("ss_appgate_at", Date.now() + AG_CLICKED_MS - AG_COOLDOWN_MS);
        hit("/r/" + (st === "ios" ? "appstore" : "play") + "/cta_gate_60s", "web");
        track("app_gate_click", { platform: p, store: st });
        setTimeout(() => close("store"), 400);
      }));
      document.body.appendChild(sc);
      hit("/web/app_gate/show_" + p, "web", "ag_show");
      track("app_gate_show", { platform: p, resort: rname || "" });
      return true;
    } catch { return false; }
  }

  function armAppGate() {
    if (agArmed || inApp() || isNative() || BOT || navigator.webdriver || AG_SKIP.test(location.pathname)) return;
    agArmed = true;
    try {
      const q = new URLSearchParams(location.search);
      if (q.get("appgate") === "1") { setTimeout(() => showAppGate(q.get("sim") || platform()), 350); return; }
    } catch { /* ignore */ }
    // On mobile landing pages (Google / ChatGPT referrals: blog, jobs, resorts, christmas, planner), show slim bar after 12-15 s
    if (platform() !== "desktop" && (/^\/(blog|jobs|resorts)\//.test(location.pathname) || /^\/(christmas|planner)\.html/.test(location.pathname))) {
      setTimeout(() => { if (HUMAN && !agOpen) showAppBar(); }, 13000);
    }
    // On desktop, track page views in this session: after 2+ pages (e.g. engaged Google/ChatGPT explorers), show sleek corner app pill
    if (platform() === "desktop") {
      try {
        const pv = (parseInt(sessionStorage.getItem("ss_dsk_pv") || "0", 10) || 0) + 1;
        sessionStorage.setItem("ss_dsk_pv", String(pv));
        if (pv >= 2) setTimeout(() => { if (HUMAN && !agOpen) showDesktopAppPill(); }, 8000);
      } catch { /* private */ }
    }
    const alreadySess = (() => { try { return sessionStorage.getItem("ss_appgate_sess") === "1"; } catch { return false; } })();
    const lastAt = Number(store.get("ss_appgate_at") || 0);
    if (alreadySess || (lastAt && Date.now() - lastAt < AG_COOLDOWN_MS)) return;
    let secs = (() => { try { return Math.max(0, parseInt(sessionStorage.getItem("ss_appgate_s") || "0", 10) || 0); } catch { return 0; } })();
    const iv = setInterval(() => {
      if (agOpen) { clearInterval(iv); return; }
      if (document.visibilityState !== "visible" || !HUMAN) return;
      secs += 2;
      try { sessionStorage.setItem("ss_appgate_s", String(secs)); } catch { /* private */ }
      if (secs < AG_AFTER_S) return;
      if (document.querySelector(".scrim")) return;            // wait if another modal is open
      clearInterval(iv);
      showAppGate();
    }, 2000);
  }
  // Auto-arm on pages that include core.js without calling SS.start() (e.g. /jobs/)
  if (!BOT && !navigator.webdriver) {
    const agBoot = () => setTimeout(() => {
      if (!S.started && !agArmed && !inApp() && !isNative()) {
        loadConfig().catch(() => {}).then(() => armAppGate());
      }
    }, 2200);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", agBoot, { once: true });
    else agBoot();
  }
  // ------------------------------------------------------------------ ski trip planner entry (owner 2026-11-19):
  // home map: a pixel skier with a speech bubble (hidden 7 days on ✕); every page: a Christmas strip until 26 Dec
  function planPromo() {
    try {
      if (isNative() || /(planner|christmas)\.html$/.test(location.pathname) || document.documentElement.classList.contains("app")) return;
      const href = ROOT + "planner.html?utm_source=site&utm_medium=promo";
      const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (new Date() < new Date("2026-12-27T00:00:00")) {
        const bar = document.createElement("a");
        bar.className = "xmasbar"; bar.href = ROOT + "christmas.html?utm_source=site&utm_medium=strip";
        bar.innerHTML = '<span class="e" aria-hidden="true">🎄</span><span class="t">Christmas week: best snow for your money</span><span class="go">PLAN ▶</span>';
        const hdr = document.querySelector("header.top");      // pages with the site header (the home map has the skier instead)
        if (hdr) hdr.insertAdjacentElement("afterend", bar);
      }
      if (!document.getElementById("map") || (store.get("ss_plan_hide") || 0) > Date.now()) return;
      const px = (rows, pal) => rows.map((r, y) => [...r].map((c, x) => pal[c] ? '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + pal[c] + '"/>' : "").join("")).join("");
      const pal = { R: "#D63A3F", W: "#FFFFFF", S: "#F2C9A0", E: "#14233F", B: "#1E63D6", K: "#8A5A2B", D: "#24324F", G: "#FFD23F" };
      const top = ["......R.........", ".....RRR........", "....RRRRR.......", "....WWWWW.......", "....SSSES.......", "....SSSSS.......",
                   "..KKBBBBB.......", "..KKBBBBBS......", "..KKBBBBB.......", "...KBBBBB.......", "....DDDDD......."];
      const a = top.concat(["...DD...DD......", "..DD.....DD.....", "GGGGGGGGGGGGG...", "................", "................"]);
      const b = top.slice(0, 7).concat(["..KKBBBBB.S.....", "..KKBBBBB.......", "...KBBBBB.......", "....DDDDD.......", "....DD.DD.......", "....DD.DD.......", ".GGGGGGGGGGGGG..", "................", "................"]);
      const el = document.createElement("div");
      el.className = "planbud" + (calm ? " calm" : "");
      el.innerHTML = '<a class="bub" href="' + href + '"><span>Plan your ski trip</span> ▶</a>' +
        '<a class="sk" href="' + href + '" aria-label="Plan your ski trip"><svg viewBox="0 0 16 16" width="64" height="64" shape-rendering="crispEdges" aria-hidden="true">' +
        '<g class="fa">' + px(a, pal) + '</g><g class="fb">' + px(b, pal) + "</g></svg></a>" +
        '<button type="button" class="x" aria-label="Hide for a week">✕</button>';
      el.querySelector(".x").addEventListener("click", () => { store.set("ss_plan_hide", Date.now() + 7 * 864e5); el.remove(); hit("/web/planbud/hide", "ui"); });
      el.querySelectorAll("a").forEach((x) => x.addEventListener("click", () => hit("/web/planbud/open", "ui")));
      document.body.appendChild(el);
      // keep it clear of the map controls: phones above the layer rail on the left, wide screens above the day timeline
      const place = () => {
        const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? b : null; };
        const tl = r("timeline"), rail = r("rail"), vw = innerWidth, vh = innerHeight;
        if (vw <= 760) {
          const top = Math.min(...[tl, rail].filter(Boolean).map((b) => b.top).concat([vh - 260]));
          el.classList.add("left"); el.style.left = "8px"; el.style.right = "auto"; el.style.bottom = Math.round(vh - top + 8) + "px";
        } else {
          el.classList.remove("left"); el.style.left = "auto";
          el.style.right = Math.round(tl ? vw - tl.right : 14) + "px"; el.style.bottom = Math.round(tl ? vh - tl.top + 10 : 170) + "px";
        }
      };
      place(); addEventListener("resize", place, { passive: true });
      let n = 0; const iv = setInterval(() => { place(); if (++n > 8) clearInterval(iv); }, 1200);
      hit("/web/planbud/view", "ui", "planbud");
    } catch { /* promo only */ }
  }

  window.SS = { base, webPro, webSell, proHere, proIn, tiersMode, proSplit, isPro, locked, dayLocked, adUnlock, proSell, proNudge, showAppGate, showAppBar, isNative, inApp, platform, appStoreUrl, playStoreUrl, iosLive, playLive, downloadUrl, U, S, stayConsent, stayConsentWatch, start, api, refreshMe, ensureAuth, staysHidden, track, pageView, hit, isHuman: () => HUMAN, partnerChoices, partnerGranted: () => PC.granted(), partnerSet: (y, via) => PC.set(y, via), getJSON, esc, appUrl, upsell, signInModal, modal, head, Auth, Ads, stayBlock, stayLink, stayCur, nextWeekend,
                resorts, mapLib, transformRequest, onChange: (f) => S.listeners.push(f), store, ROOT, IAB, refHost };
})();

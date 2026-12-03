/* SnowScope Web app: full-screen map + panel (desktop) / bottom sheet (phone), timeline, layers, Ski finder,
   Powder, You, resort panel with shareable URLs (history.pushState to the static resort pages).
   Free: static pictures in snow/ (500 m where there is snow, 1 km overview), values read from the same pixels.
   Pro (signed in, GET /v1/me): 15 days, satellite snow, wind, freezing level, 48 h / 7-day snow, forecasts, past winters. */
(async () => {
  "use strict";
  const { esc } = SS;
  const $ = (id) => document.getElementById(id);
  const LOC = (window.I18N && I18N.locale) || "en-GB";
  const BASE = new URL(document.documentElement.dataset.root || "./", location.href).href;
  const fmt = (n) => U.num(Math.round(n));            // grouping in the page language (fix 0.9.34b)
  const U = SS.U, cmS = (v) => U.dep(v) + "<small>" + U.du() + "</small>";   // US units: one formatter (core.js SS.U)
  const D = (d) => new Date(d + "T12:00:00Z");
  const wd = (d) => D(d).toLocaleDateString(LOC, { weekday: "short", timeZone: "UTC" });
  const todayChip = () => { const v = I18N.t("Today (day chip)"); return v === "Today (day chip)" ? "Today" : v; };   // short "Today" for the day strip
  const dnum = (d) => D(d).getUTCDate();
  const longDay = (d) => D(d).toLocaleDateString(LOC, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const addDays = (d, k) => { const x = D(d); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const store = SS.store;
  // home page text (AdSense review 2026-11-16): the server-rendered "About SnowScope / snow today by region / guides"
  // block (tools/build_web.py home_info) stays at the bottom of the Snow today panel after the app replaces the panel
  const HOMEINFO = (() => { const e = $("homeinfo"); return e ? e.outerHTML : ""; })();
  // resort guide (AdSense review 2026-11-17, tools/resort_guide.py): the server-rendered "About <resort>" text of a
  // resort page stays at the bottom of that resort's panel (English UI only), with its numbers in the visitor's units
  const RGUIDE = (() => { const e = $("rguide"); return e ? { slug: e.dataset.for, html: e.outerHTML } : null; })();
  // rich resort page (docs/SEO_RESORT_PAGES.md): the server-written daily paragraph + partner map + history + plan +
  // FAQ of this page, kept in the panel (under the 7-day forecast) when the page language is the visitor's language
  // "Chalet & stay options" (owner 2026-11-19): the ~200 most visited non-rich resort pages carry a static #rsbook
  // section (build_web.py, data/resort_stay_pages.json); there (and on rich pages, inside their stay section) the
  // panel's Stays card becomes that block (no second Stay22 box)
  const RSTAY = (() => { const e = $("rsbook"); return e ? e.dataset.for : null; })();
  const RRICH = (() => { const e = $("rrich"); return e ? { slug: e.dataset.for, lang: e.dataset.lang || "en", title: e.dataset.title || "", html: e.outerHTML } : null; })();
  // thin snow (1-10 cm on the 400 scale, 1-2.5 cm on the default 100 scale) is a clear sky blue, not the near-white
  // of the ColorBrewer ramp that vanished on the light basemap (owner 2026-11-03: "Oukaïmeden snow not visible")
  const DEPTH = [[1, [128, 184, 236]], [10, [116, 178, 228]], [25, [107, 174, 214]], [50, [66, 146, 198]], [100, [33, 113, 181]], [150, [8, 81, 156]], [250, [8, 48, 107]], [400, [37, 0, 79]]];
  const NEW = [[1, [247, 252, 185]], [5, [199, 233, 180]], [10, [127, 205, 187]], [20, [65, 182, 196]], [30, [29, 145, 192]], [50, [34, 94, 168]], [80, [12, 44, 132]]];
  const WIND = [[0, [214, 236, 246]], [10, [158, 210, 226]], [20, [107, 191, 143]], [35, [242, 212, 92]], [50, [242, 155, 63]], [70, [224, 83, 58]], [100, [158, 31, 99]]];
  const FREEZE = [[0, [44, 62, 145]], [1000, [74, 120, 194]], [1500, [111, 168, 220]], [2000, [168, 213, 226]], [2500, [243, 231, 155]], [3000, [246, 178, 107]], [3500, [224, 102, 102]], [4500, [166, 28, 60]]];
  // rain (owner 2026-11-07): pale aqua -> teal -> deep blue, no yellow so it never reads as the new-snow ramp; below
  // 0.5 mm transparent. 48 h = the same colours on stops x1.5. Snow or rain: diverging teal (all rain) -> neutral
  // grey (half and half) -> violet (all snow), drawn only where the day brings >= 1 mm (the server sends null elsewhere)
  const RAIN = [[0.5, [214, 239, 235]], [2, [168, 222, 211]], [5, [102, 194, 176]], [10, [44, 160, 150]], [20, [19, 123, 134]], [40, [21, 89, 133]], [80, [27, 58, 115]], [150, [35, 26, 85]]];
  const RAIN48 = RAIN.map(([v, c], i) => [i === 0 ? v : Math.round(v * 1.5), c]);
  const PHASE = [[0, [0, 121, 107]], [25, [102, 194, 164]], [50, [226, 223, 216]], [75, [169, 160, 222]], [100, [84, 39, 143]]];
  const FIELD_MODES = ["wind", "freeze", "rain", "phase"];
  const FIELD_NAME = { wind: "Wind", freeze: "Freezing level", rain: "Rain", phase: "Snow or rain" };
  // field domains (/v1/fields/{domain}) by map region; ATLAS has none (the layers simply stay empty there)
  const FIELD_DOM = { US_NE: "us_east" };
  const rainS = (mm) => (U.us() ? (mm / 25.4 < 0.995 ? (Math.round(mm / 25.4 * 10) / 10 || 0.1) : Math.round(mm / 25.4)) + "<small>in</small>" : (mm < 9.95 ? Math.round(mm * 10) / 10 : Math.round(mm)) + "<small>mm</small>");
  const AVAL = { 1: "#CCFF66", 2: "#FFFF00", 3: "#FF9900", 4: "#FF0000", 5: "#7A0000" };
  const AVAL_NAME = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Very high" };
  const NAMES = { ALPS: "Alps", PYRENEES: "Pyrenees", US_WEST: "US West", US_NE: "US Northeast", ATLAS: "Atlas (Morocco)", SCANDES: "Scandinavia", CA_WEST: "Canada West",
    BRITISH: "UK & Ireland", IBERIA: "Spain & Portugal", CANTABRIA: "Cantabrian Mountains", APENNINES: "Apennines",
    BALKANS: "Balkans", CARPATHIANS: "Carpathians", CENTRAL_EU: "Central Europe", RUSSIA: "Russia", JAPAN: "Japan", ANDES: "Andes", CHINA: "China", KOREA: "South Korea" };
  // free, no-key basemaps (owner 2026-11-02: no Mapbox): OpenFreeMap vector styles + AWS Terrain Tiles (terrarium) for
  // relief and 3D. No satellite basemap (no free source that allows a site with ads).
  const STYLES = { outdoors: ["Outdoors", "https://tiles.openfreemap.org/styles/liberty"], light: ["Light", "https://tiles.openfreemap.org/styles/positron"] };
  const DEM = { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14,
    attribution: "Terrain: Mapzen, AWS Open Data" };
  const ensureDem = () => { if (!map.getSource("dem")) map.addSource("dem", DEM); };
  const get = (k, d) => { const v = store.get(k); return v == null ? d : v; };

  const st = { day: null, main: "depth", nw: 1, over: { pistes: !!get("ss_pistes", 0), aval: false, pins: true, stays: !!get("ss_stays", 1), stn: !!get("ss_stn", 1), snowmix: !!get("ss_snowmix", 0), s30: !!get("ss_s30", 1) }, monly: !!get("ss_monly", 0), s30: undefined, s30fail: false, s30loaded: false, covered: false, scale: get("ss_scale", 100),
    sharp: !!get("ss_sharp", false), style: get("ss_style", "outdoors"), terrain: !!get("ss_terrain", false), tab: "map", slug: null,
    region: null, pro: false, proIdx: null, proDates: null, gen: 0, fields: {}, pistes: { idx: null, loaded: new Set(), feats: [] },
    aval: null, radar: undefined, sheet: "peek", pushed: false, ski: { region: null, country: "", when: "today", radius: get("ss_radius", 200), min: 0, fresh: false, q: "" },
    origin: get("ss_origin", null), hour: null, deck: null, radarFrames: null, frame: null };
  let DATA, RES, BY = {}, RDATES = null, map, LIB, ML, popup, toastT, ready = false, initialSlug = null;

  function toast(t, ms = 3200) { const e = $("toast"); e.textContent = t; e.hidden = !t; clearTimeout(toastT); if (t) toastT = setTimeout(() => { e.hidden = true; }, ms); }
  const rampAt = (stops, v) => {
    if (v <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = (v - a) / (b - a); return ca.map((x, k) => Math.round(x + (cb[k] - x) * t)); }
    return stops[stops.length - 1][1];
  };
  const depthStops = () => DEPTH.map(([v, c], i) => [i === 0 ? 1 : v * st.scale / 400, c]);
  // new-snow window (owner 2026-11-06): 24 h, 48 h or 7 days (3 = the snow storms' 3-day picture, storm posts only).
  // The 48 h / 3-day / 7-day pictures exist for today; on the other days Pro gets 48 h / 7 days from the 500 m window
  // tiles (/v1/g500/index products new48 / new7d, api/g500_routes.py) where a domain serves them and its run holds every day of the window (the tiles are nodata before), else 24 h.
  // Stops: the 24 h ramp x1.4 / x1.5 / x2.5 rounded (engine/grid5km.py NEW48_STOPS / NEW7D_STOPS)
  const NW_G500 = { 2: "new48", 7: "new7d" };
  const winLive = (d, w) => !!(st.pro && st.proIdx && d !== DATA.today && NW_G500[w] &&
    Object.values(st.proIdx.g500).some((g) => (g.products || []).includes(NW_G500[w]) && [d, addDays(d, 1 - w)].every((q) => (g.days || []).some((x) => x.date === q))));
  const nwin = () => (st.nw > 1 && (st.day === DATA.today || winLive(st.day, st.nw)) ? st.nw : 1);
  const winTiles = () => st.main === "powder" && nwin() > 1 && st.day !== DATA.today;     // the window from the 500 m tiles
  const p72on = () => nwin() > 1;
  const NEW_W = { 1: NEW, 2: [1, 7, 15, 30, 40, 70, 110], 3: [1, 7.5, 15, 30, 45, 75, 120], 7: [1, 15, 25, 50, 75, 125, 200] };
  for (const w of [2, 3, 7]) NEW_W[w] = NEW_W[w].map((v, i) => [v, NEW[i][1]]);
  const NW_KEY = { 1: "n", 2: "n2", 3: "n3", 7: "n7" };          // picture of each window
  const NW_RES = { 1: 1, 2: 3, 3: 2, 7: 4 };                     // resorts.json snow [depth, 24 h, 3 days, 48 h, 7 days]
  const NW_TITLE = { 1: "New snow, 24 h", 2: "New snow, 48 h", 3: "New snow, 3 days", 7: "New snow, 7 days" };
  const NW_TICKS = { 1: [1, 10, 30, 80], 2: [1, 15, 40, 110], 3: [1, 15, 45, 120], 7: [1, 25, 75, 200] };
  const NW_LABEL = { 1: "Last 24 h", 2: "Last 48 h", 7: "Last 7 days" };
  const newStops = () => NEW_W[nwin()];
  const decDepth = (c) => (c <= 150 ? c : 150 + (c - 150) * 5);
  const prod = () => (st.main === "powder" ? NW_KEY[nwin()] : "d");

  function styleUrl() {
    return (STYLES[st.style] || STYLES.outdoors)[1];
  }
  function onStyle() {
    ready = true;
    // quieter basemap (W22): no admin-1 / POI labels; snow is the only strong colour
    for (const l of map.getStyle().layers || []) {
      if (l.type === "symbol" && /state|poi|settlement-subdivision|airport|transit/.test(l.id)) map.setLayoutProperty(l.id, "visibility", "none");
    }
    ensureDem();
    if (st.style === "outdoors" && !map.getLayer("hill")) {     // relief shading under the labels and the snow
      map.addLayer({ id: "hill", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#4b5b6b" } }, firstSymbol());
    }
    if (st.terrain) map.setTerrain({ source: "dem", exaggeration: 1.4 });
    addOverlaySources();
    renderMain();
    applyOverlays(true);
    drawPins(); drawStays(); drawBest(); drawStations(); drawSnowMix();
  }

  // ------------------------------------------------------------------ regions
  const slugOf = (code) => code.toLowerCase().replace("_ne", "-northeast").replace("_", "-");
  let regionMove = false;
  // start region (v3, owner 2026-11-06 "zoom on the closest mountain range"): link > a region the visitor picked >
  // the range closest to the visitor (time zone, then browser country / language; a granted GPS refines it after the
  // map loads, see nearMe) > the region with the most resorts with snow today
  const RANGE_BOX = { ALPS: [4.5, 43.5, 16.5, 48.5], PYRENEES: [-2, 42, 3.5, 43.4], ATLAS: [-10.5, 29, -1.5, 36],
    US_WEST: [-125, 33, -104, 49], CA_WEST: [-128, 49, -113, 54.5], US_NE: [-75.5, 42.5, -70.5, 45.5], SCANDES: [5, 58.5, 31, 70.5],
    BRITISH: [-8.5, 51.5, -1.5, 58.7], IBERIA: [-8, 37, -0.5, 41.5], CANTABRIA: [-7.5, 42.2, -3, 43.3],
    APENNINES: [8.5, 37.5, 16.5, 44], BALKANS: [15.5, 40, 25, 44.5], CARPATHIANS: [18, 45, 26.5, 49.8],
    CENTRAL_EU: [2, 45, 16, 51.5], RUSSIA: [30, 42, 61, 69], JAPAN: [135, 34.5, 145.5, 45.5], ANDES: [-75, -45, -65, -30], CHINA: [113.5, 39.5, 129.5, 46.5], KOREA: [126.5, 35.0, 129.5, 38.5] };
  const hasRegion = (c) => DATA.regions.some((r) => r.code === c);
  function nearestRange(lat, lon) {
    let best = null, bd = Infinity;
    for (const [c, b] of Object.entries(RANGE_BOX)) {
      if (!hasRegion(c)) continue;
      const x = Math.min(Math.max(lon, b[0]), b[2]), y = Math.min(Math.max(lat, b[1]), b[3]);
      const d = Math.hypot((lon - x) * Math.cos(lat * Math.PI / 180), lat - y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  function guessRange() {
    let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* old browser */ }
    const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""]).map(String);
    const l0 = langs[0] || "", cc = (/[-_]([A-Za-z]{2})$/.exec(l0) || [])[1], lang = l0.slice(0, 2).toLowerCase();
    const byTz = /^Africa\/(Casablanca|El_Aaiun|Algiers|Tunis)$/.test(tz) ? "ATLAS"
      : /^(Asia\/Tokyo|Japan)$/.test(tz) ? (hasRegion("JAPAN") ? "JAPAN" : null)
      : /^(Asia\/Seoul|ROK)$/.test(tz) ? (hasRegion("KOREA") ? "KOREA" : null)
      : /^(Asia\/(Shanghai|Urumqi|Harbin|Chongqing|Chungking|Kashgar)|PRC)$/.test(tz) ? (hasRegion("CHINA") ? "CHINA" : null)
      : /^America\/(Santiago|Punta_Arenas|La_Paz|Lima|Argentina\/.*)$|^Chile\//.test(tz) ? (hasRegion("ANDES") ? "ANDES" : null)
      : /^Europe\/(Madrid|Andorra|Lisbon)$/.test(tz) ? "PYRENEES"
      : /^America\/(Vancouver|Edmonton|Calgary|Whitehorse|Yellowknife|Dawson_Creek|Fort_Nelson|Creston)$/.test(tz) ? "CA_WEST"
      : /^America\/(New_York|Toronto|Montreal|Detroit|Halifax|Moncton|Indiana\/.*|Kentucky\/.*|St_Johns)$|^US\/Eastern$/.test(tz) ? "US_NE"
      : /^(America\/|US\/|Pacific\/Honolulu)/.test(tz) ? "US_WEST"
      : /^Europe\/(Stockholm|Oslo|Helsinki|Copenhagen|Mariehamn)$|^Arctic\/Longyearbyen$|^Atlantic\/Reykjavik$/.test(tz) ? (hasRegion("SCANDES") ? "SCANDES" : "ALPS")
      : /^Europe\/(London|Dublin|Belfast|Isle_of_Man|Guernsey|Jersey)$/.test(tz) ? (hasRegion("BRITISH") ? "BRITISH" : "ALPS")
      : /^Europe\/(Warsaw|Bratislava|Prague|Budapest|Bucharest|Kiev|Kyiv|Uzhgorod|Chisinau)$/.test(tz) ? (hasRegion("CARPATHIANS") ? "CARPATHIANS" : "ALPS")
      : /^(Europe\/(Moscow|Kaliningrad|Samara|Volgograd|Kirov|Ulyanovsk|Saratov|Astrakhan|Minsk)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Barnaul|Tomsk|Novokuznetsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Vladivostok|Magadan|Sakhalin|Kamchatka))$/.test(tz) ? (hasRegion("RUSSIA") ? "RUSSIA" : "ALPS")
      : /^Europe\/(Sofia|Belgrade|Sarajevo|Skopje|Podgorica|Tirane|Athens|Zagreb)$/.test(tz) ? (hasRegion("BALKANS") ? "BALKANS" : "ALPS")
      : /^(Europe|Atlantic)\//.test(tz) ? "ALPS" : null;
    const byCc = { MA: "ATLAS", DZ: "ATLAS", TN: "ATLAS", ES: "PYRENEES", AD: "PYRENEES", PT: "PYRENEES", US: "US_WEST", CA: "CA_WEST",
      SE: "SCANDES", NO: "SCANDES", FI: "SCANDES", DK: "SCANDES", IS: "SCANDES", GB: "BRITISH", IE: "BRITISH",
      PL: "CARPATHIANS", SK: "CARPATHIANS", RO: "CARPATHIANS", UA: "CARPATHIANS", HU: "CARPATHIANS", CZ: "CENTRAL_EU",
      BG: "BALKANS", RS: "BALKANS", BA: "BALKANS", ME: "BALKANS", MK: "BALKANS", AL: "BALKANS", GR: "BALKANS",
      HR: "BALKANS", XK: "BALKANS", RU: "RUSSIA", BY: "RUSSIA", KZ: "RUSSIA", JP: "JAPAN", CL: "ANDES", AR: "ANDES", BO: "ANDES", PE: "ANDES", CN: "CHINA", KR: "KOREA" }[(cc || "").toUpperCase()];
    const byLang = { ar: "ATLAS", es: "PYRENEES", ca: "PYRENEES", eu: "PYRENEES", fr: "ALPS", de: "ALPS", it: "ALPS", sl: "ALPS", nl: "ALPS",
      sv: "SCANDES", nb: "SCANDES", no: "SCANDES", nn: "SCANDES", fi: "SCANDES", da: "SCANDES", pl: "CARPATHIANS",
      sk: "CARPATHIANS", ro: "CARPATHIANS", uk: "CARPATHIANS", hu: "CARPATHIANS", cs: "CENTRAL_EU", bg: "BALKANS",
      sr: "BALKANS", bs: "BALKANS", hr: "BALKANS", mk: "BALKANS", sq: "BALKANS", el: "BALKANS", ga: "BRITISH",
      cy: "BRITISH", gd: "BRITISH", ru: "RUSSIA", be: "RUSSIA", ja: "JAPAN" }[lang];
    return [byTz, byCc, byLang].find((c) => c && hasRegion(c)) || null;
  }
  const startFixed = () => !!(DATA.regions.find((r) => slugOf(r.code) === location.hash.slice(1)) || (store.get("ss_region") && store.get("ss_region_pick")));
  // GPS only when the visitor already granted it (never a prompt at start): fly to the range nearest to them
  function nearMe() {
    if (startFixed() || !navigator.permissions || !navigator.geolocation) return;
    navigator.permissions.query({ name: "geolocation" }).then((p) => {
      if (p.state !== "granted") return;
      navigator.geolocation.getCurrentPosition((pos) => {
        const c = nearestRange(pos.coords.latitude, pos.coords.longitude);
        if (c && c !== st.region && !st.slug && !st.point && !st.origin) flyRegion(c);
      }, () => {}, { maximumAge: 6e5, timeout: 8000 });
    }).catch(() => {});
  }
  function homeRegion() {
    const h = location.hash.slice(1);
    const fh = DATA.regions.find((r) => slugOf(r.code) === h);
    if (fh) return fh.code;
    const saved = store.get("ss_region");
    if (saved && store.get("ss_region_pick") && DATA.regions.some((r) => r.code === saved)) return saved;
    const g = guessRange();
    if (g) return g;
    const today = (r) => r.days.find((y) => y.date === DATA.today) || r.days[r.days.length - 1] || {};
    return DATA.regions.slice().sort((a, b) => (today(b).resorts_with_snow || 0) - (today(a).resorts_with_snow || 0) || (today(b).max_cm || 0) - (today(a).max_cm || 0))[0].code;
  }
  // framed on the snow: the snowiest cluster (resorts with snow within ~150 km of the deepest one), else the region
  function snowBounds(r) {
    const day = r.days.find((y) => y.date === DATA.today) || r.days[r.days.length - 1] || { top: [] };
    const all = (day.top || []).slice(0, 12).map((t) => BY[t.slug]).filter(Boolean);
    const c0 = all[0], pts = c0 ? all.filter((x) => Math.hypot((x.lon - c0.lon) * Math.cos(c0.lat * Math.PI / 180), x.lat - c0.lat) * 111 <= 150) : [];
    if (pts.length < 2) return [r.coords[3], r.coords[1]];
    const lo = pts.map((x) => x.lon), la = pts.map((x) => x.lat);
    return [[Math.min(...lo) - 0.35, Math.min(...la) - 0.25], [Math.max(...lo) + 0.35, Math.max(...la) + 0.25]];
  }
  const startPad = () => ({ top: 90, bottom: innerWidth > 760 ? 150 : 320, left: (innerWidth > 760 ? 424 : 0) + 16, right: 80 });
  // v3: the region button and the panel follow the map (panning from the Alps to the Atlas still said "Alps")
  function syncRegion() {
    if (!map || map.getZoom() < 5) return;
    const rr = regionAt(map.getCenter());
    if (!rr || rr.code === st.region) return;
    st.region = rr.code; st.ski.region = rr.code;
    if ($("regName")) $("regName").textContent = rr.name;
    if (!st.slug && !st.point && !st.piste && st.tab === "map") renderPanel();
  }
  function flyRegion(code, instant) {
    const r = DATA.regions.find((x) => x.code === code);
    if (!r) return;
    st.region = code; st.ski.region = code;
    store.set("ss_region", code);
    if ($("regName")) $("regName").textContent = r.name;
    if (map) {
      regionMove = true;
      map.fitBounds(snowBounds(r), { padding: startPad(), maxZoom: 8.2, duration: instant ? 0 : 1100, essential: true });
    }
    if (!st.slug) history.replaceState(null, "", location.pathname + "#" + slugOf(code));
    if (!st.slug && (st.tab === "map" || st.tab === "ski" || st.tab === "powder")) renderPanel();
  }
  // region picker (v2): one "Alps ▾" button in the top bar opens a menu (the chip row is gone)
  function drawRegions() {
    const bar = document.querySelector(".appbar"), brand = bar && bar.querySelector(".brand");
    let btn = $("regBtn");
    if (!btn && brand) {
      brand.insertAdjacentHTML("afterend", '<button class="regbtn" id="regBtn" aria-haspopup="menu" aria-expanded="false"><span class="ms">landscape</span><span class="rn" id="regName"></span><span class="ms">expand_more</span></button>');
      btn = $("regBtn");
      btn.onclick = (e) => { e.stopPropagation(); regionMenu(); };
    }
    const r = DATA.regions.find((x) => x.code === st.region);
    if ($("regName")) $("regName").textContent = r ? r.name : "Region";
    const box = $("regions"); if (box) box.innerHTML = "";
  }
  function regionMenu() {
    const old = $("regMenu"); if (old) { old.remove(); $("regBtn").setAttribute("aria-expanded", "false"); return; }
    const m = document.createElement("div");
    m.id = "regMenu"; m.className = "regmenu glass"; m.setAttribute("role", "menu");
    const today = (r) => r.days.find((y) => y.date === DATA.today) || r.days[r.days.length - 1] || {};
    m.innerHTML = DATA.regions.map((r) => { const z = today(r);
      return '<button role="menuitemradio" data-r="' + r.code + '" aria-checked="' + (r.code === st.region) + '"><span class="nm"><b>' + esc(r.name) + "</b><small>" +
        (z.resorts_with_snow ? esc(I18N.tu("{a} resorts with snow", fmt(z.resorts_with_snow))) : esc(I18N.t("No snow at the resorts yet"))) + "</small></span>" +
        (z.new_max_cm >= 1 ? '<em class="nw">+' + U.depth(z.new_max_cm) + "</em>" : "") + "</button>"; }).join("") +
      ("geolocation" in navigator ? '<button role="menuitem" data-me><span class="nm"><b><span class="ms">near_me</span> Near me</b></span></button>' : "");
    document.body.appendChild(m);
    const b = $("regBtn").getBoundingClientRect();
    m.style.top = b.bottom + 8 + "px";
    if (document.documentElement.dir === "rtl") m.style.right = (innerWidth - b.right) + "px"; else m.style.left = Math.max(8, b.left) + "px";
    $("regBtn").setAttribute("aria-expanded", "true");
    const close = (e) => { if (e && m.contains(e.target)) return; m.remove(); $("regBtn").setAttribute("aria-expanded", "false"); document.removeEventListener("click", close, true); };
    setTimeout(() => document.addEventListener("click", close, true));
    m.onclick = (e) => {
      const it = e.target.closest("[data-r]");
      if (it) { store.set("ss_region_pick", 1); if (st.slug) closeResort(); flyRegion(it.dataset.r); close(); return; }
      if (e.target.closest("[data-me]")) { close(); navigator.geolocation.getCurrentPosition((p) => map && map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 9, duration: 1400 }), () => toast("Location not available"), { maximumAge: 6e5, timeout: 10000 }); }
    };
  }

  // ------------------------------------------------------------------ account / Pro
  async function onAccount(S) {
    const was = st.pro;
    st.pro = SS.proHere ? SS.proHere(map && map.getCenter()) : !!S.pro;   // High Atlas lifetime: Pro only inside its scope
    if (st.pro && !st.proIdx) {
      try {
        const [g, grid] = await Promise.all([SS.api("/v1/g500/index"), SS.api("/v1/grid")]);
        st.proIdx = { g500: Object.fromEntries((g.domains || []).map((d) => [d.code, d])),
                      grid: Object.fromEntries((grid.domains || []).filter((d) => d.status === "ok").map((d) => [d.domain, d])) };
        const lo = addDays(DATA.today, -7), hi = addDays(DATA.today, 7), s = new Set(DATA.dates);
        for (const src of [st.proIdx.g500, st.proIdx.grid]) for (const d of Object.values(src)) for (const x of d.days || []) if (x.date >= lo && x.date <= hi) s.add(x.date);
        st.proDates = [...s].sort();
      } catch (e) { st.proIdx = null; st.proDates = null; if (e.down) toast("Pro data is updating, try again in a minute.", 5000); }
    }
    if (lockedDay(st.day)) st.day = DATA.today;     // Pro split: the shown day stays inside today -2 .. +2
    if (!st.pro) {
      if (["sat", ...FIELD_MODES].includes(st.main)) st.main = "depth";
      st.nw = 1;
      if (!DATA.dates.includes(st.day)) st.day = DATA.today;
    }
    if (was !== st.pro || st.pro) { drawDays(); drawLegend(); if (ready) renderMain(); }
    renderPanel();
    if (window.SSX) SSX.refresh();
  }
  const proLive = () => st.pro && st.proIdx;
  // Pro split (owner 2026-11-18, docs/TIERS.md, core.js SS.locked): free = today -2 .. today +2, locked cards / rows
  const lockedFc = () => !!(SS.locked && SS.locked("forecast_plus"));
  const lockedDay = (d) => !!(SS.dayLocked && SS.dayLocked(d, DATA.today));
  const lockedHist = () => !!(SS.locked && SS.locked("history"));
  // a locked card: the content blurred behind, one line + one button (tap = the Pro sales sheet)
  const proCard = (feature, src, title, line, btn, blurred) => '<div class="pcard" data-pro-lock="' + feature + '" data-src="' + src + '">' +
    '<div class="pblur" aria-hidden="true">' + (blurred || '<div class="skel" style="height:120px"></div>') + '</div><div class="pover"><span class="pro"><span class="ms f">lock</span>PRO</span>' +
    "<b>" + esc(I18N.t(title)) + "</b>" + (line ? '<small style="color:var(--ink2)">' + esc(I18N.t(line)) + "</small>" : "") +
    '<button class="btn ink" type="button">' + esc(I18N.t(btn)) + "</button></div></div>";
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pro-lock]");
    if (!b || !SS.proSell) return;
    e.preventDefault(); e.stopPropagation();
    SS.proSell(b.dataset.proLock, { src: b.dataset.src || b.dataset.proLock });
  }, true);
  const isStatic = (d) => DATA.dates.includes(d);

  // ------------------------------------------------------------------ timeline
  function dayLocked(d) {
    if (lockedDay(d)) return true;                  // Pro split (2026-11-18): beyond today +2 / before today -2
    if (st.pro) return false;
    if (st.main === "powder") return d !== DATA.today;
    return !isStatic(d);
  }
  function drawDays() {
    const box = $("days");
    const dates = proLive() && st.proDates ? st.proDates : Array.from({ length: 9 }, (_, i) => addDays(DATA.today, i - 4));
    box.innerHTML = (DATA.stale ? '<span class="updchip" title="' + esc(I18N.t("New snow pictures are on their way")) + '"><span class="ms">sync</span>' + esc(I18N.t("Updating…")) + "</span>" : "") + dates.map((d) => {
      const lk = dayLocked(d);
      const td = d === DATA.today;   // fix 0.9.34b: the chip says "Auj." in French ("Aujourd'hui" did not fit 44 px); full word read aloud
      return '<button class="chip' + (lk ? " locked" : "") + (td ? " today" : "") + '" data-d="' + d + '"' + (lk ? ' aria-disabled="true" aria-label="' + wd(d) + " " + dnum(d) + ', Pro"' : ' aria-pressed="' + (d === st.day) + '"' + (td ? ' aria-label="' + esc(I18N.t("Today") + " " + dnum(d)) + '"' : "")) + ">" +
        "<small>" + (td ? esc(todayChip()) : wd(d)) + "</small>" + dnum(d) + (lk ? '<span class="ms f lk">lock</span>' : "") + "</button>";
    }).join("");
    box.onclick = (e) => {
      const b = e.target.closest("[data-d]");
      if (!b) return;
      if (b.getAttribute("aria-disabled") === "true" && lockedDay(b.dataset.d)) SS.proSell("forecast_plus", { src: "day" });
      else if (b.getAttribute("aria-disabled") === "true") SS.upsell(st.main === "powder" ? "Powder on other days is in Pro" : "See 15 days of snow: the past week and the week ahead");
      else setDay(b.dataset.d);
    };
    const on = box.querySelector('[aria-pressed="true"]');
    if (on) box.scrollLeft = on.offsetLeft - box.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2;
  }
  function setDay(d) {
    if (lockedDay(d)) { SS.proSell("forecast_plus", { src: "day" }); return; }
    st.day = d;
    if (popup) popup.remove();
    document.querySelectorAll("#days [data-d]:not([aria-disabled])").forEach((b) => b.setAttribute("aria-pressed", b.dataset.d === d));
    // every free day is already on the map (the "deck", renderStatic): switching is an opacity change, no decode
    if (deckReady(d)) { deckShow(d); clearFine(); loadFine(); refreshS30(); } else renderMain();
    drawLegend(); drawPins(); drawBest();
    if (!st.slug && st.tab === "map") renderPanel();
    prefetchAround(d);
    if (window.SSX) SSX.onDay();
  }
  const deckKey = () => prod() + ":" + st.scale + ":" + nwin();
  const deckReady = (d) => !!(st.deck && ["depth", "powder"].includes(st.main) && !winTiles() && st.deck.key === deckKey() && st.deck.dates.includes(d) && st.deck.done.has(d));
  function deckShow(d, next, t) {       // t in [0,1): cross-fade from day d to day next (timeline scrub)
    if (!st.deck) return;
    // only the two days taking part stay visible; the others are switched off so a frame costs two layers
    for (const dd of st.deck.dates) {
      const op = dd === d ? 0.95 * (1 - (t || 0)) : dd === next ? 0.95 * t : 0;
      for (const r of DATA.regions) {
        const id = "m_" + r.code + "_" + dd;
        if (!map.getLayer(id)) continue;
        const vis = op > 0 ? "visible" : "none";
        if (map.getLayoutProperty(id, "visibility") !== vis) map.setLayoutProperty(id, "visibility", vis);
        if (op > 0) map.setPaintProperty(id, "raster-opacity", st.covered ? 0 : op);
      }
    }
  }
  // ------------------------------------------------------------------ "Sharp 30 m": the 30 m snow tiles (free, from z9) over the static picture
  const firstS30 = () => { const l = (map.getStyle().layers || []).find((x) => x.id.startsWith("m_s30_")); return l ? l.id : undefined; };
  function s30Day() {            // the tile day for the selected day, or null when the 30 m product has none
    const c = st.s30; if (!c || !c.enabled) return null;
    if ((c.days || []).includes(st.day)) return st.day;
    return st.day === DATA.today ? "latest" : null;
  }
  function addS30() {
    const c = st.s30, day = s30Day();
    if (!c || !day || st.s30fail || !st.over.s30 || st.main !== "depth" || !SS.S.api || firstS30()) { chip30(); return; }
    for (const d of c.domains || []) {
      addRaster("m_s30_" + d.code, SS.S.api + (c.tiles || "/v1/snow30/tiles/{product}/{day}/{z}/{x}/{y}.png").replace("{product}", c.product || "depth").replace("{day}", day),
        { bounds: d.bbox, srcMin: c.min_zoom || 9, srcMax: c.max_zoom || 14, min: c.min_zoom || 9, opacity: 0.95, tileSize: 256 });
    }
    chip30();
  }
  function removeS30() {
    st.s30loaded = false;
    for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_s30_"))) map.removeLayer(l.id);
    for (const id of Object.keys(map.getStyle().sources || {}).filter((x) => x.startsWith("m_s30_"))) map.removeSource(id);
  }
  function refreshS30() { if (!ready) return; removeS30(); if (isStatic(st.day)) addS30(); else chip30(); }
  function s30InView() {
    const c = st.s30; if (!c || !map || !firstS30() || map.getZoom() < (c.min_zoom || 9)) return false;
    const b = map.getBounds();
    return (c.domains || []).some((d) => d.bbox[0] < b.getEast() && d.bbox[2] > b.getWest() && d.bbox[1] < b.getNorth() && d.bbox[3] > b.getSouth());
  }
  function chip30() {            // legend chip + the swap: the 1 km / 500 m pictures fade out once the first 30 m tiles are on screen
    const on = s30InView();
    const e = $("chip30"); if (e) e.hidden = !on;
    const cover = on && st.s30loaded;
    if (cover === st.covered) return;
    st.covered = cover;
    for (const l of (map.getStyle().layers || []).filter((x) => x.type === "raster" && x.id.startsWith("m_") && !x.id.startsWith("m_s30_"))) {
      const vis = map.getLayoutProperty(l.id, "visibility") !== "none";
      if (vis) map.setPaintProperty(l.id, "raster-opacity", cover ? 0 : 0.95 * (st.monly ? 0.22 : 1));
    }
  }
  const s30Enabled = () => !!(SS.S.cfg && SS.S.cfg.snow30_enabled);     // owner switch (data/web_config.json): off = no 30 m anywhere
  async function loadS30() {
    if (!SS.S.api || !s30Enabled()) { st.s30 = null; return; }
    try { const c = await SS.api("/v1/config", { auth: false, timeout: 12000 }); st.s30 = c && c.snow30 && c.snow30.enabled ? c.snow30 : null; } catch { st.s30 = null; }
    if (st.s30) refreshS30();
  }
  async function s30Point(lat, lon) {     // "Sharp 30 m: 42 cm" for the point panel (null when not covered)
    if (!st.s30 || !SS.S.api) return null;
    try {
      const r = await SS.api("/v1/snow30/point?lat=" + lat + "&lon=" + lon, { auth: false, timeout: 12000 });
      return r && r.depth_cm != null && !(r.flags && r.flags.water) ? r : null;
    } catch { return null; }
  }
  function clearFine() {
    for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_f_"))) map.removeLayer(l.id);
    for (const id of Object.keys(map.getStyle().sources || {}).filter((x) => x.startsWith("m_f_"))) { map.removeSource(id); PICS.delete(id); }
  }
  function scrub(a, b, t) {             // fluid timeline: fade between two days that are both on the deck; else snap
    if (!deckReady(a) || (b && !deckReady(b))) { const d = t < 0.5 || !b ? a : b; if (d !== st.day) setDay(d); return; }
    for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_f_"))) map.setPaintProperty(l.id, "raster-opacity", 0);
    deckShow(a, b, t);
  }
  function settle(d) {                  // scrub released
    if (d !== st.day) { setDay(d); return; }
    if (deckReady(d)) { deckShow(d); for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_f_"))) map.setPaintProperty(l.id, "raster-opacity", 0.95); loadFine(); }
  }
  function prefetchAround(d) {     // the next / previous day open instantly (pictures decoded in the background)
    const i = DATA.dates.indexOf(d), p = prod();
    for (const k of [i + 1, i - 1]) {
      const dd = DATA.dates[k];
      if (!dd) continue;
      const run = () => DATA.regions.forEach((r) => { const x = r.days.find((y) => y.date === dd); if (x && x.ov[p]) coloured(BASE + x.ov[p], p); });
      if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1500 }); else setTimeout(run, 300);
    }
  }
  let playT = 0;
  function play() {
    const btn = $("play");
    if (playT) { clearInterval(playT); playT = 0; btn.innerHTML = '<span class="ms f">play_arrow</span>'; return; }
    const ds = [...document.querySelectorAll("#days [data-d]:not([aria-disabled])")].map((b) => b.dataset.d);
    if (ds.length < 2) return;
    btn.innerHTML = '<span class="ms f">pause</span>';
    playT = setInterval(() => { const i = ds.indexOf(st.day); setDay(ds[(i + 1) % ds.length]); }, 1400);
  }

  // ------------------------------------------------------------------ legend: scale + Clear / Sharp
  function drawLegend() {
    const L = $("legend");
    if (L && !L.dataset.nwWired) { L.dataset.nwWired = "1"; L.addEventListener("click", (e) => { const b = e.target.closest("[data-nw]"), rw = e.target.closest("[data-rw]"); if (b) { e.stopPropagation(); setNw(+b.dataset.nw); } if (rw) { e.stopPropagation(); setRainWin(+rw.dataset.rw); } }); }
    const mode = st.main;
    const when = st.day > DATA.today ? " · forecast" : "";
    const ramp = (title, stops, ticks) => "<b>" + title + when + '</b><div class="ramp">' + stops.map((s) => '<i style="background:rgb(' + s[1].join(",") + ')"></i>').join("") +
      '</div><div class="ramp-l">' + ticks.map((t) => "<span>" + t + "</span>").join("") + "</div>";
    const live = !isStatic(st.day);
    const ticks = (a) => a.map((v, i) => { const n = U.depN(v); return (n < 1 ? String(n) : fmt(n)) + (i === a.length - 1 ? "+ " + U.du() : ""); });
    let h = "";
    if (mode === "depth") {
      const m = st.scale;
      h = ramp("Snow depth", depthStops(), ticks(live ? [1, 25, 100, 400] : [1, m / 4, m / 2, m])).replace("</b>", ' <span class="chip30" id="chip30" hidden>30 m</span></b>');
      h += '<div class="row2">';            // v2: colour scale + Clear / Sharp live in the layers sheet only
    } else if (mode === "powder") {
      h = ramp(NW_TITLE[nwin()], newStops(), ticks(NW_TICKS[nwin()])) + nwSeg() + '<div class="row2">';
    } else if (mode === "sat") h = '<b>Latest clear view</b>' + (DATA.regions.find((r) => r.sat) ? '<small class="none" style="padding:0 0 4px;display:block">' + esc(I18N.t("Clear view up to") + " " + D(DATA.regions.find((r) => r.sat).sat.asof).toLocaleDateString(LOC, { day: "numeric", month: "short", timeZone: "UTC" })) + "</small>" : "") + '<div class="sw"><span><i style="background:#F6FAFF"></i>Snow</span><span><i style="background:#A0C4E4"></i>Patchy</span><span><i style="background:#96693E"></i>No snow</span><span><i style="background:#7D7D8A"></i>Cloud</span></div><div class="row2">';
    else if (mode === "wind") h = ramp("Wind at midday", WIND, [0, 20, 50, 100].map((v, i, a) => U.wv(v) + (i === a.length - 1 ? " " + U.wu() : ""))) + '<div class="row2">';
    else if (mode === "freeze") h = ramp("Freezing level", FREEZE, [0, 1500, 3000, 4500].map((v, i, a) => U.ev(v) + (i === a.length - 1 ? " " + U.eu() : ""))) + '<div class="row2">';
    else if (mode === "rain") {
      const w2 = st.nw === 2, rt = (mm) => (U.us() ? String(Math.round(mm / 25.4 * 10) / 10) : String(mm));
      h = ramp(w2 ? "Rain, 48 h" : "Rain, 24 h", w2 ? RAIN48 : RAIN, (w2 ? [1, 15, 60, 225] : [1, 10, 40, 150]).map((v, i, a) => rt(v) + (i === a.length - 1 ? "+ " + (U.us() ? "in" : "mm") : ""))) +
        '<div class="mini nwseg" role="group" aria-label="Rain period">' + [1, 2].map((w) => '<button data-rw="' + w + '" aria-pressed="' + ((st.nw === 2 ? 2 : 1) === w) + '">' + (w === 1 ? "24 h" : "48 h") + "</button>").join("") + '</div><div class="row2">';
    } else if (mode === "phase") h = ramp("Snow or rain", PHASE, ["Rain", "50 %", "Snow"]) + '<div class="row2">';
    else if (mode === "radar") h = st.radarCol ? '<b>Rain & snow now</b><div class="ramp">' + st.radarCol.map((c) => '<i style="background:rgb(' + c.rgba.slice(0, 3).join(",") + ')"></i>').join("") +
      '</div><div class="ramp-l"><span>' + esc(I18N.t("Light rain or snow")) + "</span><span>" + esc(I18N.t("Heavy")) + '</span></div><div class="row2">' : "<b>Rain & snow now</b><div class=\"row2\">";
    // v2: Clear / Sharp only in the layers sheet
    if (h) h += "</div>";
    if (st.over.stn && st.stations && st.stations.rows.length) h += (h ? '<div style="height:7px"></div>' : "") + '<div class="stnleg"><i class="stnring"></i><span>' + esc(I18N.t("Measured at a station")) + " (" + U.du() + ")</span></div>";
    if (st.over.snowmix) h += (h ? '<div style="height:7px"></div>' : "") + "<b>" + esc(I18N.t("Real vs artificial snow")) + '</b><div class="sw">' +
      '<span><i style="background:#1D4ED8"></i>80–100% ' + esc(I18N.t("Natural")) + "</span>" +
      '<span><i style="background:#0EA5E9"></i>50–79%</span>' +
      '<span><i style="background:#F59E0B"></i>20–49%</span>' +
      '<span><i style="background:#E11D48"></i>0–19% ' + esc(I18N.t("Artificial")) + "</span>" +
      '<span><i style="background:#94A3B8"></i>' + esc(I18N.t("No data")) + "</span></div>";
    if (st.over.aval) h += (h ? '<div style="height:7px"></div>' : "") + '<b>Avalanche danger</b><div class="sw">' + [1, 2, 3, 4, 5].map((k) => '<span><i style="background:' + AVAL[k] + '"></i>' + k + "</span>").join("") + "</div>";
    L.innerHTML = h; L.hidden = !h;
    if (map) chip30();
    L.onclick = (e) => {
      const s = e.target.closest("[data-scale]"), sh = e.target.closest("[data-sharp]");
      if (s) { st.scale = +s.dataset.scale; store.set("ss_scale", st.scale); drawLegend(); recolour(); }
      if (sh) { st.sharp = sh.dataset.sharp === "1"; store.set("ss_sharp", st.sharp); drawLegend(); setResampling(); }
    };
  }

  // ------------------------------------------------------------------ static pictures: codes -> colours on the page
  const CODES = new Map();
  function codesOf(url) {
    if (!CODES.has(url)) CODES.set(url, new Promise((ok) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
        const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0);
        const px = x.getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, a = new Uint8Array(n);
        for (let i = 0; i < n; i++) a[i] = px[i * 4];
        ok({ w: c.width, h: c.height, c: a });
      };
      im.onerror = () => ok(null);
      im.src = url;
    }));
    if (CODES.size > 160) CODES.delete(CODES.keys().next().value);
    return CODES.get(url);
  }
  const LUTS = {};
  function lut(p) {
    const key = p + ":" + st.scale + ":" + nwin();
    if (LUTS[key]) return LUTS[key];
    const t = new Uint8ClampedArray(256 * 4), stops = p === "d" ? depthStops() : newStops();
    if (p === "sat") {
      const COL = { 1: [236, 244, 255], 2: [150, 105, 62], 3: [140, 186, 228] };
      for (let c = 0; c < 255; c++) {
        const s0 = c & 3, age = c >> 2;
        if (s0 === 0) t.set([125, 125, 138, 90], c * 4);
        else t.set([...COL[s0], Math.max(110, 235 - 12 * age)], c * 4);
      }
      return (LUTS[key] = t);
    }
    for (let c = 1; c < 255; c++) {
      const v = p === "d" ? decDepth(c) : c;
      if (v < 1) continue;
      const col = rampAt(stops, v);
      t.set([col[0], col[1], col[2], 238], c * 4);
    }
    return (LUTS[key] = t);
  }
  function paint(cd, p) {
    const cv = document.createElement("canvas"); cv.width = cd.w; cv.height = cd.h;
    const x = cv.getContext("2d"), im = x.createImageData(cd.w, cd.h), L = lut(p), o = im.data, a = cd.c;
    for (let i = 0, n = a.length; i < n; i++) { const k = a[i] * 4; if (L[k + 3]) { const j = i * 4; o[j] = L[k]; o[j + 1] = L[k + 1]; o[j + 2] = L[k + 2]; o[j + 3] = L[k + 3]; } }
    x.putImageData(im, 0, 0);
    return cv;
  }
  const fineUrl = (r, d, p, cr, cc) => BASE + "snow/img/" + r.code + "/" + d + "_" + p + "_" + cr + "_" + cc + ".png";
  function chunkBox(r, cr, cc) {
    const L = r.lattice500, CH = r.chunk;
    const n = L.north - cr * CH * L.dlat, w = L.west + cc * CH * L.dlon;
    const rows = Math.min(CH, L.ny - cr * CH), cols = Math.min(CH, L.nx - cc * CH);
    return { n, s: n - rows * L.dlat, w, e: w + cols * L.dlon };
  }
  const corners = (b) => [[b.w, b.n], [b.e, b.n], [b.e, b.s], [b.w, b.s]];

  // ------------------------------------------------------------------ main layer
  function firstSymbol() { const l = (map.getStyle().layers || []).find((x) => x.type === "symbol"); return l ? l.id : undefined; }
  function beneath() { return map.getLayer("aval_fill") ? "aval_fill" : map.getLayer("pistes") ? "pistes" : firstSymbol(); }
  function clearMain() {
    st.deck = null;
    for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_"))) map.removeLayer(l.id);
    for (const id of Object.keys(map.getStyle().sources || {}).filter((x) => x.startsWith("m_"))) { map.removeSource(id); PICS.delete(id); }
  }
  // coloured picture per picture + colour scale (RGBA pixels, Web-Mercator rows), painted once and kept: the deck and
  // the scrub reuse it
  const BLOBS = new Map();
  function coloured(url, p) {           // -> { px: Uint32Array, w, h } | null
    const key = url + "|" + p + ":" + st.scale + ":" + nwin();
    if (!BLOBS.has(key)) BLOBS.set(key, codesOf(url).then((cd) => cd && rgba(paint(cd, p))));
    if (BLOBS.size > 200) BLOBS.delete(BLOBS.keys().next().value);
    return BLOBS.get(key);
  }
  const rgba = (cv) => ({ px: new Uint32Array(cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data.buffer), w: cv.width, h: cv.height });
  const rasterPaint = (op) => ({ "raster-opacity": st.covered ? 0 : op * (st.monly ? 0.22 : 1), "raster-opacity-transition": { duration: 300 }, "raster-fade-duration": 0, "raster-resampling": st.sharp ? "nearest" : "linear" });
  function setResampling() {
    for (const l of (map.getStyle().layers || []).filter((x) => x.id.startsWith("m_") && x.type === "raster")) map.setPaintProperty(l.id, "raster-resampling", st.sharp ? "nearest" : "linear");
  }
  function addCanvas(id, cv, coords, opt = {}) { addImage(id, cv, coords, opt); }

  // Every picture is served to MapLibre as ordinary 256 px raster tiles cut here, in the page (protocol sspic://).
  // MapLibre image sources lost whole tiles with 3D terrain on (owner 2026-11-27: Scandinavia blank north of 66.5 N,
  // the Pyrenees blank west of Greenwich, both with terrain on) and drew power-of-two pictures black with "nearest".
  // Pictures have Web-Mercator rows (tools/build_web.merc_rows, fieldPicture), so a tile is a plain pixel lookup.
  const PICS = new Map();               // source id -> { px, w, h, x0, x1, y0, y1 } (picture box in 0..1 Mercator)
  const mx = (lon) => (lon + 180) / 360, my = (lat) => 0.5 - mercY(lat) / (2 * Math.PI);
  // canvas -> PNG bytes (a plain canvas: OffscreenCanvas is missing on older iPhones)
  const pngOf = (cv) => new Promise((ok, ko) => cv.toBlob((b) => (b ? b.arrayBuffer().then(ok, ko) : ko(new Error("png"))), "image/png"));
  let EMPTY = null;                     // transparent 1 x 1 PNG for tiles with nothing to draw
  const empty = async () => { if (!EMPTY) { const c = document.createElement("canvas"); c.width = c.height = 1; c.getContext("2d"); EMPTY = await pngOf(c); } return EMPTY.slice(0); };
  async function picTile(params) {     // MapLibre protocol "sspic", registered in mkMap
    const m = /^sspic:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url), P = m && PICS.get(decodeURIComponent(m[1]));
    if (!P) return { data: await empty() };
    const z = +m[2], tx = +m[3], ty = +m[4], n = 2 ** z, T = 256;
    const im = new ImageData(T, T), o = new Uint32Array(im.data.buffer);
    const cols = new Int32Array(T);
    for (let i = 0; i < T; i++) { const f = ((tx + (i + 0.5) / T) / n - P.x0) / (P.x1 - P.x0); cols[i] = f >= 0 && f < 1 ? Math.floor(f * P.w) : -1; }
    let any = false;
    for (let j = 0; j < T; j++) {
      const f = ((ty + (j + 0.5) / T) / n - P.y0) / (P.y1 - P.y0);
      if (!(f >= 0 && f < 1)) continue;
      const row = Math.floor(f * P.h) * P.w;
      for (let i = 0; i < T; i++) { const c = cols[i]; if (c >= 0) { const v = P.px[row + c]; if (v) { o[j * T + i] = v; any = true; } } }
    }
    if (!any) return { data: await empty() };
    const cv = document.createElement("canvas"); cv.width = cv.height = T; cv.getContext("2d").putImageData(im, 0, 0);
    return { data: await pngOf(cv) };
  }
  // the picture as a raster tile source + layer; native zoom = where one tile pixel is about one picture pixel
  function addPic(id, pic, coords, opt = {}) {
    const W = coords[0][0], N = coords[0][1], E = coords[2][0], S = coords[2][1];
    const P = { ...pic, x0: mx(W), x1: mx(E), y0: my(N), y1: my(S) };
    PICS.set(id, P);
    const zn = Math.max(0, Math.min(14, Math.ceil(Math.log2(P.w / ((P.x1 - P.x0) * 256)))));
    map.addSource(id, { type: "raster", tiles: ["sspic://" + encodeURIComponent(id) + "/{z}/{x}/{y}"], tileSize: 256, bounds: [W, S, E, N], maxzoom: zn });
    map.addLayer({ id, type: "raster", source: id, minzoom: opt.min || 0, maxzoom: opt.max || 24, layout: { visibility: opt.hidden ? "none" : "visible" }, paint: rasterPaint(0.95) }, firstS30() || beneath());
  }
  function addImage(id, cv, coords, opt = {}) {
    if (map.getSource(id)) return;
    addPic(id, rgba(cv), coords, opt);
  }
  function addRaster(id, tiles, opt) {
    map.addSource(id, { type: "raster", tiles: [tiles], tileSize: opt.tileSize || 256, bounds: opt.bounds, minzoom: opt.srcMin || 0, maxzoom: opt.srcMax || 10, attribution: opt.attribution || "" });
    map.addLayer({ id, type: "raster", source: id, minzoom: opt.min || 0, maxzoom: opt.max || 24, paint: rasterPaint(opt.opacity || 0.9) }, beneath());
  }
  function renderMain() {
    if (!ready) return;
    st.gen++;
    clearMain();
    const mode = st.main;
    if (mode === "off") return;
    if (FIELD_MODES.includes(mode)) { renderField(mode); return; }
    if (mode === "radar") { renderRadar(); return; }
    if (mode === "sat") { renderSat(); return; }
    if (isStatic(st.day) && !winTiles()) { renderStatic(); return; }
    if (proLive()) renderLive(mode);
  }
  async function renderSat() {      // latest clear satellite view (free, static, same for every day)
    const gen = st.gen;
    await Promise.all(DATA.regions.filter((r) => r.sat).map(async (r) => {
      const cd = await codesOf(BASE + r.sat.img);
      if (cd && gen === st.gen) addCanvas("m_sat_" + r.code, paint(cd, "sat"), r.coords);
    }));
  }
  async function renderStatic() {
    // the deck: the selected day first, then every other free day of the same product at opacity 0, so the timeline
    // (chips, keys, scrub, play) only changes opacities afterwards: no decode, no upload, no layout shift
    const gen = st.gen, p = prod();
    const dates = DATA.dates.filter((d0) => DATA.regions.some((r) => { const d = r.days.find((x) => x.date === d0); return d && d.ov[p]; }));
    st.deck = { key: deckKey(), dates, done: new Set() };
    const addDay = async (d0) => {
      await Promise.all(DATA.regions.map(async (r) => {
        const d = r.days.find((x) => x.date === d0);
        if (!d || !d.ov[p]) return;
        const pic = await coloured(BASE + d.ov[p], p);
        const id = "m_" + r.code + "_" + d0;
        if (!pic || gen !== st.gen || map.getSource(id)) return;
        addPic(id, pic, r.coords, { hidden: d0 !== st.day });          // no max zoom: overscaled at z13-16
      }));
      if (gen === st.gen && st.deck) st.deck.done.add(d0);
    };
    await addDay(st.day);
    if (gen === st.gen) addS30();
    loadFine();
    // the other days only after the first complete render: MapLibre's "load" event (URL view, click wiring) waits
    // for every source, so adding 40 pictures up front would hold the whole page back
    if (!map.loaded()) await new Promise((ok) => { map.once("load", ok); setTimeout(ok, 15000); });
    const rest = dates.filter((d) => d !== st.day).sort((a, b) => Math.abs(D(a) - D(st.day)) - Math.abs(D(b) - D(st.day)));
    for (const d0 of rest) { if (gen !== st.gen) return; await addDay(d0); await new Promise((ok) => setTimeout(ok, 120)); }
    if (window.SSX && gen === st.gen) SSX.onDeck();
  }
  async function loadFine() {
    if (!ready || !isStatic(st.day) || winTiles() || !["depth", "powder"].includes(st.main) || map.getZoom() < 7) return;
    const gen = st.gen, p = prod(), b = map.getBounds();
    for (const r of DATA.regions) {
      if (!r.fine) continue;
      const d = r.days.find((x) => x.date === st.day);
      for (const [cr, cc] of (d && d.fine[p]) || []) {
        const bx = chunkBox(r, cr, cc), id = "m_f_" + r.code + "_" + cr + "_" + cc;
        if (bx.e < b.getWest() || bx.w > b.getEast() || bx.n < b.getSouth() || bx.s > b.getNorth() || map.getSource(id)) continue;
        // MapLibre draws late-added canvas sources black: hand the coloured chunk over as an image instead
        codesOf(fineUrl(r, st.day, p, cr, cc)).then((cd) => { if (cd && gen === st.gen) addImage(id, paint(cd, p), corners(bx), { min: 7 }); });
      }
    }
  }
  function recolour() { if (isStatic(st.day) && !winTiles()) renderMain(); stnRecolour(); }
  function renderLive(mode) {
    if (!proLive()) return;
    const A = SS.S.api, win = mode === "powder" && nwin() > 1 ? nwin() : 0;
    for (const code of new Set([...Object.keys(st.proIdx.g500), ...Object.keys(st.proIdx.grid)])) {
      const g = st.proIdx.g500[code], c = st.proIdx.grid[code];
      const gi = g ? g.days.findIndex((x) => x.date === st.day) : -1, ci = c ? c.days.findIndex((x) => x.date === st.day) : -1;
      if (mode === "sat") { if (gi >= 0) addRaster("m_" + code + "_f", A + "/v1/g500/" + code + "/tiles/obs/" + gi + "/{z}/{x}/{y}.png", { bounds: g.bbox, srcMin: 6, srcMax: 12, min: 6, opacity: 0.85 }); continue; }
      const nw = mode === "powder";
      // 48 h / 7 days on another day: the 500 m window tiles only (the 5 km grid has the 24 h snow alone)
      const wp = nw && win ? NW_G500[win] : null;
      if (wp) { if (gi >= 0 && (g.products || []).includes(wp)) addRaster("m_" + code + "_f", A + "/v1/g500/" + code + "/tiles/" + wp + "/" + gi + "/{z}/{x}/{y}.png", { bounds: g.bbox, srcMin: 6, srcMax: 12, min: 6 }); continue; }
      if (ci >= 0) addRaster("m_" + code + "_c", A + "/v1/grid/" + code + "/tiles/" + (nw ? "new_cm" : "depth_cm") + "_hd/" + ci + "/{z}/{x}/{y}.png", { bounds: c.bbox, srcMax: 10, max: gi >= 0 ? 6 : 24 });
      if (gi >= 0) addRaster("m_" + code + "_f", A + "/v1/g500/" + code + "/tiles/" + (nw ? "new" : "depth") + "/" + gi + "/{z}/{x}/{y}.png", { bounds: g.bbox, srcMin: 6, srcMax: 12, min: 6 });
    }
    if (mode === "sat" && map.getZoom() < 6) toast("Zoom in to see satellite snow");
    if (mode === "powder" && win && map.getZoom() < 6) toast("Zoom in to see 48 h and 7-day snow");
    else if (mode === "powder" && st.nw > 1 && !win) toast("No 48 h or 7-day snow for this day: showing 24 h");
  }
  async function renderField(kind) {
    const v = { wind: "wind", freeze: "freezing_level", rain: "rain", phase: "snow_ratio" }[kind], day = st.day, gen = st.gen;
    const daily = kind === "rain" || kind === "phase";
    let any = false;
    await Promise.all(DATA.regions.map(async (r) => {
      const dom = FIELD_DOM[r.code] || r.code.toLowerCase();
      if (st.fields[dom] === false) return;    // no fields for this region (ATLAS: 404 once, never asked again)
      try {
        const ix = st.fields[dom] || (st.fields[dom] = await SS.api("/v1/fields/" + dom + "/index"));
        if (daily && !(ix.vars || []).includes(v)) return;
        // midday by default; the timeline's hour row (expert.js) sets st.hour (0..23 UTC) for 3-hour steps.
        // Rain / snow or rain are daily: the index of the UTC day in ix.days
        let best = -1, bd = 1e18; const want = Date.parse(day + "T" + String(st.hour == null ? 12 : st.hour).padStart(2, "0") + ":00:00Z");
        if (daily) best = (ix.days || []).indexOf(day);
        else ix.times.forEach((t, i) => { const d = Math.abs(Date.parse(t) - want); if (d < bd && d <= 9 * 3600e3) { bd = d; best = i; } });
        if (best < 0) return;
        const key = dom + "/" + v + "/" + best;
        const f = st.fields[key] || (st.fields[key] = await SS.api("/v1/fields/" + dom + "/" + v + "/" + best + ".json"));
        if (gen !== st.gen) return;
        const pic = fieldPicture(ix, f, kind);
        addCanvas("m_fx_" + dom, pic.cv, pic.coords);
        st.fields["cur_" + dom] = { ix, f, kind };
        any = true;
      } catch (e) { if (e.status === 404 && st.fields[dom] === undefined) st.fields[dom] = false; else if (e.down) toast("Pro data is updating, try again in a minute."); }
    }));
    if (!any && gen === st.gen) toast(I18N.t(kind === "rain" ? "No rain forecast for this day" : kind === "phase" ? "No snow or rain forecast for this day" : kind === "wind" ? "No wind forecast for this day" : "No freezing level forecast for this day"));
  }
  function fieldVal(f, kind, r, c) {
    if (kind === "wind") { const u = f.u[r] && f.u[r][c], v = f.v[r] && f.v[r][c]; return u == null || v == null ? null : Math.hypot(u, v) * 3.6; }
    if (kind === "rain") { const a = st.nw === 2 && f.mm48 ? f.mm48 : f.mm, x = a[r] && a[r][c]; return x == null ? null : x; }
    if (kind === "phase") { const x = f.pct[r] && f.pct[r][c]; return x == null ? null : x; }
    const z = f.z[r] && f.z[r][c]; return z == null ? null : z;
  }
  function fieldPicture(ix, f, kind) {
    const nx = ix.lon.length, ny = ix.lat.length, dl = Math.abs(ix.lon[1] - ix.lon[0]) || 0.25, dt = Math.abs(ix.lat[0] - ix.lat[1]) || 0.25;
    const W = ix.lon[0] - dl / 2, E = ix.lon[nx - 1] + dl / 2, N = ix.lat[0] + dt / 2, S = ix.lat[ny - 1] - dt / 2;
    const k = 6, w = nx * k, h = ny * k, cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"), im = ctx.createImageData(w, h), yN = mercY(N), yS = mercY(S), stops = { wind: WIND, freeze: FREEZE, rain: st.nw === 2 ? RAIN48 : RAIN, phase: PHASE }[kind];
    for (let y = 0; y < h; y++) {
      const la = (2 * Math.atan(Math.exp(yN - (y + 0.5) / h * (yN - yS))) - Math.PI / 2) * 180 / Math.PI;
      const fr = Math.min(ny - 1.001, Math.max(0, (ix.lat[0] - la) / dt));
      for (let x = 0; x < w; x++) {
        const fc = Math.min(nx - 1.001, Math.max(0, (x + 0.5) / k - 0.5)), r0 = Math.floor(fr), c0 = Math.floor(fc), tr = fr - r0, tc = fc - c0;
        const q = [fieldVal(f, kind, r0, c0), fieldVal(f, kind, r0, c0 + 1), fieldVal(f, kind, r0 + 1, c0), fieldVal(f, kind, r0 + 1, c0 + 1)];
        const wq = [(1 - tr) * (1 - tc), (1 - tr) * tc, tr * (1 - tc), tr * tc];
        let v;
        if (kind === "phase") {
          // smooth edges: the 1 mm mask is the interpolated day total, the share the mean of the corners that have one
          const m = [f.mm[r0] && f.mm[r0][c0], f.mm[r0] && f.mm[r0][c0 + 1], f.mm[r0 + 1] && f.mm[r0 + 1][c0], f.mm[r0 + 1] && f.mm[r0 + 1][c0 + 1]];
          if (m.some((z) => z == null) || m.reduce((s2, z, k2) => s2 + z * wq[k2], 0) < (f.min_mm || 1)) continue;
          let sw = 0, sv = 0;
          q.forEach((z, k2) => { if (z != null) { sw += wq[k2]; sv += z * wq[k2]; } });
          if (sw <= 0) continue;
          v = sv / sw;
        } else {
          if (q.some((z) => z == null)) continue;
          v = q[0] * wq[0] + q[1] * wq[1] + q[2] * wq[2] + q[3] * wq[3];
        }
        const col = rampAt(stops, v), o = (y * w + x) * 4;
        if (kind === "rain" && v < stops[0][0]) continue;          // dry: transparent
        im.data[o] = col[0]; im.data[o + 1] = col[1]; im.data[o + 2] = col[2]; im.data[o + 3] = 190;
      }
    }
    ctx.putImageData(im, 0, 0);
    return { cv, coords: [[W, N], [E, N], [E, S], [W, S]] };
  }
  // open radar (LIVE-DATA 2026-11-03, /v1/radar/open): NOAA NEXRAD over the US + EUMETNET OPERA over Europe, frames
  // aligned from the newest (frame k = each network's k-th newest picture), one tile layer per network and frame,
  // shown by opacity. RainViewer removed (owner 2026-11-09): no fallback, the open radar or "not available"
  async function renderRadar() {
    try {
      let frames = null;
      try {
        const o = await SS.api("/v1/radar/open", { auth: false, timeout: 15000 });
        const ls = o && o.available ? (o.layers || []).filter((l) => l.frames && l.frames.length) : [];
        if (o && o.colours && o.colours.length) { st.radarCol = o.colours; drawLegend(); }
        if (ls.length) {
          const n = Math.min(8, ...ls.map((l) => l.frames.length));
          const abs = (t) => (/^https?:/.test(t) ? t : SS.S.api + t);
          frames = Array.from({ length: n }, (_, k) => {
            const parts = ls.map((l) => ({ id: l.id, f: l.frames[l.frames.length - n + k], bbox: l.bbox, max: l.max_zoom || 9, ts: l.tile_size || 256 }));
            return { time: Math.max(...parts.map((p) => p.f.time)), parts: parts.map((p) => ({ id: p.id, tiles: abs(p.f.tiles), bounds: p.bbox, srcMax: p.max, tileSize: p.ts })) };
          });
        }
      } catch { frames = null; }
      if (!frames || !frames.length) { st.radar = false; toast("Radar is not available right now"); return; }
      st.radar = true;
      if (st.main !== "radar") return;
      st.radarFrames = frames;
      st.frame = st.radarFrames.length - 1;
      radarFrame(st.frame);
      if (window.SSX) SSX.onDay();
    } catch { toast(I18N.t("Couldn't load the radar.")); }
  }
  function radarFrame(i) {              // the last ~1-2 h of radar, shown by opacity (neighbours preloaded)
    if (!st.radarFrames || st.main !== "radar") return;
    st.frame = i;
    st.radarFrames.forEach((f, k) => f.parts.forEach((p) => {
      const id = "m_radar_" + k + "_" + p.id;
      if (!map.getLayer(id) && (k === i || Math.abs(k - i) <= 1)) addRaster(id, p.tiles, { tileSize: p.tileSize, srcMax: p.srcMax, bounds: p.bounds, opacity: k === i ? 0.7 : 0 });
      if (map.getLayer(id)) map.setPaintProperty(id, "raster-opacity", k === i ? 0.7 : 0);
    }));
  }

  // ------------------------------------------------------------------ overlays (pistes, avalanche, resort pins)
  function addOverlaySources() {
    const fc = { type: "FeatureCollection", features: [] };
    if (map.getSource("pistes")) return;
    map.addSource("pistes", { type: "geojson", data: fc });
    map.addLayer({ id: "pistes", type: "line", source: "pistes", minzoom: 9, layout: { visibility: "none", "line-cap": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 14, 3],
        "line-color": ["case", ["==", ["get", "kind"], "lift"], "#333333", ["match", ["get", "difficulty"], "novice", "#0B7A53", "easy", "#1463F3", "intermediate", "#D7263D", "advanced", "#111111", "expert", "#111111", "freeride", "#E58A00", "#7A8590"]] } }, firstSymbol());
    map.addSource("aval", { type: "geojson", data: fc });
    map.addLayer({ id: "aval_fill", type: "fill", source: "aval", layout: { visibility: "none" },
      paint: { "fill-color": ["match", ["get", "lvl"], 1, AVAL[1], 2, AVAL[2], 3, AVAL[3], 4, AVAL[4], 5, AVAL[5], "rgba(0,0,0,0)"], "fill-opacity": 0.45 } }, "pistes");
    map.addLayer({ id: "aval_line", type: "line", source: "aval", layout: { visibility: "none" }, paint: { "line-color": "rgba(11,18,32,.35)", "line-width": 0.6 } }, "pistes");
    map.addSource("pt", { type: "geojson", data: fc });
    map.addLayer({ id: "pt", type: "circle", source: "pt", paint: { "circle-radius": 7, "circle-color": "#0B1220", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    // zoomed out: the best places to ski today (top 5 per region), ranked badges, tap -> resort panel
    map.addSource("best", { type: "geojson", data: fc });
    map.addLayer({ id: "best", type: "circle", source: "best", maxzoom: 7,
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 7, 6, 11], "circle-color": ["case", [">=", ["get", "nw"], 5], "#1463F3", "#0B1220"],
        "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "best_lbl", type: "symbol", source: "best", maxzoom: 7,
      layout: { "text-field": ["concat", ["get", "rk"], ""], "text-size": 11, "text-font": ["Noto Sans Bold"], "text-allow-overlap": true },
      paint: { "text-color": "#fff" } });
    map.addLayer({ id: "best_name", type: "symbol", source: "best", minzoom: 4, maxzoom: 7,
      layout: { "text-field": ["get", "t"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#0B1220", "text-halo-color": "#fff", "text-halo-width": 1.8 } });
    for (const id of ["best", "best_lbl", "best_name"]) {
      map.on("click", id, (e) => { const f = e.features && e.features[0]; if (f) { st.stayClick = Date.now(); openResort(f.properties.s); } });
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    }
    // measured snow at stations (free, static snow/stations.json): depth-coloured pill badges "42 cm" with the station
    // name + elevation under them from z8.5, 50 km clusters (max depth, count) at z5-8, the 10 deepest per region
    // below z5, a "+12" chip for >= 5 cm since yesterday. Added before the resort pins so resort labels win collisions.
    pillImages();
    map.addSource("stn", { type: "geojson", data: fc, cluster: true, clusterRadius: 46, clusterMaxZoom: 7,
      clusterProperties: { max: ["max", ["get", "d"]] } });
    map.addSource("stn_top", { type: "geojson", data: fc });
    map.addSource("stn_hi", { type: "geojson", data: fc });
    map.addSource("pt_line", { type: "geojson", data: fc });
    const svis = { visibility: st.over.stn ? "visible" : "none" };
    const nameText = ["format", ["get", "nu"], { "font-scale": 0.9, "text-font": ["literal", ["Noto Sans Bold"]] }, "\n", {}, ["get", "el"], { "font-scale": 0.86, "text-color": "#8A94A6" }];
    // the badge ("42 cm" in a depth-coloured pill) is the icon, the name + elevation the optional text: a station
    // without room for its badge is dropped whole, a badge without room for its name keeps the badge
    const badge = (id, src, min, max, dField, filter, text) => map.addLayer({ id, type: "symbol", source: src, minzoom: min, maxzoom: max, ...(filter ? { filter } : {}),
      layout: { ...svis, "icon-image": badgeExpr(dField), "icon-anchor": "center", "text-field": text, "text-size": 11.5, "text-font": ["Noto Sans Regular"], "text-anchor": "top",
        "text-offset": [0, 1.25], "text-optional": true, "text-max-width": 9, "text-letter-spacing": 0.05, "text-padding": 1, "symbol-sort-key": ["-", 2000, ["get", dField]] },
      paint: { "text-color": "#4B5563", "text-halo-color": "#ffffff", "text-halo-width": 1.4, "icon-opacity": ["case", ["to-boolean", ["get", "old"]], 0.42, 1],
        "text-opacity": ["case", ["to-boolean", ["get", "old"]], 0.55, 1] } });
    badge("stn_top", "stn_top", 0, 5, "d", null, nameText);
    badge("stn_cl", "stn", 5, 8.5, "max", ["all", ["has", "point_count"], [">=", ["get", "max"], 1]], ["concat", "× ", ["get", "point_count"]]);
    badge("stn_badge", "stn", 5, 24, "d", ["all", ["!", ["has", "point_count"]], [">=", ["get", "d"], 1]], nameText);
    map.setLayoutProperty("stn_badge", "text-field", ["step", ["zoom"], "", 8.5, nameText]);
    map.addLayer({ id: "stn_new", type: "symbol", source: "stn", minzoom: 8, filter: ["all", ["!", ["has", "point_count"]], [">=", ["get", "n2"], 5]],
      layout: { ...svis, "icon-image": "pill_new", "icon-text-fit": "both", "icon-text-fit-padding": [0, 3, 0, 3], "text-field": ["concat", "+", ["get", "n2s"]], "text-font": ["Noto Sans Bold"], "text-size": 10,
        "text-offset": [1.3, -1.5], "text-anchor": "bottom-left", "icon-allow-overlap": true, "text-allow-overlap": true, "icon-ignore-placement": true, "text-ignore-placement": true },
      paint: { "text-color": "#ffffff" } });
    map.addLayer({ id: "pt_line", type: "line", source: "pt_line", paint: { "line-color": "#1463F3", "line-width": 1.6, "line-dasharray": [2, 2] } });
    map.addLayer({ id: "stn_hi", type: "circle", source: "stn_hi", paint: { "circle-radius": 20, "circle-color": "rgba(20,99,243,.12)", "circle-stroke-color": "#1463F3", "circle-stroke-width": 2.5 } });
    for (const id of ["stn_badge", "stn_top"]) {
      map.on("click", id, (e) => { const f = e.features && e.features[0]; if (!f) return; st.stayClick = Date.now(); stnCard(f.properties.i, false); });
      map.on("mouseenter", id, (e) => { map.getCanvas().style.cursor = "pointer"; const f = e.features && e.features[0]; if (f && matchMedia("(hover:hover)").matches && !popupPinned) stnCard(f.properties.i, true); });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; if (popup && popupHover) { popup.remove(); popup = null; } });
    }
    map.on("click", "stn_cl", (e) => { const f = e.features && e.features[0]; if (!f) return; st.stayClick = Date.now(); map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(map.getZoom() + 2.5, 10), duration: 700 }); });
    map.on("mouseenter", "stn_cl", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "stn_cl", () => { map.getCanvas().style.cursor = ""; });
    // real vs artificial snow % layer (free, static snow/snow_mix.json; unknown resorts = GREY #94A3B8)
    map.addSource("smx", { type: "geojson", data: fc });
    const mvis = { visibility: st.over.snowmix ? "visible" : "none" };
    map.addLayer({ id: "smx_unk", type: "circle", source: "smx", minzoom: 3, maxzoom: 7.5, filter: ["==", ["get", "k"], 0],
      layout: mvis, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2.5, 7, 4.5], "circle-color": "#94A3B8", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2, "circle-opacity": 0.85 } });
    map.addLayer({ id: "smx_dot", type: "circle", source: "smx", minzoom: 3, maxzoom: 6.5, filter: ["==", ["get", "k"], 1],
      layout: mvis, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 3.5, 6.5, 6.5],
        "circle-color": ["step", ["get", "np"], "#E11D48", 20, "#F59E0B", 50, "#0EA5E9", 80, "#1D4ED8"],
        "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
    map.addLayer({ id: "smx_badge", type: "symbol", source: "smx", minzoom: 6.5,
      layout: { ...mvis, "icon-image": ["get", "ic"], "icon-anchor": "center", "icon-padding": 3,
        "symbol-sort-key": ["case", ["==", ["get", "k"], 1], ["get", "ord"], 10000],
        "text-field": ["step", ["zoom"], "", 9, ["get", "n"]], "text-size": 11, "text-font": ["Noto Sans Bold"],
        "text-anchor": "top", "text-offset": [0, 1.15], "text-optional": true, "text-max-width": 9 },
      paint: { "text-color": ["case", ["==", ["get", "k"], 1], "#0B1220", "#64748B"], "text-halo-color": "#ffffff", "text-halo-width": 1.4 } });
    for (const id of ["smx_badge", "smx_dot", "smx_unk"]) {
      map.on("click", id, (e) => { const f = e.features && e.features[0]; if (!f) return; st.stayClick = Date.now(); smxCard(f.properties.i, false); });
      map.on("mouseenter", id, (e) => { map.getCanvas().style.cursor = "pointer"; const f = e.features && e.features[0]; if (f && matchMedia("(hover:hover)").matches && !popupPinned) smxCard(f.properties.i, true); });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; if (popup && popupHover) { popup.remove(); popup = null; } });
    }
    map.addSource("stays", { type: "geojson", data: fc });
    // stay chip (owner 2026-11-03): one HTML chip under the resort nearest the view centre (drawStays) -> stayChipClick
    // resort pins: a value chip ("42 cm" with the depth colour as a dot) on a pointer, sized by the resort's size (km of
    // pistes) and placed in that order so the big resorts win collisions; the name under it only when there is room;
    // "+N" chip for fresh snow; a soft halo under the hovered pin; dark / light chip follows the page theme
    map.addSource("pins", { type: "geojson", data: fc });
    map.addSource("pin_hover", { type: "geojson", data: fc });
    map.addLayer({ id: "pin_halo", type: "circle", source: "pin_hover", paint: { "circle-radius": 26, "circle-color": "rgba(20,99,243,.14)", "circle-blur": 0.6 } });
    map.addLayer({ id: "pins", type: "circle", source: "pins", minzoom: 7, filter: ["!", ["has", "v"]],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 2.5, 10, 4.5], "circle-color": "#0B1220", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5, "circle-opacity": 0.7 } });
    map.addLayer({ id: "pin_lbl", type: "symbol", source: "pins", minzoom: 10, filter: ["!", ["has", "v"]],
      layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-offset": [0, 0.9], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#4B5563", "text-halo-color": "#fff", "text-halo-width": 1.4 } });
    map.addLayer({ id: "pin_chip", type: "symbol", source: "pins", minzoom: 7, filter: ["has", "v"],
      layout: { "icon-image": ["concat", "pin", ["get", "th"], "_", ["to-string", ["get", "v"]]], "icon-anchor": "bottom", "icon-padding": 6,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 7, ["*", 0.82, ["get", "sz"]], 10, ["*", 0.95, ["get", "sz"]], 13, ["get", "sz"]],
        "symbol-sort-key": ["-", 100000, ["get", "km"]], "text-field": ["step", ["zoom"], "", 9.5, ["get", "n"]], "text-font": ["Noto Sans Bold"], "text-size": 12,
        "text-anchor": "top", "text-offset": [0, 0.35], "text-optional": true, "text-max-width": 9, "text-letter-spacing": 0.02 },
      paint: { "text-color": "#0B1220", "text-halo-color": "#ffffff", "text-halo-width": 1.5 } });
    map.addLayer({ id: "pin_new", type: "symbol", source: "pins", minzoom: 8, filter: ["all", ["has", "v"], [">=", ["get", "nw"], 3]],
      layout: { "icon-image": "pill_new", "icon-text-fit": "both", "icon-text-fit-padding": [0, 3, 0, 3], "text-field": ["concat", "+", ["get", "nws"]], "text-font": ["Noto Sans Bold"], "text-size": 10,
        "text-offset": [1.4, -3.4], "text-anchor": "bottom-left", "icon-allow-overlap": true, "text-allow-overlap": true, "icon-ignore-placement": true, "text-ignore-placement": true },
      paint: { "text-color": "#ffffff" } });
    for (const id of ["pins", "pin_lbl", "pin_chip"]) {
      map.on("mouseenter", id, (e) => { map.getCanvas().style.cursor = "pointer"; const f = e.features && e.features[0]; if (f) map.getSource("pin_hover").setData(f); });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; map.getSource("pin_hover").setData(fc); });
    }
    // powder bubbles (map mode "New snow"): sized and coloured by the fresh snow, the number inside, top 3 with a glow
    map.addSource("pow", { type: "geojson", data: fc });
    map.addLayer({ id: "pow", type: "symbol", source: "pow", minzoom: 4,
      layout: { "icon-image": ["concat", "pw", ["case", ["<=", ["get", "rk"], 3], "g", ""], U.us() ? "u" : "", "_", ["to-string", ["get", "n"]]], "icon-size": ["interpolate", ["linear"], ["zoom"], 4, ["*", 0.7, ["interpolate", ["linear"], ["get", "n"], 1, 0.8, 30, 1, 80, 1.2]], 8, ["*", 0.9, ["interpolate", ["linear"], ["get", "n"], 1, 0.8, 30, 1, 80, 1.2]], 12, ["interpolate", ["linear"], ["get", "n"], 1, 0.8, 30, 1, 80, 1.2]],
        "symbol-sort-key": ["-", 1000, ["get", "n"]], "text-field": ["step", ["zoom"], "", 8, ["get", "t"]], "text-font": ["Noto Sans Bold"], "text-size": 11.5, "text-anchor": "top", "text-offset": [0, 1.9], "text-optional": true, "text-max-width": 9 },
      paint: { "text-color": "#0B1220", "text-halo-color": "#ffffff", "text-halo-width": 1.5 } });
    map.on("click", "pow", (e) => { const f = e.features && e.features[0]; if (f) { st.stayClick = Date.now(); openResort(f.properties.s); } });
    map.on("mouseenter", "pow", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "pow", () => { map.getCanvas().style.cursor = ""; });
  }
  // pin / bubble images (2x), one per value and theme, drawn on demand
  const PINS = new Set();
  const isDarkTheme = () => document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  function pinImage(v, th) {
    const id = "pin" + th + "_" + v;
    if (PINS.has(id) || !map) return;
    const c = document.createElement("canvas"), g = c.getContext("2d"), dark = th[0] === "d", vs = U.dep(v), un = U.du();
    g.font = "650 28px Inter, system-ui, sans-serif"; const tw = Math.ceil(g.measureText(vs).width);
    g.font = "550 19px Inter, system-ui, sans-serif"; const uw = Math.ceil(g.measureText(un).width);
    const W = 16 + 12 + 8 + tw + 4 + uw + 16 + 8, H = 44 + 10 + 10, R = 16; c.width = W; c.height = H;
    g.shadowColor = "rgba(11,18,32,.28)"; g.shadowBlur = 8; g.shadowOffsetY = 3;
    g.fillStyle = dark ? "#F4F6FA" : "#0B1220"; roundRect(g, 4, 2, W - 8, 44, R); g.fill();
    g.beginPath(); g.moveTo(W / 2 - 7, 45); g.lineTo(W / 2 + 7, 45); g.lineTo(W / 2, 54); g.closePath(); g.fill();
    g.shadowColor = "transparent";
    g.fillStyle = depthCol(v); g.beginPath(); g.arc(4 + 16 + 6, 24, 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 1.5; g.stroke();
    g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = dark ? "#0B1220" : "#ffffff";
    g.font = "650 28px Inter, system-ui, sans-serif"; g.fillText(vs, 4 + 16 + 12 + 8, 25);
    g.fillStyle = dark ? "#4B5563" : "#C5CEDA"; g.font = "550 19px Inter, system-ui, sans-serif"; g.fillText(un, 4 + 16 + 12 + 8 + tw + 4, 26);
    map.addImage(id, g.getImageData(0, 0, W, H), { pixelRatio: 2 });
    PINS.add(id);
  }
  function bubbleImage(n, glow) {
    const id = "pw" + (glow ? "g" : "") + (U.us() ? "u" : "") + "_" + n;
    if (PINS.has(id) || !map) return;
    const c = document.createElement("canvas"), g = c.getContext("2d"), S = 72, pad = glow ? 14 : 6, W = S + pad * 2; c.width = c.height = W;
    const col = rampAt(NEW, n);
    if (glow) { g.shadowColor = "rgba(" + col.join(",") + ",.75)"; g.shadowBlur = 16; }
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(W / 2, W / 2, S / 2, 0, Math.PI * 2); g.fill();
    g.shadowColor = "transparent";
    g.fillStyle = "rgb(" + col.join(",") + ")"; g.beginPath(); g.arc(W / 2, W / 2, S / 2 - 2.5, 0, Math.PI * 2); g.fill();
    g.textBaseline = "middle"; g.textAlign = "center"; g.fillStyle = n >= 20 ? "#ffffff" : "#0B1220";
    g.font = "700 24px Inter, system-ui, sans-serif"; g.fillText("+" + U.dep(n), W / 2, W / 2 + 1);
    map.addImage(id, g.getImageData(0, 0, W, W), { pixelRatio: 2 });
    PINS.add(id);
  }
  // ------------------------------------------------------------------ measured snow at stations
  // snow/stations.json rows [lat, lon, name, elev_m, depth_cm, time_utc, network, url, new_cm]; stations_hist.json 14-day series
  let stnLoad = null, histLoad = null, popupHover = false, popupPinned = false;
  const STN_LAYERS = ["stn_top", "stn_cl", "stn_badge", "stn_new"];
  function loadStations() {
    if (!stnLoad) stnLoad = SS.getJSON(BASE + "snow/stations.json?v=" + DATA.digest).catch(() => ({ rows: [] })).then((j) => { st.stations = j; refreshStations(); fillMeasured(); if ($("legend")) drawLegend(); return j; });
    return stnLoad;
  }
  function loadHist() {
    if (!histLoad) histLoad = SS.getJSON(BASE + "snow/stations_hist.json?v=" + DATA.digest).catch(() => ({ dates: [], rows: [] })).then((j) => { st.stnHist = j; return j; });
    return histLoad;
  }
  const depthCol = (v) => "rgb(" + rampAt(depthStops(), v).join(",") + ")";
  // badge images: "42 cm" baked into a depth-coloured pill (8 px radius, 1.2 px white rim), one image per depth value
  // and colour scale ("b<scale>_<cm>"); the "+12" new-snow chip is a stretchable plain pill
  const BADGES = new Set();
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function pillImages() {
    if (map.hasImage("pill_new")) return;
    const W = 72, H = 56, R = 16, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
    g.fillStyle = "#fff"; roundRect(g, 6, 6, W - 12, H - 12, R + 2.5); g.fill(); g.fillStyle = "#1463F3"; roundRect(g, 8.5, 8.5, W - 17, H - 17, R); g.fill();
    map.addImage("pill_new", g.getImageData(0, 0, W, H), { pixelRatio: 2, stretchX: [[R + 8, W - R - 8]], stretchY: [[R + 8, H - R - 8]], content: [10, 10, W - 10, H - 10] });
    BADGES.clear();
  }
  const badgeKey = () => "b" + st.scale + (U.us() ? "u" : "") + "_";
  function badgeImage(d) {
    const id = badgeKey() + d;
    if (BADGES.has(id) || !map) return;
    // 2026-11-09 "a CLEAR layer": a round measuring-station badge (depth colour, dark ring, white halo) with the number,
    // so it never looks like a resort chip (pointer pill) or a count bubble: the number with its unit under it
    const c = document.createElement("canvas"), g = c.getContext("2d"), txt = U.dep(d), F = "700 24px Inter, system-ui, sans-serif";
    g.font = F;
    const tw = Math.ceil(g.measureText(txt).width), R = Math.max(26, tw / 2 + 11), W = Math.ceil(2 * R + 12), H = W;
    c.width = W; c.height = H; g.textAlign = "center"; g.textBaseline = "middle";
    const disc = (r, col) => { g.beginPath(); g.arc(W / 2, H / 2, r, 0, 2 * Math.PI); g.fillStyle = col; g.fill(); };
    disc(R + 5, "#ffffff"); disc(R + 1.5, "#1F2A44"); disc(R - 3, depthCol(d));
    g.fillStyle = d < depthStops()[3][0] ? "#0B1220" : "#ffffff";
    g.font = F; g.fillText(txt, W / 2, H / 2 - 4);
    g.font = "600 14px Inter, system-ui, sans-serif"; g.fillText(U.du(), W / 2, H / 2 + 14);
    map.addImage(id, g.getImageData(0, 0, W, H), { pixelRatio: 2 });
    BADGES.add(id);
  }
  const badgeExpr = (field) => ["concat", badgeKey(), ["to-string", ["get", field]]];
  function stnRecolour() {
    if (!ready || !map.getLayer("stn_badge") || !st.stations) return;
    for (const r of st.stations.rows) badgeImage(r[4]);
    for (const [id, f] of [["stn_top", "d"], ["stn_cl", "max"], ["stn_badge", "d"]]) map.setLayoutProperty(id, "icon-image", badgeExpr(f));
  }
  const inBox = (c, lat, lon) => lon >= c[0][0] && lon <= c[1][0] && lat <= c[0][1] && lat >= c[2][1];
  async function drawStations() {
    if (!ready || !map.getSource("stn")) return;
    const j = await loadStations();
    pillImages();
    for (const r of j.rows) badgeImage(r[4]);
    const feat = (r, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r[1], r[0]] },
      properties: { i, n: r[2], nu: r[2].toUpperCase(), e: r[3] || 0, el: r[3] ? U.elev(r[3]) : "", d: r[4], tm: r[5], u: r[7] || "", n2: r[8] || 0, n2s: U.dep(r[8] || 0), old: stnAgeH(r[5]) > STN_STALE_H } });
    map.getSource("stn").setData({ type: "FeatureCollection", features: j.rows.map(feat) });
    const top = [];
    for (const r of DATA.regions) {
      const c = r.coords; if (!c) continue;
      top.push(...j.rows.map((x, i) => [x, i]).filter(([x]) => inBox(c, x[0], x[1])).sort((p, q) => q[0][4] - p[0][4]).slice(0, 10).map(([x, i]) => feat(x, i)));
    }
    map.getSource("stn_top").setData({ type: "FeatureCollection", features: top });
    for (const id of STN_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", st.over.stn ? "visible" : "none");
    refreshStations();
  }
  const STN_STALE_H = 36;                // older readings are dimmed on the map and flagged in the card
  const stnAgeH = (tm) => { const t = Date.parse(tm); return isNaN(t) ? 0 : (Date.now() - t) / 3.6e6; };
  const stnAgo = (tm) => { const h = stnAgeH(tm); if (!tm || isNaN(Date.parse(tm))) return ""; const f = (k, n) => I18N.t(k).replace("{a}", n);
    return h < 1 ? f("measured {a} min ago", Math.max(1, Math.round(h * 60))) : h < 48 ? f("measured {a} h ago", Math.round(h)) : f("measured {a} days ago", Math.round(h / 24)); };
  const stnTime = (tm) => { const t = new Date(tm); return isNaN(t) ? "" : (tm.slice(0, 10) === DATA.today ? t.toLocaleTimeString(LOC, { hour: "2-digit", minute: "2-digit" }) : t.toLocaleDateString(LOC, { day: "numeric", month: "short" })); };
  const newChip = (n) => (n >= 1 ? '<em class="nw"><span class="ms">arrow_upward</span>+' + U.dep(n) + "</em>" : "");
  function sparkline(i) {        // 14-day depth of one station (from stations_hist.json)
    const h = st.stnHist; if (!h || !h.rows[i]) return "";
    const v = h.rows[i], W = 220, H = 44, n = v.length, max = Math.max(5, ...v.filter((x) => x != null));
    const X = (k) => (n > 1 ? (k / (n - 1)) * (W - 8) + 4 : W / 2), Y = (x) => H - 4 - (x / max) * (H - 12);
    let d = "", pen = false, last = null;
    v.forEach((x, k) => { if (x == null) { pen = false; return; } d += (pen ? "L" : "M") + X(k).toFixed(1) + "," + Y(x).toFixed(1); pen = true; last = k; });
    if (!d) return "";
    return '<svg class="spark" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true"><path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>' +
      (last != null ? '<circle cx="' + X(last) + '" cy="' + Y(v[last]) + '" r="3" fill="var(--ink)"/>' : "") +
      '<text x="' + (W - 2) + '" y="10" text-anchor="end" class="lbl">' + U.depth(max) + "</text></svg>" +
      '<div class="line" style="font-size:11.5px">' + esc(I18N.t("Last {a} days").replace("{a}", n)) + "</div>";
  }
  function stnCardHtml(i) {
    const r = st.stations.rows[i], h = stnAgeH(r[5]), net = (st.stations.networks || {})[r[6]];
    return '<div class="pv stn' + (h > STN_STALE_H ? " old" : "") + '"><span class="k"><span class="ms">sensors</span>' + esc(I18N.t("Measuring station")) + " · " + esc(stnAgo(r[5])) + '</span>' +
      '<div class="stnhead"><i class="chip" style="background:' + depthCol(r[4]) + '"></i><b class="dep">' + cmS(r[4]) + "</b>" + newChip(r[8]) + "</div>" +
      '<div class="stnname" data-noi18n>' + esc(r[2]) + "</div>" + (r[3] ? '<div class="line light">' + U.elev(r[3]) + "</div>" : "") +
      (r[8] != null ? '<div class="line">' + esc(I18N.t("New snow, 24 h")) + ": <b>" + U.depth(r[8]) + "</b></div>" : "") +
      '<div id="stnSpark">' + sparkline(i) + "</div>" +
      '<p class="stnnote">' + esc(I18N.t(h > STN_STALE_H ? "Older reading: the snow may have changed since." : "Measured at one point: the snow around it can differ.")) + "</p>" +
      (r[7] || (net && net.url) ? '<a class="near" href="' + esc(r[7] || net.url) + '" target="_blank" rel="noopener">' + esc(net && net.provider ? net.provider + " · " + I18N.t("Station page") : I18N.t("Station page")) + "</a>" : "") + "</div>";
  }
  function stnCard(i, hover) {   // hover card (desktop) or pinned card (tap / table row)
    const r = st.stations && st.stations.rows[i]; if (!r) return;
    if (popup) popup.remove();
    popupHover = !!hover; popupPinned = !hover;
    popup = new LIB.Popup({ closeButton: !hover, closeOnClick: !hover, maxWidth: "280px", offset: 16, className: hover ? "hovercard" : "" }).setLngLat([r[1], r[0]]).setHTML(stnCardHtml(i)).addTo(map);
    popup.on("close", () => { popupPinned = false; popupHover = false; });
    if (!st.stnHist) loadHist().then(() => { const e = $("stnSpark"); if (e && popup) e.innerHTML = sparkline(i); });
  }
  // ------------------------------------------------------------------ real vs artificial snow % layer
  // snow/snow_mix.json rows: [slug, name, lat, lon, nat_pct|null, art_pct|null, conf(h/m/l/u), nat_cm, art_cm, rep_cm, srcs, open]
  const SMX_LAYERS = ["smx_unk", "smx_dot", "smx_badge"];
  const SMX_IMGS = new Set();
  let smxLoad = null, smxBySlug = null;
  const smxCol = (p) => (p == null ? "#94A3B8" : p >= 80 ? "#1D4ED8" : p >= 50 ? "#0EA5E9" : p >= 20 ? "#F59E0B" : "#E11D48");
  function loadSnowMix() {
    if (!smxLoad) smxLoad = SS.getJSON(BASE + "snow/snow_mix.json?v=" + DATA.digest)
      .catch(() => (SS.S.api ? SS.getJSON(SS.S.api.replace(/\/$/, "") + "/v1/snow-mix").catch(() => ({ rows: [] })) : { rows: [] }))
      .then((j) => {
        st.snowMix = j || { rows: [] };
        smxBySlug = {};
        (st.snowMix.rows || []).forEach((r, i) => { smxBySlug[r[0]] = [r, i]; });
        if ($("legend")) drawLegend();
        return st.snowMix;
      });
    return smxLoad;
  }
  function smxBadgeImage(natPct) {
    const id = natPct == null ? "smx_u" : "smx_" + natPct;
    if (!map || (SMX_IMGS.has(id) && map.hasImage(id))) return id;
    const c = document.createElement("canvas"), g = c.getContext("2d");
    const txt = natPct == null ? "?" : natPct + "%";
    const W = natPct == null ? 44 : 74, H = 40;
    c.width = W; c.height = H;
    g.fillStyle = "#ffffff"; roundRect(g, 1, 1, W - 2, H - 2, H / 2); g.fill();
    g.fillStyle = smxCol(natPct); roundRect(g, 4, 4, W - 8, H - 8, (H - 8) / 2); g.fill();
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = natPct != null && natPct >= 20 && natPct < 50 ? "#0B1220" : "#ffffff";
    g.font = "700 20px Inter, system-ui, sans-serif";
    g.fillText(txt, W / 2, H / 2 + 1);
    map.addImage(id, g.getImageData(0, 0, W, H), { pixelRatio: 2 });
    SMX_IMGS.add(id);
    return id;
  }
  async function drawSnowMix() {
    if (!ready || !map.getSource("smx")) return;
    if (!st.over.snowmix) {
      for (const id of SMX_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      return;
    }
    const j = await loadSnowMix();
    smxBadgeImage(null);
    const ordMap = { h: 1, m: 2, l: 3, u: 9 };
    const feats = (j.rows || []).map((r, i) => {
      const known = r[4] != null;
      const ic = smxBadgeImage(r[4]);
      return { type: "Feature", geometry: { type: "Point", coordinates: [r[3], r[2]] },
        properties: { i, s: r[0], n: r[1], k: known ? 1 : 0, np: known ? r[4] : -1, ic, ord: (ordMap[r[6]] || 9) * 1000 + i } };
    });
    map.getSource("smx").setData({ type: "FeatureCollection", features: feats });
    for (const id of SMX_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
  }
  function smxCardHtml(r, meta) {
    const known = r[4] != null;
    const srcMap = (meta && meta.sources) || {};
    const srcs = (r[10] || []).map((k) => (srcMap[k] && srcMap[k].name) || k);
    const confLbl = r[6] === "h" ? "High" : r[6] === "m" ? "Medium" : r[6] === "l" ? "Estimated" : "Unknown";
    if (!known) {
      return '<div class="pv"><span class="k"><span class="ms">ac_unit</span>' + esc(I18N.t("Real vs artificial snow")) + "</span>" +
        '<div class="stnname" style="margin:4px 0">' + esc(r[1]) + "</div>" +
        '<div class="smxbar"></div><div class="smxnums"><span class="unk">' + esc(I18N.t("Unknown (no data)")) + "</span></div>" +
        '<p class="stnnote">' + esc(I18N.t("No live report or verified snow data available for this resort yet.")) + "</p>" +
        '<button class="near linkbtn" data-open="' + esc(r[0]) + '">' + esc(I18N.t("Open resort")) + " →</button></div>";
    }
    const depths = [];
    if (r[7] != null) depths.push(esc(I18N.t("Natural")) + ": <b>" + U.depth(Math.round(r[7])) + "</b>");
    if (r[8] != null) depths.push(esc(I18N.t("Artificial")) + ": <b>" + U.depth(Math.round(r[8])) + "</b>");
    if (r[9] != null) depths.push("Base: <b>" + U.depth(Math.round(r[9])) + "</b>");
    return '<div class="pv"><span class="k"><span class="ms">ac_unit</span>' + esc(I18N.t("Real vs artificial snow")) + " · " + esc(confLbl) + "</span>" +
      '<div class="stnname" style="margin:4px 0">' + esc(r[1]) + "</div>" +
      '<div class="smxbar"><span class="nat" style="width:' + r[4] + '%"></span><span class="art" style="width:' + r[5] + '%"></span></div>' +
      '<div class="smxnums"><span class="nat">' + r[4] + "% " + esc(I18N.t("Natural")) + '</span><span class="art">' + r[5] + "% " + esc(I18N.t("Artificial")) + "</span></div>" +
      (depths.length ? '<div class="line" style="margin-top:6px">' + depths.join(" · ") + "</div>" : "") +
      (srcs.length ? '<p class="stnnote">' + esc(srcs.join(" · ")) + (meta && meta.date ? " · " + esc(meta.date) : "") + "</p>" : "") +
      '<button class="near linkbtn" data-open="' + esc(r[0]) + '">' + esc(I18N.t("Open resort")) + " →</button></div>";
  }
  function smxCard(i, hover) {
    const r = st.snowMix && st.snowMix.rows && st.snowMix.rows[i]; if (!r) return;
    if (popup) popup.remove();
    popupHover = !!hover; popupPinned = !hover;
    popup = new LIB.Popup({ closeButton: !hover, closeOnClick: !hover, maxWidth: "290px", offset: 16, className: hover ? "hovercard" : "" })
      .setLngLat([r[3], r[2]]).setHTML(smxCardHtml(r, st.snowMix)).addTo(map);
    popup.on("close", () => { popupPinned = false; popupHover = false; });
    const b = popup.getElement() && popup.getElement().querySelector("[data-open]");
    if (b) b.onclick = () => { if (popup) popup.remove(); openResort(b.dataset.open); };
  }
  function resortMixCard(slug) {
    loadSnowMix().then((j) => {
      const el = $("rMix");
      if (!el || st.slug !== slug) return;
      const hit = smxBySlug && smxBySlug[slug];
      if (!hit) { el.innerHTML = ""; return; }
      const r = hit[0], known = r[4] != null;
      const srcMap = (j && j.sources) || {};
      const srcs = (r[10] || []).map((k) => (srcMap[k] && srcMap[k].name) || k);
      const confLbl = r[6] === "h" ? "Live + stations" : r[6] === "m" ? "Verified" : r[6] === "l" ? "Modelled" : I18N.t("No data");
      if (!known) {
        el.innerHTML = '<div class="smxcard"><div class="smxhd"><span>' + esc(I18N.t("Real vs artificial snow")) + '</span><span class="smxconf">' + esc(confLbl) + '</span></div>' +
          '<div class="smxbar"></div><div class="smxnums"><span class="unk">' + esc(I18N.t("Unknown (no data)")) + "</span></div></div>";
        return;
      }
      el.innerHTML = '<div class="smxcard"><div class="smxhd"><span>' + esc(I18N.t("Real vs artificial snow")) + '</span><span class="smxconf">' + esc(confLbl) + "</span></div>" +
        '<div class="smxbar"><span class="nat" style="width:' + r[4] + '%"></span><span class="art" style="width:' + r[5] + '%"></span></div>' +
        '<div class="smxnums"><span class="nat">' + r[4] + "% " + esc(I18N.t("Natural")) + (r[7] != null ? " (" + U.depth(Math.round(r[7])) + ")" : "") +
        '</span><span class="art">' + r[5] + "% " + esc(I18N.t("Artificial")) + (r[8] != null ? " (" + U.depth(Math.round(r[8])) + ")" : "") + "</span></div>" +
        (srcs.length ? '<div class="smxmeta">' + esc(srcs.join(" · ")) + (j && j.date ? " · " + esc(j.date) : "") + "</div>" : "") + "</div>";
    });
  }
  // the stations in view as a table in the panel (desktop) / bottom sheet (phone): deepest first, a row flies there
  function stationsHtml(hideEmpty) {
    if (!st.over.stn || !map) return "";        // no map (web view without WebGL): no "in view" table
    if (hideEmpty !== undefined) st.stnHideEmpty = !!hideEmpty;
    if (!st.stations) { loadStations(); return '<div id="stnbox"></div>'; }
    const b = map.getBounds();
    const rows = st.stations.rows.map((r, i) => [r, i]).filter(([r]) => r[0] >= b.getSouth() && r[0] <= b.getNorth() && r[1] >= b.getWest() && r[1] <= b.getEast())
      .sort((a, c) => c[0][4] - a[0][4]);
    let h = '<div id="stnbox"><h2 class="h2">Measured snow in view</h2>';
    if (!rows.length) return st.stnHideEmpty ? '<div id="stnbox"></div>' : h + '<p class="none">No measuring station in this view.</p></div>';
    const t = rows[0][0];
    h += '<div class="stntop"><div><div class="over">Deepest measured</div><b data-noi18n>' + esc(t[2]) + '</b><small>' + (t[3] ? U.elev(t[3]) + " · " : "") + esc(stnTime(t[5])) + "</small></div>" +
      '<span class="val" data-stn="' + rows[0][1] + '"><i class="chip" style="background:' + depthCol(t[4]) + '"></i><b>' + cmS(t[4]) + "</b>" + newChip(t[8]) + "</span></div>" +
      '<div class="mini" role="group" aria-label="Map layers"><button data-monly aria-pressed="' + st.monly + '"><span class="ms">sensors</span>Measured only</button></div>';
    // v3: 3 columns that fit the 368 px panel (name with height · time under it | depth + new | link)
    h += '<table class="fc stn stn3"><thead><tr><th>Station</th><th class="n">Depth</th><th><span class="sr">Station page</span></th></tr></thead><tbody>' +
      rows.slice(0, 30).map(([r, i]) => '<tr data-stn="' + i + '"><td class="nm"><i class="chip" style="background:' + depthCol(r[4]) + '"></i><span class="sn"><b data-noi18n title="' + esc(r[2]) + '">' + esc(r[2]) + "</b><small>" +
        esc([r[3] ? U.elev(r[3]) : "", stnTime(r[5])].filter(Boolean).join(" · ")) + '</small></span></td><td class="n"><b>' + U.dep(r[4]) + "</b> " + U.du() + (newChip(r[8]) ? "<br>" + newChip(r[8]) : "") + "</td><td>" +
        (r[7] ? '<a href="' + esc(r[7]) + '" target="_blank" rel="noopener" title="Station page" aria-label="Station page" data-stop><span class="ms">open_in_new</span></a>' : "") + "</td></tr>").join("") +
      "</tbody></table>" + (rows.length > 30 ? '<p class="none">' + esc(I18N.t("Showing the 30 deepest of {a} stations in view").replace("{a}", rows.length)) + "</p>" : "");
    return h + "</div>";
  }
  function bindStations(box) {
    box.querySelectorAll("[data-stn]").forEach((tr) => { tr.onclick = (e) => {
      if (e.target.closest("[data-stop]")) return;
      const r = st.stations.rows[+tr.dataset.stn]; if (!r) return;
      st.stayClick = Date.now();
      map.flyTo({ center: [r[1], r[0]], zoom: Math.max(map.getZoom(), 11), duration: 900 });
      stnCard(+tr.dataset.stn, false);
      if (innerWidth <= 760) setSheet("peek");
    }; });
    box.querySelectorAll("[data-stnfly]").forEach((el) => { el.onclick = () => { const r = st.stations.rows[+el.dataset.stnfly]; if (!r) return; map.flyTo({ center: [r[1], r[0]], zoom: Math.max(map.getZoom(), 11), duration: 900 }); stnCard(+el.dataset.stnfly, false); }; });
    const mo = box.querySelector("[data-monly]");
    if (mo) mo.onclick = () => { st.monly = !st.monly; store.set("ss_monly", st.monly ? 1 : 0); mo.setAttribute("aria-pressed", st.monly); renderMain(); };
  }
  function refreshStations() {           // on map move: only the table section is rewritten (no panel flicker)
    const box = $("stnbox");
    if (!box || st.slug || st.tab !== "map" || !map) return;
    const h = stationsHtml();
    if (!h) { box.remove(); return; }
    box.outerHTML = h;
    bindStations($("pbody"));
  }
  // nearest measuring station to a modelled value: within 25 km and 36 h; when two are within 5 km of each other the one
  // in the same elevation band (± 400 m) wins
  const kmLL = (a1, o1, a2, o2) => { const q = Math.sin((a2 - a1) * Math.PI / 360) ** 2 + Math.cos(a1 * Math.PI / 180) * Math.cos(a2 * Math.PI / 180) * Math.sin((o2 - o1) * Math.PI / 360) ** 2; return 12742 * Math.asin(Math.sqrt(q)); };
  function nearestStation(lat, lon, refElev) {
    if (!st.stations) return undefined;
    const fresh = Date.now() - 36 * 3600e3, c = [];
    st.stations.rows.forEach((r, i) => {
      if (Math.abs(r[0] - lat) > 0.25 || Math.abs(r[1] - lon) > 0.4) return;
      const t = Date.parse(r[5]); if (isNaN(t) || t < fresh) return;
      const km = kmLL(lat, lon, r[0], r[1]); if (km <= 25) c.push({ r, i, km });
    });
    if (!c.length) return null;
    c.sort((a, b) => a.km - b.km);
    let best = c[0];
    if (refElev != null && c.length > 1 && c[1].km - c[0].km <= 5 && c[0].r[3] && c[1].r[3] && Math.abs(c[0].r[3] - refElev) > 400 && Math.abs(c[1].r[3] - refElev) <= 400) best = c[1];
    return best;
  }
  const kmText = (km) => U.dist(km) + " away";
  function measuredHtml(lat, lon, refElev, short) {
    const n = nearestStation(lat, lon, refElev);
    if (n === undefined) return '<p class="measured" data-measured="' + lat + "," + lon + "," + (refElev == null ? "" : refElev) + "," + (short ? 1 : 0) + '"></p>';
    if (!n) return '<p class="measured none">' + esc(I18N.tu("No measurement within {a} km", U.kmN(25))) + "</p>";
    const r = n.r, dE = refElev != null && r[3] ? Math.round((r[3] - refElev) / 10) * 10 : null;
    return '<p class="measured" data-stnfly="' + n.i + '"><span class="k">Measured nearby</span> <i class="chip" style="background:' + depthCol(r[4]) + '"></i><b><span data-noi18n>' + esc(r[2]) + "</span> " + U.depth(r[4]) + "</b>" +
      (short ? " · " + kmText(n.km) : " · " + (r[3] ? U.elev(r[3]) + " · " : "") + kmText(n.km) + " · " + esc(stnTime(r[5])) +
        (dE != null && Math.abs(dE) >= 50 ? " · " + esc(I18N.tu(dE > 0 ? "{a} m higher" : "{a} m lower", U.ev(Math.abs(dE)))) : "")) + "</p>";
  }
  function fillMeasured() {              // placeholders written before stations.json had arrived
    document.querySelectorAll("[data-measured]").forEach((el) => { const [la, lo, e, sh] = el.dataset.measured.split(","); el.outerHTML = measuredHtml(+la, +lo, e === "" ? null : +e, sh === "1"); });
    bindStations($("pbody"));
  }
  function showMeasuredLink(pt, n) {     // tapped point -> dashed line to its nearest station + highlighted badge
    if (!map || !map.getSource("pt_line")) return;
    const r = n && n.r;
    map.getSource("pt_line").setData(r ? { type: "Feature", geometry: { type: "LineString", coordinates: [[pt.lon, pt.lat], [r[1], r[0]]] } } : { type: "FeatureCollection", features: [] });
    map.getSource("stn_hi").setData(r ? { type: "Feature", geometry: { type: "Point", coordinates: [r[1], r[0]] } } : { type: "FeatureCollection", features: [] });
  }
  const DEMC = new Map();
  async function elevAt(lat, lon, z = 11) {      // ground height from the relief tiles (one 256 px tile, cached)
    const n = 2 ** z, x = Math.floor((lon + 180) / 360 * n), yf = (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n, y = Math.floor(yf), key = z + "/" + x + "/" + y;
    if (!DEMC.has(key)) DEMC.set(key, new Promise((ok) => { const im = new Image(); im.crossOrigin = "anonymous";
      im.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.drawImage(im, 0, 0); ok(g.getImageData(0, 0, 256, 256).data); };
      im.onerror = () => ok(null); im.src = DEM.tiles[0].replace("{z}", z).replace("{x}", x).replace("{y}", y); }));
    const d = await DEMC.get(key); if (!d) return null;
    const px = Math.min(255, Math.floor(((lon + 180) / 360 * n - x) * 256)), py = Math.min(255, Math.floor((yf - y) * 256)), i = (py * 256 + px) * 4;
    return Math.round(d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768);
  }
  async function drawBest() {
    if (!ready || !map.getSource("best")) return;
    const feats = [];
    for (const r of DATA.regions) {
      const d = r.days.find((y) => y.date === st.day) || r.days.find((y) => y.date === DATA.today);
      (d ? d.top.slice(0, 5) : []).forEach((t, i) => {
        const x = BY[t.slug]; if (!x) return;
        feats.push({ type: "Feature", geometry: { type: "Point", coordinates: [x.lon, x.lat] }, properties: { s: t.slug, rk: i + 1, nw: t.new_cm || 0,
          t: t.name + " · " + U.depth(t.depth_cm) + (t.new_cm >= 1 ? " +" + U.dep(t.new_cm) : "") } });
      });
    }
    map.getSource("best").setData({ type: "FeatureCollection", features: feats });
  }
  // the lodging chip on the map: bed glyph, "Stays near <resort>", "see prices" + Partner. Stay22 gives partners no
  // listing / price data in the browser (its Direct Travel API needs an approved server key, sign-ups paused, no
  // storing), so no hotel name or price is invented here. Tap -> the resort panel with the Stays map open.
  let stayMk = null;
  // contextual "Stays" entry points (Powder hero, Where-to-ski cards, point panel, map chip): open the resort panel with
  // the Stays card scrolled into view; the card then counts load / view / click under the placement it came from
  const staysOn = () => !!stayModule(0, 0, "", "x");
  function openStays(slug, via) {
    if (!slug || !BY[slug]) return;
    SS.hit("/ad/stay22/" + via + "/tap", "stay22");
    st.openStays = true; st.staysVia = via;
    if (st.slug === slug) { renderPanel(); } else openResort(slug);
    if (innerWidth <= 760) setSheet("full");
  }
  function stayChipClick(x) {
    st.stayClick = Date.now();
    if (x.slug && BY[x.slug] && staysOn()) { openStays(x.slug, "mapchip"); return; }
    const u = stayHref(x.lat, x.lon, x.short, "mappin"), other = stayMapHref(x.lat, x.lon, x.short);
    if (!u) return;
    if (popup) popup.remove();
    popup = new LIB.Popup({ closeButton: true, maxWidth: "260px", offset: 14 }).setLngLat([x.lon, x.lat]).setHTML('<div class="pv staycard"><span class="k">' +
      esc(I18N.tu("Stays near {a}", x.short)) + ' · <span class="partner">Partner</span></span><div class="line">' + esc(D(st.day > DATA.today ? st.day : DATA.today).toLocaleDateString(LOC, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })) +
      '</div><div class="acts3" style="margin-top:8px"><a class="btn ink" target="_blank" rel="sponsored noopener" href="' + esc(u) + '">' + esc(I18N.t("Book")) + "</a>" +
      (other ? '<a class="btn tonal" target="_blank" rel="sponsored noopener" href="' + esc(other) + '">' + esc(I18N.t("See other deals")) + "</a>" : "") + "</div></div>").addTo(map);
  }
  function stayChip(x) {
    if (!x) { if (stayMk) { stayMk.remove(); stayMk = null; } return; }
    if (stayMk && stayMk._slug === x.slug) return;
    if (stayMk) stayMk.remove();
    const el = document.createElement("button");
    el.className = "staychip"; el.type = "button";
    el.setAttribute("aria-label", I18N.tu("Stays near {a}", x.short));
    const nm = x.short;                // CSS ellipsis (v3): a JS slice cut names mid-word and broke right-to-left text
    el.innerHTML = '<span class="sci" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3 6a1 1 0 0 1 2 0v7h6V9a1 1 0 0 1 1-1h6a3 3 0 0 1 3 3v7a1 1 0 0 1-2 0v-2H5v2a1 1 0 0 1-2 0V6Zm4.5 6a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z"/></svg></span>' +
      '<span class="sct"><b><bdi>' + esc(I18N.tu("Stays near {a}", nm)) + '</bdi></b><small>' + esc(I18N.t("Places to stay · see prices")) + '</small></span><span class="partner">' + esc(I18N.t("Partner")) + "</span>";
    el.addEventListener("click", (e) => { e.stopPropagation(); stayChipClick(x); });
    stayMk = new LIB.Marker({ element: el, anchor: document.documentElement.dir === "rtl" ? "right" : "left", offset: [document.documentElement.dir === "rtl" ? -16 : 16, -10] }).setLngLat([x.lon, x.lat]).addTo(map);
    el.setAttribute("aria-label", I18N.tu("Stays near {a}", x.short));       // the map library sets "Map marker"
    stayMk._slug = x.slug;
  }
  async function drawStays() {
    if (!ready || !map.getSource("stays")) return;
    const res = await RES.catch(() => null);
    const on = st.over.stays && !SS.staysHidden() && res && map.getZoom() >= 11;
    // owner rule: never more than one stay chip on screen -> the resort nearest the centre of the view
    let best = null;
    if (on) {
      const c = map.getCenter(), b = map.getBounds(), k = Math.cos(c.lat * Math.PI / 180);
      let bd = 1e9;
      for (const x of res.rows) {
        if (x.lon < b.getWest() || x.lon > b.getEast() || x.lat < b.getSouth() || x.lat > b.getNorth()) continue;
        const d = Math.hypot((x.lon - c.lng) * k, x.lat - c.lat);
        if (d < bd) { bd = d; best = x; }
      }
    }
    map.getSource("stays").setData({ type: "FeatureCollection", features: best ? [{ type: "Feature",
      geometry: { type: "Point", coordinates: [best.lon, best.lat] }, properties: { n: best.short, s: best.slug } }] : [] });
    stayChip(best);
    autoStays();
  }
  // ---- geomarketing: "Sleep near the best snow" auto card (owner 2026-11-09 "show them automatically on the map").
  // When the map settles (z 4-11, no resort open), the 1-3 resorts IN VIEW with the best snow (depth + 3 x the biggest
  // new-snow day of the next 7) get a compact Sponsored card + a bed pin next to each resort. Dates are prefilled: the
  // night before the powder day (>= 5 cm new forecast), else the next weekend; a future day picked on the timeline wins.
  // Book = Stay22 Allez deep link (no third-party load, no cookie from us -> no consent needed; new tab only on click),
  // campaign snowscope_web_map_auto. Frequency: X collapses it to a small "Stays" pill (auto card back after 24 h, 7 days
  // after the 3rd close); Pro / ad-free / "Places to stay" layer off -> nothing. Beacons /ad/stay22/map_auto/view
  // (visible 1 s, once per resort set), /click (core.js, data-s22) + /resort/<slug>, /dismiss, /reopen, /more,
  // /ad/stay22/map_pin/tap and /ad/stay22/map_auto_name/tap (openStays).
  const SA_KEY = "ss_sauto", SA_DAY = 864e5;
  let saEl = null, saT = 0, saPins = [], saSet = "", saViewT = 0;
  const saOn = () => !!(SS.S.cfg && SS.S.cfg.stay22 && SS.S.cfg.stay22.link) && !SS.S.pro && !SS.S.noAds && !SS.staysHidden() && st.over.stays;
  const saState = () => { const v = get(SA_KEY, null); return v && typeof v === "object" ? v : { t: 0, n: 0 }; };
  const saMuted = () => { const v = saState(); return v.t && Date.now() - v.t < (v.n >= 3 ? 7 : 1) * SA_DAY; };
  function saWeekend() {          // Friday -> Sunday of the coming weekend (Saturday: the next one), local calendar
    const t = stayToday(), dow = D(t).getUTCDay(), add = dow === 6 ? 6 : dow === 0 ? 5 : (5 - dow + 7) % 7;
    return [addDays(t, add), addDays(t, add + 2)];
  }
  function saDates(res, x) {      // -> [checkin, checkout, powderDay|null]
    const t = stayToday();
    if (st.day && st.day > t) return [addDays(st.day, -1) >= t ? addDays(st.day, -1) : st.day, addDays(st.day, 1), st.day];
    let pd = null, pv = 0;
    res.dates.forEach((d, i) => { if (d < t || d > addDays(t, 7)) return; const v = (x.snow[i] || [])[1] || 0; if (v > pv) { pv = v; pd = d; } });
    if (pd && pv >= 5) { const cin = addDays(pd, -1) >= t ? addDays(pd, -1) : pd; return [cin, addDays(pd, 1), pd]; }
    const [a, b] = saWeekend(); return [a, b, null];
  }
  function saLink(x, cin, cout) {
    const c = SS.S.cfg.stay22, lang = String(I18N.lang || "en").toLowerCase();
    const place = [stayClean(x.short) || x.short, String(x.country || "").split(/\s*\/\s*/)[0]].filter(Boolean).join(", ");
    const v = { lat: x.lat.toFixed(4), lon: x.lon.toFixed(4), place, checkin: cin, checkout: cout, adults: "2", lang: lang === "ar" ? "fr" : lang };
    return c.link.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? encodeURIComponent(v[k]) : m)).replace("campaign=snowscope_web", "campaign=snowscope_web_map_auto");
  }
  function saPick(res) {
    // never empty (owner 2026-11-09): snowy resorts in view, else any resort in view, else the best snow anywhere
    const b = map.getBounds(), t = stayToday(), i0 = res.dates.indexOf(st.day > t ? st.day : DATA.today), snowy = [], view = [], all = [];
    const wrap = b.getEast() - b.getWest() >= 360;
    for (const x of res.rows) {
      const s = x.snow[i0 >= 0 ? i0 : 0] || [], dep = s[0] || 0;
      let nmax = 0;
      res.dates.forEach((d, i) => { if (d >= t && d <= addDays(t, 7)) nmax = Math.max(nmax, (x.snow[i] || [])[1] || 0); });
      const r = { x, dep, nnow: s[1] || 0, nmax, sc: dep + 3 * nmax + Math.min(x.km || 0, 150) * 0.05 };
      all.push(r);
      if (!wrap && (x.lon < b.getWest() || x.lon > b.getEast()) || x.lat < b.getSouth() || x.lat > b.getNorth()) continue;
      view.push(r);
      if (dep >= 5 || nmax >= 3) snowy.push(r);
    }
    const out = snowy.length ? snowy : view.length ? view : all, seenN = new Set();   // two areas of one resort: once
    return out.sort((a, b2) => b2.sc - a.sc).filter((r) => { const k = String(r.x.short).toLowerCase(); if (seenN.has(k)) return false; seenN.add(k); return true; }).slice(0, 3);
  }
  function saClearPins() { saPins.forEach((m) => m.remove()); saPins = []; }
  function saPinsFor(list) {
    saClearPins();
    if (map.getZoom() < 6.5) return;
    const rtl = document.documentElement.dir === "rtl";
    list.forEach((r, k) => {
      const el = document.createElement("button");
      el.type = "button"; el.className = "sapin"; el.dataset.slug = r.x.slug;
      el.setAttribute("aria-label", I18N.tu("Stays near {a}", r.x.short) + " · " + I18N.t("Sponsored"));
      el.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M3 6a1 1 0 0 1 2 0v7h6V9a1 1 0 0 1 1-1h6a3 3 0 0 1 3 3v7a1 1 0 0 1-2 0v-2H5v2a1 1 0 0 1-2 0V6Zm4.5 6a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z"/></svg><i>' + (k + 1) + "</i>";
      el.addEventListener("click", (e) => { e.stopPropagation(); st.stayClick = Date.now(); openStays(r.x.slug, "map_pin"); });
      // beside the resort's value chip (anchored bottom-centre, about 60 px wide), never on top of it
      saPins.push(new LIB.Marker({ element: el, anchor: rtl ? "right" : "left", offset: [rtl ? -32 : 32, -14] }).setLngLat([r.x.lon, r.x.lat]).addTo(map));
    });
  }
  function saHide() { if (saEl) saEl.hidden = true; saClearPins(); }
  function saPill() {
    saEl.className = "sauto pill"; saEl.hidden = false;
    saEl.innerHTML = '<button type="button" class="sareopen" aria-label="' + esc(I18N.t("Places to stay") + " · " + I18N.t("Sponsored")) + '"><span class="ms f">hotel</span><span>Stays</span></button>';
    saEl.querySelector(".sareopen").onclick = () => { store.set(SA_KEY, { t: 0, n: saState().n }); SS.hit("/ad/stay22/map_auto/reopen", "stay22"); saSet = ""; autoStays(true); };
    saClearPins();
  }
  async function autoStays(now) {
    clearTimeout(saT);
    if (!now) { saT = setTimeout(() => autoStays(true), 650); return; }
    if (!ready || !map) return;
    mapStays();
    if (!saEl) { saEl = document.createElement("div"); saEl.id = "staysAuto"; saEl.hidden = true; saEl.setAttribute("role", "complementary"); document.body.appendChild(saEl); }
    const z = map.getZoom();
    if (!saOn() || st.slug || st.piste) { saHide(); return; }      // every zoom (owner 2026-11-09: always on the home map)
    const res = await RES.catch(() => null);
    if (!res) return;
    const list = saPick(res);
    if (!list.length) { saHide(); return; }
    if (saMuted()) { saPill(); return; }
    const [cin, cout, pd] = saDates(res, list[0].x), key = list.map((r) => r.x.slug).join(",") + "|" + cin;
    const narrow = innerWidth <= 760, open = saEl.dataset.more === "1";
    const range = wd(cin) + " " + dnum(cin) + " – " + wd(cout) + " " + dnum(cout);
    saEl.className = "sauto" + (open ? " more" : "");
    saEl.setAttribute("aria-label", I18N.t("Sponsored") + ": " + I18N.t("Places to stay"));
    saEl.innerHTML = '<div class="sah"><span class="sal">Sponsored</span><span class="sad"><span class="ms">event</span>' + esc(range) + "</span>" +
      '<button type="button" class="sax" aria-label="Close"><span class="ms">close</span></button></div>' +
      '<p class="sat">' + (pd ? "Be there for the powder" : "Sleep near the best snow") + "</p><ol class=\"sar\">" +
      list.map((r, k) => {
        const [ci, co] = k === 0 ? [cin, cout] : saDates(res, r.x);
        return '<li data-slug="' + esc(r.x.slug) + '"><button type="button" class="san" data-saopen="' + esc(r.x.slug) + '"><span class="sark">' + (k + 1) + "</span><span class=\"sanm\"><bdi>" + esc(r.x.short) + "</bdi>" +
          "<small><bdi dir=\"ltr\">" + (r.nmax >= 1 ? '<span class="ms">ac_unit</span>+' + esc(U.depth(r.nmax)) + " · " : "") + esc(U.depth(r.dep)) + "</bdi></small></span></button>" +
          '<a class="btn ink sm sabook" target="_blank" rel="sponsored noopener" data-s22="map_auto" data-sarank="' + (k + 1) + '" href="' + esc(saLink(r.x, ci, co)) + '">Book</a></li>';
      }).join("") + "</ol>" +
      (narrow && list.length > 1 ? '<button type="button" class="samore" aria-expanded="' + open + '"><span class="ms">' + (open ? "expand_less" : "expand_more") + "</span>" + (open ? "Less" : "More") + "</button>" : "") +
      '<p class="sanote">Partner · we may earn a commission from bookings.</p>';
    saEl.hidden = false;
    saEl.querySelector(".sax").onclick = () => {
      const v = saState(); store.set(SA_KEY, { t: Date.now(), n: (v.n || 0) + 1 }); SS.hit("/ad/stay22/map_auto/dismiss", "stay22"); saEl.dataset.more = ""; saPill();
    };
    const mb = saEl.querySelector(".samore");
    if (mb) mb.onclick = () => { saEl.dataset.more = open ? "" : "1"; if (!open) SS.hit("/ad/stay22/map_auto/more", "stay22", "sam"); autoStays(true); };
    saEl.querySelectorAll("[data-saopen]").forEach((b) => { b.onclick = () => openStays(b.dataset.saopen, "map_auto_name"); });
    saEl.querySelectorAll(".sabook").forEach((a) => { a.addEventListener("click", () => { const li = a.closest("li"); SS.hit("/ad/stay22/map_auto/resort/" + li.dataset.slug, "stay22"); SS.hit("/ad/stay22/map_auto/rank" + a.dataset.sarank, "stay22"); }); });
    saEl.querySelectorAll(".sar li").forEach((li) => {
      const pin = () => saPins.find((m) => m.getElement().dataset.slug === li.dataset.slug);
      li.addEventListener("mouseenter", () => { const m = pin(); if (m) m.getElement().classList.add("hot"); });
      li.addEventListener("mouseleave", () => { const m = pin(); if (m) m.getElement().classList.remove("hot"); });
    });
    saPinsFor(list);
    if (key !== saSet) {            // a new set of resorts = a new impression, counted once it has been on screen 1 s
      saSet = key; clearTimeout(saViewT);
      saViewT = setTimeout(() => { if (saEl && !saEl.hidden && !saEl.classList.contains("pill") && document.visibilityState === "visible" && saSet === key) SS.hit("/ad/stay22/map_auto/view", "stay22", "sav|" + key); }, 1000);
    }
  }
  // ---- lodging pins on the main map (owner 2026-11-09 "put 3-5 stays on the map"): the 3-5 best named OpenStreetMap
  // places to stay per resort (tools/build_stays_osm.py -> <site>/stays/<DOM>.json, fetched per resort domain in view,
  // once). z >= 10: the places of the resorts in view (12 nearest the centre); z 8-10: only those of the best-snow
  // resorts of the auto card. Tap -> a small Partner sheet "<name> · near <resort>" + "Check prices" = Stay22 Allez for
  // that place (its lat/lon + name, the auto card's dates, campaign snowscope_web_map_stay). Same gate as the auto card
  // (free visitors, "Places to stay" layer on). No price or rating is shown: Stay22 gives none to partners.
  // Beacons /ad/stay22/map_stay/view (pins on screen 1 s, once per set) | tap | click (core.js, data-s22).
  const OST = new Map(), OST_KIND = { h: "Hotel", c: "Chalet", g: "Guest house", a: "Apartment", o: "Hostel", u: "Mountain hut" };
  const OST_ROOT = new URL(document.documentElement.dataset.root || "./", location.href).href;
  let ostKey = "", ostViewT = 0, ostBound = false, ostWait = false;
  function ostLoad(dom) {
    if (!OST.has(dom)) OST.set(dom, fetch(OST_ROOT + "stays/" + encodeURIComponent(dom) + ".json").then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return OST.get(dom);
  }
  function ostIcon() {
    if (map.hasImage("ostay")) return;
    const k = 2, c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 26 * k;
    g.scale(k, k);
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(13, 13, 12.5, 0, 7); g.fill();
    g.fillStyle = "#1463F3"; g.beginPath(); g.arc(13, 13, 10.5, 0, 7); g.fill();
    g.translate(6, 6); g.scale(14 / 24, 14 / 24); g.fillStyle = "#ffffff";
    g.fill(new Path2D("M3 6a1 1 0 0 1 2 0v7h6V9a1 1 0 0 1 1-1h6a3 3 0 0 1 3 3v7a1 1 0 0 1-2 0v-2H5v2a1 1 0 0 1-2 0V6Zm4.5 6a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z"));
    map.addImage("ostay", { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data }, { pixelRatio: k });
  }
  function ostLayer() {
    if (!map.getSource("ostays")) map.addSource("ostays", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    ostIcon();
    const dark = isDarkTheme();
    if (!map.getLayer("ostays")) {
      map.addLayer({ id: "ostays", type: "symbol", source: "ostays", minzoom: 8,
        layout: { "icon-image": "ostay", "icon-size": ["interpolate", ["linear"], ["zoom"], 8, 0.75, 11, 1], "icon-allow-overlap": false, "icon-padding": 2,
          "symbol-sort-key": ["get", "rk"], "text-field": ["step", ["zoom"], "", 10, ["get", "n"]], "text-font": ["Noto Sans Regular"], "text-size": 11,
          "text-anchor": "left", "text-offset": [1.1, 0], "text-optional": true, "text-max-width": 10 },
        paint: { "text-color": dark ? "#C5CEDA" : "#364152", "text-halo-color": dark ? "#0A0F17" : "#ffffff", "text-halo-width": 1.3 } });
    } else {
      map.setPaintProperty("ostays", "text-color", dark ? "#C5CEDA" : "#364152");
      map.setPaintProperty("ostays", "text-halo-color", dark ? "#0A0F17" : "#ffffff");
    }
    if (!ostBound) {
      ostBound = true;
      map.on("click", "ostays", (e) => { const f = e.features && e.features[0]; if (f) { st.stayClick = Date.now(); ostCard(f); } });
      map.on("mouseenter", "ostays", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "ostays", () => { map.getCanvas().style.cursor = ""; });
    }
  }
  async function ostCard(f) {
    const pr = f.properties, res = await RES.catch(() => null), x = BY[pr.s];
    if (!res || !x || !SS.S.cfg.stay22) return;
    SS.hit("/ad/stay22/map_stay/tap", "stay22");
    const [cin, cout] = saDates(res, x), lang = String(I18N.lang || "en").toLowerCase();
    const [lon, lat] = f.geometry.coordinates;
    const v = { lat: (+lat).toFixed(5), lon: (+lon).toFixed(5), place: pr.n + ", " + (stayClean(x.short) || x.short), checkin: cin, checkout: cout, adults: "2", lang: lang === "ar" ? "fr" : lang };
    const u = SS.S.cfg.stay22.link.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? encodeURIComponent(v[k]) : m)).replace("campaign=snowscope_web", "campaign=snowscope_web_map_stay");
    if (popup) popup.remove();
    popup = new LIB.Popup({ closeButton: true, maxWidth: "270px", offset: 14 }).setLngLat([lon, lat]).setHTML('<div class="pv ostcard"><span class="k"><bdi>' + esc(pr.n) + "</bdi></span>" +
      '<div class="line">' + esc(I18N.t(OST_KIND[pr.k] || "Hotel")) + (pr.st > 0 ? " · " + "★".repeat(Math.min(pr.st, 5)) : "") + " · " + esc(I18N.tu("near {a}", x.short)) + "</div>" +
      '<div class="line ostd"><span class="ms">event</span>' + esc(wd(cin) + " " + dnum(cin) + " – " + wd(cout) + " " + dnum(cout)) + "</div>" +
      '<div class="acts3" style="margin-top:8px"><a class="btn ink" target="_blank" rel="sponsored noopener" data-s22="map_stay" href="' + esc(u) + '">' + esc(I18N.t("Check prices")) + "</a>" +
      '<span class="partner">' + esc(I18N.t("Partner")) + '</span></div><small class="ostosm">© OpenStreetMap</small></div>').addTo(map);
  }
  async function mapStays() {
    if (!ready || !map) return;
    const z = map.getZoom(), res = await RES.catch(() => null);
    const on = saOn() && z >= 8 && res;
    let feats = [];
    if (on) {
      const b = map.getBounds(), c = map.getCenter(), k = Math.cos(c.lat * Math.PI / 180);
      let pick;
      if (z >= 10) {
        pick = res.rows.filter((x) => x.lat > b.getSouth() - 0.08 && x.lat < b.getNorth() + 0.08 && x.lon > b.getWest() - 0.1 && x.lon < b.getEast() + 0.1)
          .sort((p, q) => Math.hypot((p.lon - c.lng) * k, p.lat - c.lat) - Math.hypot((q.lon - c.lng) * k, q.lat - c.lat)).slice(0, 12);
      } else pick = saPick(res).map((r) => r.x);
      const files = {};
      await Promise.all([...new Set(pick.map((x) => x.dom || "OTHER"))].map(async (d) => { files[d] = await ostLoad(d); }));
      const seen = new Set();
      pick.forEach((x, i) => {
        const rows = ((files[x.dom || "OTHER"] || {}).r || {})[x.slug] || [];
        rows.forEach((h, j) => {
          const id = h[2] + "," + h[3];
          if (seen.has(id)) return; seen.add(id);
          feats.push({ type: "Feature", geometry: { type: "Point", coordinates: [h[3], h[2]] }, properties: { n: h[0], k: h[1], st: h[4] || 0, s: x.slug, rk: i * 10 + j } });
        });
      });
    }
    if (!feats.length && !map.getSource("ostays")) return;
    // ready = onStyle ran (style loaded); isStyleLoaded() is false while any tile loads, so it is not used here
    try { ostLayer(); } catch { if (!ostWait) { ostWait = true; map.once("idle", () => { ostWait = false; mapStays(); }); } return; }
    map.getSource("ostays").setData({ type: "FeatureCollection", features: feats });
    const key = feats.map((f) => f.properties.s).filter((v, i, a) => a.indexOf(v) === i).join(",");
    if (key && key !== ostKey) {
      ostKey = key; clearTimeout(ostViewT);
      ostViewT = setTimeout(() => { if (ostKey === key && document.visibilityState === "visible") SS.hit("/ad/stay22/map_stay/view", "stay22", "osv|" + key); }, 1000);
    }
  }
  async function drawPins() {
    if (!ready || !map.getSource("pins")) return;
    const res = await RES.catch(() => null);
    if (!res) return;
    const i = res.dates.indexOf(st.day), th = (isDarkTheme() ? "d" : "l") + (U.us() ? "u" : ""), on = st.over.pins && st.main !== "powder";
    if (map.hasImage && !map.hasImage("pill_new")) pillImages();
    const feats = on ? res.rows.map((x) => {
      const v = i >= 0 && x.snow[i] ? x.snow[i][0] : null, nw = i >= 0 && x.snow[i] ? x.snow[i][1] || 0 : 0;
      const pr = { s: x.slug, n: x.short, km: x.km || 0, sz: x.km >= 100 ? 1 : x.km >= 30 ? 0.95 : 0.9, nw, nws: U.dep(nw), th };
      if (v) { pr.v = v; pinImage(v, th); }
      return { type: "Feature", geometry: { type: "Point", coordinates: [x.lon, x.lat] }, properties: pr };
    }) : [];
    map.getSource("pins").setData({ type: "FeatureCollection", features: feats });
    drawPowder(res);
    autoStays();
  }
  // a resort's new snow over the window ending on day index i: the stored 48 h / 7-day value (today), else the sum of
  // the daily 24 h values of the consecutive days of the window (other days); null when a day is missing
  function resNew(res, x, i, w) {
    const r = x.snow[i];
    if (!r) return null;
    if (w === 1 || r[NW_RES[w]] != null) return r[NW_RES[w]];
    let sum = 0;
    for (let j = i - w + 1; j <= i; j++) {
      const q = j >= 0 ? x.snow[j] : null;
      if (!q || q[1] == null || res.dates[j] !== addDays(res.dates[i], j - i)) return null;
      sum += q[1];
    }
    return sum;
  }
  function drawPowder(res) {        // map mode "New snow": bubbles for every resort with fresh snow on the selected day
    if (!ready || !map.getSource("pow") || !res) return;
    const i = res.dates.indexOf(st.day), w = nwin();
    const nv = new Map(i >= 0 && st.main === "powder" ? res.rows.map((x) => [x, resNew(res, x, i, w)]) : []);
    const rows = st.main === "powder" && i >= 0 ? res.rows.filter((x) => nv.get(x) >= 1).sort((a, b) => nv.get(b) - nv.get(a)) : [];
    for (const id of ["best", "best_lbl", "best_name"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", st.main === "powder" ? "none" : "visible");
    map.getSource("pow").setData({ type: "FeatureCollection", features: rows.map((x, rk) => {
      const n = nv.get(x); bubbleImage(n, rk < 3);
      return { type: "Feature", geometry: { type: "Point", coordinates: [x.lon, x.lat] }, properties: { s: x.slug, n, rk: rk + 1, t: x.short } };
    }) });
  }
  const themeWatch = new MutationObserver(() => { if (ready) drawPins(); });
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (ready) drawPins(); });
  function applyOverlays(quiet) {
    const vis = (on) => (on ? "visible" : "none");
    map.setLayoutProperty("pistes", "visibility", vis(st.over.pistes));
    map.setLayoutProperty("aval_fill", "visibility", vis(st.over.aval));
    map.setLayoutProperty("aval_line", "visibility", vis(st.over.aval));
    if (st.over.pistes) { if (map.getZoom() < 9 && !quiet) toast("Zoom in to see pistes and lifts"); st.pistes.loaded.clear(); st.pistes.feats = []; st.pistes.gen = (st.pistes.gen || 0) + 1; loadPistes(); }
    if (st.over.aval) loadAval(quiet);
  }
  // pistes: 0.5 degree GeoJSON tiles from the API, loaded for the view from z9 (on toggle, on every moveend and once
  // after the start view: a shared link / remembered choice switches them on while the map still sits at z5).
  // A failed tile is retried (3 times, 4 s apart) instead of waiting for the next pan.
  async function loadPistes(retry = 0) {
    if (!map || !ready || !st.over.pistes || !map.getSource("pistes") || map.getZoom() < 9) return;
    const gen = st.pistes.gen;
    try { if (!st.pistes.idx) st.pistes.idx = (await SS.api("/v1/pistes/index", { auth: false, timeout: 20000 })).tiles || []; }
    catch {
      if (retry < 3) { clearTimeout(st.pistes.rt); st.pistes.rt = setTimeout(() => loadPistes(retry + 1), 4000); }
      else toast("Pistes are updating, try again in a minute.");
      return;
    }
    const b = map.getBounds();
    const hit = st.pistes.idx.filter((t) => !(t.e < b.getWest() || t.w > b.getEast() || t.n < b.getSouth() || t.s > b.getNorth()) && !st.pistes.loaded.has(t.id)).slice(0, 12);
    if (!hit.length) return;
    let failed = 0;
    await Promise.all(hit.map(async (t) => {
      st.pistes.loaded.add(t.id);
      try {
        const g = await SS.api("/v1/pistes/" + encodeURIComponent(t.id) + ".geojson", { auth: false, timeout: 25000 });
        if (gen === st.pistes.gen) st.pistes.feats.push(...(g.features || []));
      } catch { st.pistes.loaded.delete(t.id); failed++; }
    }));
    if (gen !== st.pistes.gen || !map.getSource("pistes")) return;     // switched off / style reloaded meanwhile
    map.getSource("pistes").setData({ type: "FeatureCollection", features: st.pistes.feats });
    if (failed && retry < 3) { clearTimeout(st.pistes.rt); st.pistes.rt = setTimeout(() => loadPistes(retry + 1), 4000); }
  }
  async function loadAval(quiet) {
    try {
      if (!st.aval) {
        const [regions, ratings] = await Promise.all([SS.api("/v1/avalanche/regions.geojson", { auth: false, timeout: 30000 }), SS.api("/v1/avalanche/ratings", { auth: false })]);
        st.aval = { regions, ratings };
      }
    } catch { toast("Avalanche levels are updating, try again in a minute."); return; }
    const days = st.aval.ratings.days || [];
    const d = days.filter((x) => x.date <= st.day).pop() || days[days.length - 1];
    const rt = (d && d.ratings) || {};
    let n = 0;
    for (const f of st.aval.regions.features) { const v = rt[f.properties.id]; f.properties.lvl = v ? v.max : 0; if (f.properties.lvl) n++; }
    map.getSource("aval").setData(st.aval.regions);
    if (!n && !quiet) toast("No avalanche levels published for this day yet");
  }

  // ------------------------------------------------------------------ tap: the value under the finger
  // overlapping European boxes (2026-11-16): one owner per point, the server's rule (engine/domains.py ceded)
  const roW = (lat) => { const X = [44.3, 44.6, 44.8, 46.1], Y = [22.7, 22.5, 21.4, 20.3];
    if (lat <= X[0]) return Y[0]; for (let i = 1; i < X.length; i++) if (lat <= X[i]) return Y[i - 1] + (Y[i] - Y[i - 1]) * (lat - X[i - 1]) / (X[i] - X[i - 1]); return Y[3]; };
  const ceded = (c, lat, lon) => c === "APENNINES" ? lon >= 13.4 && lat >= 38.8 && lat <= 45.6 && lat > 45.5 - (lon - 12.4) * (5.9 / 6.8)
    : c === "BALKANS" ? lat >= 44.3 && lon >= 17 && lon <= 27.6 && lon > roW(lat) : false;
  function regionAt(ll) {
    return DATA.regions.find((r) => { const L = r.lattice; return ll.lng >= L.west && ll.lng < L.west + L.nx * L.dlon && ll.lat <= L.north && ll.lat > L.north - L.ny * L.dlat && !ceded(r.code, ll.lat, ll.lng); });
  }
  async function codeAt(r, p, ll, date = st.day, fineZoom = map && map.getZoom() >= 7) {
    const d = r.days.find((x) => x.date === date);
    if (!d) return null;
    const pick = async (url, n, s, w, e) => {
      const cd = await codesOf(url);
      if (!cd) return null;
      const row = Math.floor((mercY(n) - mercY(ll.lat)) / (mercY(n) - mercY(s)) * cd.h), col = Math.floor((ll.lng - w) / (e - w) * cd.w);
      return row >= 0 && row < cd.h && col >= 0 && col < cd.w ? cd.c[row * cd.w + col] : null;
    };
    if (!d.ov[p]) return null;
    if (r.fine && fineZoom && d.fine[p]) {
      const L = r.lattice500, CH = r.chunk;
      const cr = Math.floor((L.north - ll.lat) / L.dlat / CH), cc = Math.floor((ll.lng - L.west) / L.dlon / CH);
      if (!(d.fine[p] || []).some(([a, b]) => a === cr && b === cc)) return p === "d" ? await pick(BASE + d.ov.d, r.coords[0][1], r.coords[2][1], r.coords[0][0], r.coords[1][0]) : 0;
      const bx = chunkBox(r, cr, cc);
      return pick(fineUrl(r, date, p, cr, cc), bx.n, bx.s, bx.w, bx.e);
    }
    return pick(BASE + d.ov[p], r.coords[0][1], r.coords[2][1], r.coords[0][0], r.coords[1][0]);
  }
  // point card Stay22 (owner 2026-11-09 "target maximum audience"): the nearest resort within 150 km, Allez deep link
  // with the powder-aware dates of the map card; beacons /ad/stay22/point/view (+ /click via data-s22, core.js)
  async function pointStay(pt) {
    const c = SS.S.cfg && SS.S.cfg.stay22;
    if (!c || !c.link || SS.S.pro || SS.S.noAds || SS.staysHidden()) return "";
    const res = await RES.catch(() => null);
    if (!res) return "";
    const k = Math.cos(pt.lat * Math.PI / 180);
    let x = null, bd = 1e9;
    for (const r of res.rows) { const d = Math.hypot((r.lon - pt.lon) * k, r.lat - pt.lat) * 111; if (d < bd) { bd = d; x = r; } }
    if (!x || bd > 150) return "";
    const [cin, cout] = saDates(res, x), u = saLink(x, cin, cout).replace("snowscope_web_map_auto", "snowscope_web_point");
    SS.hit("/ad/stay22/point/view", "stay22", "s22pt|" + x.slug);
    return '<a class="housead" style="margin:10px 0" target="_blank" rel="sponsored noopener" data-s22="point" href="' + esc(u) + '"><span class="hl">' + esc(I18N.t("Sponsored")) +
      '</span><span class="ic"><span class="ms f">hotel</span></span><span><b><bdi>' + esc(I18N.tu("Sleep near {a}", x.short)) + "</bdi></b><small>" +
      esc(I18N.t("Hotels and chalets for your dates")) + "</small></span></a>";
  }
  async function nearest(ll) {
    const res = await RES.catch(() => null);
    if (!res) return null;
    const c = Math.cos(ll.lat * Math.PI / 180);
    let best = null, bd = 1e9;
    for (const x of res.rows) { const d = Math.hypot((x.lon - ll.lng) * c, x.lat - ll.lat) * 111; if (d < bd) { bd = d; best = x; } }
    return best && bd < 25 ? [best, bd] : null;
  }
  async function onClick(e) {
    if (st.stayClick && Date.now() - st.stayClick < 400) return;
    const pin = map.queryRenderedFeatures(e.point, { layers: ["pins", "pin_lbl"].filter((l) => map.getLayer(l)) })[0];
    if (pin) { openResort(pin.properties.s); return; }
    if (st.over.pistes && map.getLayer("pistes") && map.getZoom() >= 11) {
      const q = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["pistes"] }).filter((f) => f.properties.kind !== "lift" && /LineString/.test(f.geometry.type));   // runs, not piste areas
      if (q.length) { openPiste(q[0], e.lngLat); return; }
    }
    const ll = e.lngLat;
    if (popup) popup.remove();
    const avalHit = st.over.aval && map.getLayer("aval_fill") && map.queryRenderedFeatures(e.point, { layers: ["aval_fill"] })[0];
    if ((st.main === "depth" || st.main === "powder") && !avalHit) { openPoint({ lat: ll.lat, lon: ll.lng }); return; }
    popup = new LIB.Popup({ closeButton: true, maxWidth: "280px", offset: 8 }).setLngLat(ll).setHTML('<div class="pv"><span class="k">Loading…</span></div>').addTo(map);
    const when = st.day === DATA.today ? "Today" : longDay(st.day);
    const r = regionAt(ll), mode = st.main;
    let h = "";
    if (FIELD_MODES.includes(mode)) {
      const cur = Object.values(st.fields).find((x) => x && x.ix && x.kind === mode && ll.lng >= x.ix.lon[0] - 0.125 && ll.lng <= x.ix.lon[x.ix.lon.length - 1] + 0.125 && ll.lat <= x.ix.lat[0] + 0.125 && ll.lat >= x.ix.lat[x.ix.lat.length - 1] - 0.125);
      if (cur) {
        const c = Math.round((ll.lng - cur.ix.lon[0]) / 0.25), rr = Math.round((cur.ix.lat[0] - ll.lat) / 0.25), v = fieldVal(cur.f, mode, rr, c);
        if (v != null && mode === "wind") {
          const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((Math.atan2(-cur.f.u[rr][c], -cur.f.v[rr][c]) * 180 / Math.PI) + 360) % 360 / 45) % 8];
          h = '<span class="k">Wind at midday · ' + when + '</span><span class="big">' + U.wv(v) + '<small>' + U.wu() + '</small></span><div class="line">from the ' + dir + "</div>";
        } else if (mode === "rain") {
          const v1 = cur.f.mm[rr] && cur.f.mm[rr][c], v2 = cur.f.mm48 && cur.f.mm48[rr] && cur.f.mm48[rr][c], w2 = st.nw === 2 && v2 != null;
          const x = w2 ? v2 : v1;
          if (x != null) h = '<span class="k">' + (w2 ? "Rain, 48 h" : "Rain, 24 h") + " · " + when + "</span>" + (x >= 0.5 ? '<span class="big">' + rainS(x) + "</span>" : '<div class="line"><b>' + esc(I18N.t("No rain")) + "</b></div>") +
            (!w2 && v2 != null && v2 >= 0.5 ? '<div class="line">' + esc(I18N.t("Over 48 h")) + ": " + rainS(v2).replace(/<\/?small>/g, " ") + "</div>" : "");
        } else if (mode === "phase") {
          const tot = cur.f.mm[rr] && cur.f.mm[rr][c];
          if (tot != null) h = '<span class="k">Snow or rain · ' + when + '</span>' + (v != null ? '<span class="big">' + Math.round(v) + "<small>% " + esc(I18N.t("snow")) + "</small></span>" : '<div class="line"><b>' + esc(I18N.t("Almost dry")) + "</b> · " + esc(I18N.t("Less than 1 mm of rain or snow")) + "</div>") +
            (v != null ? '<div class="line">' + esc(I18N.t("Rain and snow (as water)")) + ": " + rainS(tot).replace(/<\/?small>/g, " ") + "</div>" : "");
        } else if (v != null) h = '<span class="k">Freezing level · ' + when + '</span><span class="big">' + U.ev(v) + "<small>" + U.eu() + "</small></span>";
      }
    } else if (mode === "sat") {
      const rr = r && r.sat ? r : null;
      if (rr) {
        const cd = await codesOf(BASE + rr.sat.img);
        const row = cd && Math.floor((mercY(rr.coords[0][1]) - mercY(ll.lat)) / (mercY(rr.coords[0][1]) - mercY(rr.coords[2][1])) * cd.h);
        const col = cd && Math.floor((ll.lng - rr.coords[0][0]) / (rr.coords[1][0] - rr.coords[0][0]) * cd.w);
        const c = cd && row >= 0 && row < cd.h && col >= 0 && col < cd.w ? cd.c[row * cd.w + col] : 255;
        const seen = addDays(rr.sat.asof, -(c >> 2)), when2 = D(seen).toLocaleDateString(LOC, { day: "numeric", month: "short", timeZone: "UTC" });
        h = '<span class="k">Latest clear view</span><div class="line"><b>' + (c === 255 ? "No satellite view here." : (c & 3) === 0 ? "No clear view in the last 10 days." :
          ({ 1: "Seen snow-covered on ", 2: "Seen without snow on ", 3: "Patchy snow seen on " })[c & 3] + when2) + "</b></div>";
      }
    } else if (mode === "depth" || mode === "powder") {
      if (isStatic(st.day) && r && !winTiles()) {
        const [cd, cn] = await Promise.all([codeAt(r, "d", ll), codeAt(r, NW_KEY[nwin()], ll)]);
        if (cd != null && cd !== 255) {
          const dep = decDepth(cd), nw = cn != null && cn !== 255 ? cn : 0;
          if (mode === "powder") h = '<span class="k">' + NW_TITLE[nwin()] + " · " + when + '</span><span class="big">' + (nw >= 1 ? "+" + cmS(nw) : "None") + '</span><div class="line">' + (dep >= 1 ? U.depth(dep) + " on the ground" : "No snow on the ground") + "</div>";
          else h = '<span class="k">Snow on the ground · ' + when + '</span><span class="big">' + (dep >= 1 ? cmS(dep) : "No snow") + "</span>" + (nw >= 1 ? '<span class="badge">+' + U.depth(nw) + " new</span>" : "");
        }
      } else if (proLive()) {
        try {
          const fine = r && st.proIdx.g500[r.code];
          const p = await SS.api((fine ? "/v1/g500/point" : "/v1/grid/point") + "?lat=" + ll.lat.toFixed(4) + "&lon=" + ll.lng.toFixed(4));
          const d = (p.days || []).find((x) => x.date === st.day), w = mode === "powder" ? nwin() : 1;
          // 48 h / 7 days: the daily new snow of the window's days summed (as the 500 m window tiles)
          const wd0 = w > 1 ? Array.from({ length: w }, (_, j) => (p.days || []).find((x) => x.date === addDays(st.day, j - w + 1))) : null;
          const wn = wd0 && wd0.every((x) => x && x.new_cm != null) ? wd0.reduce((a, x) => a + x.new_cm, 0) : null;
          if (d && wn != null) h = '<span class="k">' + NW_TITLE[w] + " · " + when + '</span><span class="big">' + (wn >= 1 ? "+" + cmS(Math.round(wn)) : "None") + '</span><div class="line">' + (d.depth_cm >= 1 ? U.depth(Math.round(d.depth_cm)) + " on the ground" : "No snow on the ground") + "</div>";
          else if (d) h = '<span class="k">Snow on the ground · ' + when + '</span><span class="big">' + (d.depth_cm >= 1 ? cmS(Math.round(d.depth_cm)) : "No snow") + "</span>" +
            (d.new_cm >= 1 ? '<span class="badge">+' + U.depth(Math.round(d.new_cm)) + " new</span>" : "") + (p.elev_m ? '<div class="line">at ' + U.elev(p.elev_m) + "</div>" : "");
        } catch (er) { h = er.down ? '<div class="line">Pro data is updating, try again in a minute.</div>' : ""; }
      }
      if (!h) h = '<span class="k">' + when + '</span><div class="line">No snow data here.</div>';
      const n = await nearest(ll);
      if (n) h += '<button class="near linkbtn" data-open="' + esc(n[0].slug) + '">' + esc(n[0].short) + " · " + U.dist(Math.max(1, Math.round(n[1]))) + " →</button>";
    }
    if (st.over.aval && map.getLayer("aval_fill")) {
      const f = map.queryRenderedFeatures(e.point, { layers: ["aval_fill"] })[0];
      if (f) {
        const lv = f.properties.lvl;
        h += '<div class="av"><span class="k">Avalanche danger</span><div class="line"><b>' + (lv ? lv + " · " + AVAL_NAME[lv] : "No level published") + "</b></div>" +
          (f.properties.url ? '<a href="' + esc(f.properties.url) + '" target="_blank" rel="noopener">Official bulletin · ' + esc(f.properties.provider || "") + "</a>" : "") + "</div>";
      }
    }
    if (!h) { popup.remove(); return; }
    popup.setHTML('<div class="pv" aria-live="polite">' + h + "</div>");
    const b = popup.getElement().querySelector("[data-open]");
    if (b) b.onclick = () => openResort(b.dataset.open);
  }

  // ------------------------------------------------------------------ layers sheet
  function layersSheet() {
    const tiles = [["depth", "Snow depth", "linear-gradient(135deg,#9ECAE1,#2171B5 60%,#08306B)"],
      ["powder", "Powder", "linear-gradient(135deg,#F7FCB9,#41B6C4 55%,#0C2C84)"],
      ["sat", "Satellite snow", "linear-gradient(135deg,#F6FAFF,#A0C4E4 50%,#96693E)"],
      ["off", "Off", "linear-gradient(135deg,var(--surface2),var(--surface3))"]];
    const tile = ([id, name, sw, pro]) => '<button class="tile" data-main="' + id + '" aria-pressed="' + (st.main === id) + '"><div class="sw2" style="background:' + sw + '"></div>' +
      (pro && !st.pro ? '<span class="pro"><span class="ms f">lock</span>PRO</span>' : "") + "<span>" + name + "</span></button>";
    const rows = [["wind", "Wind", "Around midday", "air", true, true], ["freeze", "Freezing level", U.us() ? "Where 32 °F sits" : "Where 0 °C sits", "device_thermostat", true, true],
      ["rain", "Rain", "How much rain falls, per day or 48 h", "water_drop", true, true], ["phase", "Snow or rain", "How much of it falls as snow", "thermostat", true, true],
      ["radar", "Rain & snow radar", "Right now", "radar", false, true],
      ...(s30Enabled() ? [["s30", "Sharp 30 m", "The sharpest snow picture, where available", "grid_on"]] : []), ["snowmix", "Real vs artificial snow", "% natural vs machine-made snow (grey = no data)", "ac_unit"], ["stn", "Measured snow (stations)", "Snow depth measured at one point by official stations", "sensors"], ["pins", "Resorts", "Name and snow on each resort", "location_on"], ["stays", "Places to stay", "A stay chip on the resort in view · Partner", "hotel"], ["pistes", "Pistes & lifts", "Coloured by difficulty", "downhill_skiing"]];
    const row = ([id, name, sub, icon, pro, main]) => {
      const on = main ? st.main === id : !!st.over[id];
      const dis = id === "radar" && st.radar === false;
      return '<button class="row" role="switch" data-over="' + id + '" aria-checked="' + on + '"' + (dis ? ' aria-disabled="true"' : "") + '><span class="ic"><span class="ms">' + icon + '</span></span><span class="tx"><b>' + name +
        (pro && !st.pro ? ' <span class="pro"><span class="ms f">lock</span>PRO</span>' : "") + "</b><small>" + (dis ? "Not available right now" : sub) + '</small></span><span class="sw-t"></span></button>';
    };
    const styles = true ? '<div class="over sec">Map</div><div class="seg2" role="group">' + Object.entries(STYLES).map(([k, v]) => '<button data-style="' + k + '" aria-pressed="' + (st.style === k) + '">' + v[0] + "</button>").join("") + "</div>" +
      '<button class="row" role="switch" data-over="terrain" aria-checked="' + st.terrain + '"><span class="ic"><span class="ms">landscape</span></span><span class="tx"><b>3D mountains</b><small>Tilt the map with two fingers or right-drag</small></span><span class="sw-t"></span></button>' : "";
    const m = SS.modal(SS.head("Map layers") + '<div class="over sec">Snow</div><div class="tiles">' + tiles.map(tile).join("") + "</div>" +
      '<div class="over sec">New snow</div>' + nwSeg(true) +
      (st.pro ? "" : '<p style="color:var(--ink3);font-size:13px;margin:10px 0 0">Powder is free for today. Pro adds every day, 48 h and 7-day snow and the layers with a lock.</p>') +
      '<div class="over sec">Weather and more</div>' + rows.map(row).join("") +
      '<div class="over sec">Safety</div>' + row(["aval", "Avalanche danger", "Official daily levels", "warning"]) +
      '<div class="over sec">Snow colours</div><div class="filters"><div class="seg2" role="group" aria-label="Colour scale">' + [100, 200, 400].map((v) => '<button data-scale="' + v + '" aria-pressed="' + (st.scale === v) + '">0–' + U.depN(v) + " " + U.du() + "</button>").join("") +
      '</div><div class="seg2" role="group" aria-label="Look"><button data-sharp="0" aria-pressed="' + !st.sharp + '">Clear</button><button data-sharp="1" aria-pressed="' + st.sharp + '">Sharp</button></div></div>' + styles);
    m.el.addEventListener("click", (e) => {
      const t = e.target.closest("[data-main]"), o = e.target.closest("[data-over]"), sy = e.target.closest("[data-style]");
      const sc = e.target.closest("[data-scale]"), sh = e.target.closest("[data-sharp]"), nb = e.target.closest("[data-nw]");
      if (nb) { if (+nb.dataset.nw > 1 && !st.pro) m.close(); setNw(+nb.dataset.nw); nwPressed(m.el); m.el.querySelectorAll("[data-main]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.main === st.main)); return; }
      if (sc) { st.scale = +sc.dataset.scale; store.set("ss_scale", st.scale); m.el.querySelectorAll("[data-scale]").forEach((b) => b.setAttribute("aria-pressed", b === sc)); drawLegend(); recolour(); return; }
      if (sh) { st.sharp = sh.dataset.sharp === "1"; store.set("ss_sharp", st.sharp); m.el.querySelectorAll("[data-sharp]").forEach((b) => b.setAttribute("aria-pressed", b === sh)); drawLegend(); setResampling(); return; }
      if (t) {
        const id = t.dataset.main;
        setMain(id);
        m.el.querySelectorAll("[data-main]").forEach((b) => b.setAttribute("aria-pressed", b === t));
      } else if (o) {
        const id = o.dataset.over;
        if (o.getAttribute("aria-disabled") === "true") return;
        if (FIELD_MODES.includes(id) && !st.pro) { m.close(); SS.upsell(o.querySelector("b").firstChild.textContent.trim() + " is in Pro"); return; }
        if (FIELD_MODES.includes(id) && !proLive()) { toast("Pro data is updating, try again in a minute."); return; }
        if ([...FIELD_MODES, "radar"].includes(id)) { setMain(st.main === id ? "depth" : id); }
        else if (id === "terrain") { st.terrain = !st.terrain; store.set("ss_terrain", st.terrain); applyTerrain(); }
        else { st.over[id] = !st.over[id]; if (id === "pistes") store.set("ss_pistes", st.over.pistes ? 1 : 0); if (id === "pins") drawPins(); else if (id === "stays") { store.set("ss_stays", st.over.stays ? 1 : 0); drawStays(); }
          else if (id === "stn") { store.set("ss_stn", st.over.stn ? 1 : 0); drawStations(); if (!st.slug && st.tab === "map") renderPanel(); }
          else if (id === "snowmix") { store.set("ss_snowmix", st.over.snowmix ? 1 : 0); drawSnowMix(); }
          else if (id === "s30") { store.set("ss_s30", st.over.s30 ? 1 : 0); refreshS30(); } else applyOverlays(); drawLegend(); }
        m.el.querySelectorAll("[data-over]").forEach((b) => { const x = b.dataset.over; b.setAttribute("aria-checked", [...FIELD_MODES, "radar"].includes(x) ? st.main === x : x === "terrain" ? st.terrain : !!st.over[x]); });
        m.el.querySelectorAll("[data-main]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.main === st.main));
      } else if (sy) {
        st.style = sy.dataset.style; store.set("ss_style", st.style);
        m.el.querySelectorAll("[data-style]").forEach((b) => b.setAttribute("aria-pressed", b === sy));
        // full reload: MapLibre 4 diffs by default, which drops every source / layer we added without firing
        // style.load (pistes, stations, snow gone after a basemap switch); onStyle re-adds everything on style.load
        map.setStyle(styleUrl(), { diff: false });
      }
    });
  }
  // the 24 h / 48 h / 7 days choice (legend + layers sheet); 48 h and 7 days are Pro, shown for today
  function nwSeg(sheet) {
    const lock = '<span class="ms f" aria-label="Pro" style="font-size:14px;margin-inline-start:3px;vertical-align:-2px">lock</span>';
    return '<div class="' + (sheet ? "seg2" : "mini") + ' nwseg" role="group" aria-label="New snow period">' + [1, 2, 7].map((w) =>
      '<button data-nw="' + w + '" aria-pressed="' + (st.main === "powder" && nwin() === w) + '">' + NW_LABEL[w] + (w > 1 && !st.pro ? lock : "") + "</button>").join("") + "</div>";
  }
  const nwPressed = (el) => el.querySelectorAll("[data-nw]").forEach((b) => b.setAttribute("aria-pressed", st.main === "powder" && nwin() === +b.dataset.nw));
  function setNw(w) {
    if (w > 1 && !st.pro) { SS.upsell("New snow over 48 h and 7 days is in Pro"); return; }
    st.nw = w;
    if (st.main !== "powder" && st.main !== "rain") st.main = "powder";
    if (w > 1 && st.day !== DATA.today && !winLive(st.day, w)) st.day = DATA.today;     // today's pictures, or the 500 m window tiles
    drawDays(); drawLegend(); renderMain(); drawPins();
    if (st.tab === "powder") renderPanel();
    if (window.SSX) SSX.refresh();
  }
  function setRainWin(w) {              // rain: 24 h or 48 h (the day + the day before), on any day the layer has
    st.nw = w === 2 ? 2 : 1;
    drawLegend(); renderMain();
    if (window.SSX) SSX.refresh();
  }
  function setMain(id) {
    st.main = id;
    if (id === "powder" && !st.pro && st.day !== DATA.today) st.day = DATA.today;
    if (id !== "powder" && id !== "rain") st.nw = 1;
    if (id !== "wind" && id !== "freeze") st.hour = null;
    drawDays(); drawLegend(); renderMain(); drawPins();
    if (window.SSX) SSX.refresh();
  }
  // one switch for every layer, used by the layers sheet, the layer rail (expert.js) and the keyboard
  function toggleOver(id) {
    if (FIELD_MODES.includes(id) && !st.pro) { SS.upsell(FIELD_NAME[id] + " is in Pro"); return false; }
    if (FIELD_MODES.includes(id) && !proLive()) { toast("Pro data is updating, try again in a minute."); return false; }
    if (id === "radar" && st.radar === false) { toast("Radar is not available right now"); return false; }
    if (["depth", "powder", "sat", ...FIELD_MODES, "radar"].includes(id)) { setMain(st.main === id && id !== "depth" ? "depth" : id); return true; }
    // new snow over 48 h / 7 days (expert keys 3 / W; "p72" = the former 3-day switch, now 48 h)
    if (id === "nw48" || id === "nw7" || id === "p72") { const w = id === "nw7" ? 7 : 2; setNw(st.nw === w && st.main === "powder" ? 1 : w); return true; }
    if (id === "terrain") { st.terrain = !st.terrain; store.set("ss_terrain", st.terrain); applyTerrain(); const b = $("btn3d"); if (b) b.setAttribute("aria-pressed", st.terrain); }
    else if (id in st.over) {
      st.over[id] = !st.over[id];
      if (id === "pistes") store.set("ss_pistes", st.over.pistes ? 1 : 0);
      if (!map || !ready) { if (window.SSX) SSX.refresh(); return true; }   // applied by onStyle once the map is up
      if (id === "pins") drawPins();
      else if (id === "stays") { store.set("ss_stays", st.over.stays ? 1 : 0); drawStays(); }
      else if (id === "stn") { store.set("ss_stn", st.over.stn ? 1 : 0); if (typeof drawStations === "function") drawStations(); if (!st.slug && st.tab === "map" && !st.point) renderPanel(); }
      else if (id === "s30") { store.set("ss_s30", st.over.s30 ? 1 : 0); refreshS30(); }
      else applyOverlays();
      drawLegend();
    } else return false;
    if (window.SSX) SSX.refresh();
    return true;
  }
  const overOn = (id) => (["depth", "powder", "sat", "wind", "freeze", "radar", "rain", "phase"].includes(id) ? st.main === id : id === "p72" || id === "nw48" ? st.main === "powder" && st.nw === 2 : id === "nw7" ? st.main === "powder" && st.nw === 7 : id === "terrain" ? st.terrain : !!st.over[id]);
  function applyTerrain() {
    if (st.terrain) { ensureDem(); map.setTerrain({ source: "dem", exaggeration: 1.5 }); map.easeTo({ pitch: 60, duration: 900 }); }
    else { map.setTerrain(null); map.easeTo({ pitch: 0, duration: 600 }); }
  }


  // ------------------------------------------------------------------ panel / sheet / tabs
  function setupTabs() {
    const go = (e) => {
      const b = e.target.closest("[data-tab]");
      if (!b) return;
      st.tab = b.dataset.tab;
      SS.pageView("/#" + st.tab);
      if (st.slug) closeResort(true);
      st.point = null;
      renderPanel();
      if (innerWidth <= 760) setSheet(st.sheet === "peek" || st.tab !== "map" ? "half" : st.sheet);
    };
    $("tabs").onclick = go; $("bnav").onclick = go;
  }
  function setSheet(s) {
    st.sheet = s;
    $("panel").classList.toggle("half", s === "half");
    $("panel").classList.toggle("full", s === "full");
  }
  function setupSheet() {
    const g = $("grab"), order = ["peek", "half", "full"];
    const P = $("panel");
    let y0 = null, t0 = 0, base = 0, moved = false;
    const posOf = (name) => { const h = P.offsetHeight, peek = parseFloat(getComputedStyle(document.body).getPropertyValue("--peek")) || 128; return name === "full" ? 0 : name === "half" ? h * 0.45 : h - peek; };
    const down = (e) => { if (innerWidth > 760) return; y0 = e.clientY; t0 = performance.now(); base = posOf(st.sheet); moved = false; P.style.transition = "none"; try { g.setPointerCapture(e.pointerId); } catch { /* old browser */ } };
    const move = (e) => {
      if (y0 == null) return;
      const dy = e.clientY - y0;
      if (Math.abs(dy) > 4) moved = true;
      P.style.transform = "translateY(" + Math.max(0, Math.min(posOf("peek"), base + dy)) + "px)";
    };
    const up = (e) => {
      if (y0 == null) return;
      const dy = e.clientY - y0, v = dy / Math.max(1, performance.now() - t0);   // px per ms; a flick wins
      y0 = null; P.style.transition = ""; P.style.transform = "";
      if (!moved) return;
      const y = base + dy + v * 180;
      setSheet(order.map((n) => [n, Math.abs(posOf(n) - y)]).sort((a, b) => a[1] - b[1])[0][0]);
      g.dataset.dragged = "1"; setTimeout(() => { delete g.dataset.dragged; }, 50);
    };
    g.onclick = () => { if (!g.dataset.dragged) setSheet(order[(order.indexOf(st.sheet) + 1) % 3]); };
    g.addEventListener("pointerdown", down); g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
    $("pbody").addEventListener("scroll", () => { if (innerWidth <= 760 && st.sheet === "peek" && $("pbody").scrollTop > 10) setSheet("half"); });
  }
  function markTabs() {
    for (const n of ["tabs", "bnav"]) $(n).querySelectorAll("[data-tab]").forEach((b) => {
      const on = b.dataset.tab === st.tab;
      on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
      const ic = b.querySelector(".ms"); if (ic && n === "bnav") ic.classList.toggle("f", on);
    });
  }
  async function renderPanel() {
    markTabs();
    autoStays();
    const box = $("pbody");
    if (st.slug) { await resortView(st.slug); return; }
    if (st.piste) { await pisteView(st.piste); return; }
    if (st.point) { await pointView(st.point); return; }
    if (st.tab === "ski") box.innerHTML = await skiView();
    else if (st.tab === "powder") box.innerHTML = await powderView();
    else if (st.tab === "you") box.innerHTML = youView();
    else box.innerHTML = mapView();
    afterRender();
  }
  function afterRender() {
    const box = $("pbody");
    fillDemos(); fillBestPowder();
    bindFolds(box); bindStays(box);
    box.querySelectorAll("[data-open]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); openResort(b.dataset.open); }; });
    box.querySelectorAll("[data-openstays]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); openStays(b.dataset.openstays, b.dataset.via || "panel"); }; });
    box.querySelectorAll("[data-goregion]").forEach((b) => { b.onclick = () => { store.set("ss_region_pick", 1); flyRegion(b.dataset.goregion); }; });
    bindStations(box);
    if (window.SSC) SSC.bind(box);
    if (window.Follow) { Follow.paintFavs(); Follow.paintAlerts(); }
    if (SS.S.started) SS.Ads.start();
  }
  function adSlot(kind, x, day) {    // place + dates for the house ad (Stay22) until AdSense fills the unit
    return '<aside class="ad' + (kind === "infeed" ? " infeed" : "") + '" data-ad="' + kind + '" aria-label="Advertisement" hidden' +
      (x ? ' data-lat="' + x.lat + '" data-lon="' + x.lon + '" data-place="' + esc(x.short || x.name || "") + '" data-day="' + (day || st.day) + '"' : "") + "></aside>";
  }
  const footer = () => {
    const c = (SS.S.cfg && SS.S.cfg.contact) || {};
    return '<nav class="flinks"><a href="' + BASE + 'resorts/">All resorts</a><a href="' + BASE + 'about/">About</a><a href="' + BASE + 'editorial/">Editorial policy</a><a href="' + BASE + 'contact/">Contact</a>' +
      (SS.Auth.enabled() ? '<a href="' + BASE + 'account.html">Your account</a>' : "") + '<a href="' + BASE + 'measure.html">Measure the snow</a><a href="' + BASE + 'pricing.html">Pricing</a><a href="' + BASE + 'terms/">Terms</a><a href="' + BASE + 'privacy/">Privacy</a><a href="' + BASE + 'refund.html">Refund</a><a href="' + BASE + 'sources.html">Credits</a><a href="#" data-pcchoices>Cookie choices</a>' +
      (c.support ? '<a href="mailto:' + esc(c.support) + '">Help</a>' : "") + '<a href="#" data-ad-choices hidden>Cookie settings</a>' +
      '<span>Hotel links marked “Partner” may earn us a commission. © 2026 SnowScope · Atlas Labs</span></nav>';
  };
  const dayOf = (r) => r.days.find((y) => y.date === st.day) || r.days.find((y) => y.date === DATA.today) || r.days[r.days.length - 1];
  const the = (n) => (n === "Alps" || n === "Pyrenees" ? "the " + n : n);
  const resRow = (x, i, v, sub, nw) => '<a class="rrow' + (v ? "" : " dim") + '" href="' + BASE + "resorts/" + encodeURIComponent(x.slug) + '.html" data-open="' + esc(x.slug) + '">' +
    (i != null ? '<span class="rk">' + (i + 1) + "</span>" : "") + '<span class="nm"><b>' + esc(x.short || x.name) + "</b><small>" + esc(sub) + '</small></span><span class="val"><b>' + (v != null ? cmS(v) : "–") + "</b>" + (nw ? "<em>+" + U.dep(nw) + " new</em>" : "") + "</span></a>";

  // v2 home panel: ONE hero (big number + place + date + 7-day fresh-snow bars), a ranked list with visual weight,
  // compact region chips; empty sections are not shown
  function mapView() {
    const r = DATA.regions.find((x) => x.code === st.region) || DATA.regions[0], x = dayOf(r);
    const best = x.top[0], fresh = x.new_max_cm >= 5;
    const when = st.day === DATA.today ? I18N.t("Today") : longDay(st.day);
    const big = fresh ? "+" + cmS(x.new_max_cm) : best ? cmS(best.depth_cm) : cmS(x.max_cm || 0);
    const what = fresh ? "Fresh snow in " + the(r.name) : best ? "Deepest snow in " + the(r.name) : x.max_cm >= 1 ? "On the high peaks of " + the(r.name) : "No snow in " + the(r.name) + " yet";
    const where = fresh ? "" : best ? best.name : "";
    // 7 days of the region's biggest fresh snow (bars), today / the shown day highlighted
    const ds = r.days.slice(-9).filter((y) => !lockedDay(y.date)), mx = Math.max(5, ...ds.map((y) => y.new_max_cm || 0));   // Pro split: free days only
    const bars = '<div class="hbars" aria-hidden="true">' + ds.map((y) => '<span class="' + (y.date === st.day ? "on" : "") + (y.date > DATA.today ? " fc" : "") + '"><i style="height:' + Math.max(3, Math.round(((y.new_max_cm || 0) / mx) * 44)) + 'px"></i><b>' +
      (y.new_max_cm >= 1 ? U.dep(y.new_max_cm) : "") + "</b><small>" + (y.date === DATA.today ? esc(I18N.t("Today")) : wd(y.date)) + "</small></span>").join("") + "</div>";
    // freshness (v3 trust cue): when the pictures were built, in the visitor's time ("Updated 07:12" / "Updated 2 Nov")
    const bu = DATA.built_utc ? new Date(DATA.built_utc) : null, sameDay = bu && bu.toDateString() === new Date().toDateString();
    const upd = "";   // owner 2026-11-12: never show "Updated …" dates to visitors (data refresh daily)
    let h = favRow() + '<section class="rhero"><div class="hk"><span>' + esc(when) + " · " + esc(I18N.t(r.name)) + "</span>" + upd + '</div><div class="hn">' + big + '</div><div class="hw">' + esc(what) + (where ? ' <span class="hp">' + esc(where) + "</span>" : "") + "</div>" +
      '<div class="hs"><span><b>' + fmt(x.resorts_with_snow || 0) + "</b> " + esc(I18N.t("resorts with snow")) + "</span>" + (fresh && best ? "<span><b>" + U.depth(best.depth_cm) + "</b> " + esc(I18N.t("deepest")) + "</span>" : "") + "</div>" +
      '<div class="hc"><div class="hk2">' + esc(I18N.t("Fresh snow, last days and next days")) + "</div>" + bars + "</div></section>";
    h += followHome(r) + (window.Follow && Follow.appCard ? Follow.appCard({ via: "home" }) : "");   // "Get the app" card (owner 2026-11-12)
    if (x.top.length) {
      const dmax = Math.max(...x.top.map((t) => t.depth_cm || 0), 1);
      h += '<h2 class="h2">Deepest snow today</h2><ol class="rank">' + x.top.map((t, i) => '<li><a href="' + BASE + "resorts/" + encodeURIComponent(t.slug) + '.html" data-open="' + esc(t.slug) + '">' +
        '<span class="rk">' + (i + 1) + '</span><span class="nm"><b>' + esc(t.name) + "</b><small>" + esc(t.country || "") + (t.new_cm >= 1 ? ' · <em class="nw">+' + U.depth(t.new_cm) + "</em>" : "") + "</small>" +
        '<span class="bar"><i style="width:' + Math.round((t.depth_cm / dmax) * 100) + "%;background:" + depthCol(t.depth_cm) + '"></i></span></span><span class="v">' + cmS(t.depth_cm) + "</span></a></li>").join("") + "</ol>";
    }
    h += stationsHtml(true);
    h += adSlot("infeed", best && BY[best.slug]);
    h += '<h2 class="h2">Other regions</h2><div class="regchips">' + DATA.regions.filter((y) => y.code !== r.code).map((y) => {
      const z = dayOf(y);
      return '<button data-goregion="' + y.code + '"><b>' + esc(y.name) + "</b><small>" + (z.new_max_cm >= 1 ? "+" + U.depth(z.new_max_cm) : z.resorts_with_snow ? esc(I18N.tu("{a} resorts with snow", fmt(z.resorts_with_snow))) : esc(I18N.t("No snow yet"))) + "</small></button>";
    }).join("") + "</div>";
    // the home text is English (crawlers, English visitors); US units: its cm numbers are rewritten like the panel's
    const info = !I18N.lang || I18N.lang === "en" ? HOMEINFO.replace(/<span data-cm="(\d+)">[^<]*<\/span>/g, (m, v) => '<span data-cm="' + v + '">' + U.depth(+v) + "</span>") : "";
    return h + appCard() + info + footer();
  }
  // follow flow (follow.js, owner 2026-11-09): "Your resorts" first (favourites of this browser, with their snow on the
  // shown day), then one big powder-alert button for the region on the home panel
  function favRow() {
    if (!window.Follow) return "";
    const fs = Follow.favs().filter((f) => BY[f.s]);
    if (!fs.length) return "";
    const di = RDATES ? RDATES.indexOf(st.day) : -1;
    return Follow.yourRow(fs.map((f) => { const x = BY[f.s], s = (di >= 0 && x.snow[di]) || [];
      return { slug: f.s, name: x.short || x.name, depth: s[0] ? U.depth(s[0]) : "", fresh: s[1] >= 1 ? U.depth(s[1]) : "" }; }));
  }
  function followHome(r) {
    if (!window.Follow) return "";
    return '<button class="fw-big" data-fw-alert data-fw-slug="" data-fw-region="' + esc(r.code) + '" data-fw-via="home"><span class="ms f" aria-hidden="true">notifications_active</span><span><b>' +
      esc(I18N.tu("Powder alert for {a}", I18N.lang === "en" || !I18N.lang ? the(r.name) : I18N.t(r.name))) + "</b><small>" + esc(I18N.t("Free: a message when fresh snow is coming, and the forecast every morning.")) + "</small></span></button>";
  }
  function followResort(x) {
    if (!window.Follow) return '<button class="rowlink alertrow" data-alert="' + esc(x.slug) + '"><span class="ms">notifications_active</span><span><b>' + esc(I18N.t("Get a powder alert")) + "</b></span></button>";
    return '<div class="fw-pair"><button class="fw-fav" data-fw-fav data-fw-slug="' + esc(x.slug) + '" data-fw-name="' + esc(x.short || x.name) + '" data-fw-region="' + esc(x.dom || "") + '" aria-pressed="false">' +
      '<span class="ms" aria-hidden="true">star</span><span class="fw-lbl">' + esc(I18N.t("Favourite")) + "</span></button>" +
      '<button class="fw-big" data-fw-alert data-fw-slug="' + esc(x.slug) + '" data-fw-name="' + esc(x.short || x.name) + '" data-fw-region="' + esc(x.dom || "") + '" data-fw-via="resort"><span class="ms f" aria-hidden="true">notifications_active</span><span><b>' +
      esc(I18N.tu("Powder alert for {a}", x.short || x.name)) + "</b><small>" + esc(I18N.t("Free: a message when fresh snow is coming, and the forecast every morning.")) + "</small></span></button></div>";
  }
  function appCard() {
    if (SS.inApp && SS.inApp()) return "";
    const ios = SS.platform && SS.platform() === "ios";        // Peak finder is in the Android app only
    return '<a class="teaser" href="' + esc(SS.appUrl("teaser")) + '" style="margin-top:18px"><span class="ic" style="background:linear-gradient(160deg,#3B8BFF,#1463F3)"><span class="ms f">' + (ios ? "phone_iphone" : "smartphone") + '</span></span><span><b>Every slope, every day</b><small>' + (ios ? "The sharpest snow map and powder alerts in the app." : "The sharpest snow map, powder alerts and Peak finder in the app.") + "</small></span></a>";
  }
  // ------------------------------------------------------------------ recommender (Where to ski / Powder near you)
  const RADII = [50, 100, 200, 400, 0];
  const nextSat = () => { for (let k = 1; k < 8; k++) { const d = addDays(DATA.today, k); if (D(d).getUTCDay() === 6) return d; } return null; };
  const kmTo = (o, x) => Math.hypot((x.lon - o.lon) * Math.cos(o.lat * Math.PI / 180), x.lat - o.lat) * 111.2;
  const weekendDay = () => { for (let k = 0; k < 7; k++) { const d = addDays(DATA.today, k); if (D(d).getUTCDay() === 6) return d; } return null; };
  const dayIdx = (res, when) => {
    if (when === "tomorrow") return res.dates.indexOf(addDays(DATA.today, 1));
    if (when === "weekend") { for (let k = 0; k < 7; k++) { const d = addDays(DATA.today, k); if (D(d).getUTCDay() === 6) return res.dates.indexOf(d); } return -1; }
    return res.dates.indexOf(DATA.today);
  };
  function setOrigin(o) { st.origin = o; store.set("ss_origin", o); renderPanel(); if (map && o) map.flyTo({ center: [o.lon, o.lat], zoom: o.zoom || 8, duration: 1200 }); }
  function locate(quiet) {
    if (!("geolocation" in navigator)) { if (!quiet) toast("Location not available"); return; }
    navigator.geolocation.getCurrentPosition((p) => setOrigin({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), label: "Near me", me: true }),
      () => { st.geoDenied = true; if (!quiet) toast("Location not available"); renderPanel(); }, { maximumAge: 6e5, timeout: 10000 });
  }
  document.querySelectorAll("a[data-blog]").forEach((a) => { a.href = BASE + "blog/" + ((window.I18N && I18N.lang) || "en") + "/"; });
  function zoomControls() {
    if ($("zoomctl")) return;
    const z = document.createElement("div");
    z.id = "zoomctl"; z.className = "zoomctl glass"; z.setAttribute("role", "group"); z.setAttribute("aria-label", "Map controls");
    z.innerHTML = (window.Follow ? '<button class="zbell" data-fw-alert data-fw-via="map" aria-label="Powder alert" title="Powder alert"><span class="ms f">notifications_active</span></button>' : "") + '<button data-z="1" aria-label="Zoom in" title="Zoom in"><span class="ms">add</span></button><span class="sep"></span>' +
      '<button data-z="-1" aria-label="Zoom out" title="Zoom out"><span class="ms">remove</span></button>' +
      '<button id="northBtn" aria-label="Reset north" title="Reset north" hidden><span class="ms" id="northIc">navigation</span></button>' +
      '<button data-me aria-label="Show my position" title="Show my position"><span class="ms">my_location</span></button>' +
      '<button data-3d aria-pressed="' + !!st.terrain + '" aria-label="3D view" title="3D view (T)"><span class="t3">3D</span></button>';
    $("panel").parentNode.appendChild(z);
    z.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || !map) return;
      if (b.dataset.z) map.easeTo({ zoom: map.getZoom() + +b.dataset.z, duration: 260 });
      else if (b.id === "northBtn") map.easeTo({ bearing: 0, pitch: 0, duration: 500 });
      else if (b.hasAttribute("data-3d")) { toggleOver("terrain"); b.setAttribute("aria-pressed", !!st.terrain); }
      else if (b.hasAttribute("data-me")) {
        if (!("geolocation" in navigator)) { toast("Location not available"); return; }
        b.classList.add("busy");
        navigator.geolocation.getCurrentPosition((p) => { b.classList.remove("busy"); setOrigin({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), label: "Near me", me: true, zoom: Math.max(10, map.getZoom()) }); },
          () => { b.classList.remove("busy"); toast("Location not available"); }, { maximumAge: 6e5, timeout: 10000 });
      }
    };
    const north = () => { const nb = $("northBtn"); if (!nb) return; const r = Math.abs(map.getBearing()) > 0.5 || map.getPitch() > 1; nb.hidden = !r; $("northIc").style.transform = "rotate(" + (-map.getBearing()) + "deg)"; };
    map.on("rotate", north); map.on("pitch", north); map.on("load", north);
  }
  function verdictOf(dep, n24, n72) {
    if (n24 >= 20) return "Powder day: lots of fresh snow.";
    if (n72 >= 20) return "Fresh snow in the last days.";
    if (dep >= 100) return "Deep snow.";
    if (dep >= 40) return "Good snow cover.";
    if (dep >= 10) return "Some snow.";
    return dep >= 1 ? "A thin layer." : "No snow yet.";
  }
  function bestDay(res, x) {
    let b = null;
    res.dates.forEach((d, i) => { if (d < DATA.today || lockedDay(d)) return; const s = x.snow[i] || []; const v = (s[1] || 0) * 3 + (s[0] || 0); if (s[0] != null && (!b || v > b[1])) b = [d, v]; });
    return b ? (b[0] === DATA.today ? "Today" : wd(b[0]) + " " + dnum(b[0])) : "";
  }
  function card(res, x, i, ti, dist) {
    const s = x.snow[ti] || [], n72 = (x.snow[res.dates.indexOf(DATA.today)] || [])[2];
    return '<article class="card reco"><div class="rh"><span class="rk">' + (i + 1) + '</span><span class="nm"><b>' + esc(x.short) + "</b><small>" +
      esc([x.country, dist != null ? U.dist(Math.round(dist)) + " away" : "", x.top_m ? "top " + U.elev(x.top_m) : ""].filter(Boolean).join(" · ")) + "</small></span></div>" +
      '<p class="verdict">' + verdictOf(s[0] || 0, s[1] || 0, n72 || 0) + "</p>" +
      '<div class="stats"><div class="stat"><b>' + (s[0] != null ? cmS(s[0]) : "–") + "</b><small>upper slopes</small></div>" +
      '<div class="stat"><b>' + (s[1] ? "+" + cmS(s[1]) : "–") + "</b><small>new, 24 h</small></div>" +
      '<div class="stat"><b>' + (n72 ? "+" + cmS(n72) : "–") + "</b><small>new, 3 days</small></div></div>" +
      (bestDay(res, x) ? '<p class="none" style="padding:0 0 8px">Best day: <b style="color:var(--ink)">' + bestDay(res, x) + "</b></p>" : "") +
      '<div class="acts3"><a class="btn tonal" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + x.lat + "," + x.lon + '"><span class="ms">directions_car</span>Directions</a>' +
      (staysOn() ? '<button class="btn tonal" data-openstays="' + esc(x.slug) + '" data-via="ski" title="Places to stay (partner)"><span class="ms">hotel</span>Stay</button>' : "") +
      '<button class="btn tonal" data-open="' + esc(x.slug) + '"><span class="ms">info</span>Details</button>' +
      '<button class="btn ink" data-share="' + esc(x.slug) + '" data-sd="' + (res.dates[ti] || DATA.today) + '"><span class="ms">share</span>Share</button></div></article>';
  }
  function originBar(res) {
    const o = st.origin, S2 = st.ski;
    return '<div class="origin"><span class="ms">' + (o && o.me ? "near_me" : "location_on") + '</span><div class="find2"><input id="skiQ" type="search" autocomplete="off" placeholder="City or resort" aria-label="City or resort" value="' +
      esc(o && !o.me ? o.label : "") + '"><ul id="skiQl" hidden></ul></div><button class="btn tonal" data-locate><span class="ms">my_location</span>' + (o && o.me ? "Near me" : "Use my location") + "</button></div>" +
      '<div class="pills inl" role="group" aria-label="Distance">' + RADII.map((r) => '<button class="pill" data-radius="' + r + '" aria-pressed="' + (S2.radius === r) + '">' + (r ? "within " + U.dist(r) : "Anywhere") + "</button>").join("") + "</div>";
  }
  async function placeSearch(q) {
    const res = await RES.catch(() => null), norm = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(), nq = norm(q);
    const out = res ? res.rows.filter((x) => norm(x.name).includes(nq)).slice(0, 4).map((x) => ({ label: x.short, sub: x.country, lat: x.lat, lon: x.lon })) : [];
    if (q.length >= 3) {              // Photon (komoot, OpenStreetMap data): free place search, no key
      try {
        const lg = ["en", "de", "fr", "it"].includes((window.I18N && I18N.lang) || "en") ? I18N.lang : "en";
        const j = await SS.getJSON("https://photon.komoot.io/api/?limit=5&lang=" + lg + "&q=" + encodeURIComponent(q));
        for (const f of j.features || []) {
          const pr = f.properties || {};
          out.push({ label: pr.name || q, sub: [pr.state, pr.country].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] });
        }
      } catch { /* resorts only */ }
    }
    return out.slice(0, 8);
  }
  async function skiView() {
    const res = await RES.catch(() => null);
    if (!res) return '<p class="msg">Resorts are loading…</p>';
    const S2 = st.ski, o = st.origin;
    if (S2.when === "weekend" && lockedDay(weekendDay())) S2.when = "today";     // Pro split: the weekend ranking is Pro
    if (!o && !st.geoDenied && !st.geoAsked) { st.geoAsked = true; locate(true); }
    const ti = dayIdx(res, S2.when);
    // v3 (UX audit P1): the same distance slider as Powder instead of 5 pills; depth / fresh snow folded under "Filters"
    // (open when one is set), so the first result shows without scrolling
    const ri = RADII.indexOf(S2.radius) < 0 ? 2 : RADII.indexOf(S2.radius), nf = (S2.min ? 1 : 0) + (S2.fresh ? 1 : 0);
    let h = '<div class="over">Ski finder</div><h1>Where to ski ' + ({ today: "today", tomorrow: "tomorrow", weekend: "this weekend" })[S2.when] + '</h1><div class="nopills">' + originBar(res) + "</div>" +
      '<label class="range"><span>' + (S2.radius ? "within " + U.dist(S2.radius) : "Anywhere") + '</span><input type="range" min="0" max="' + (RADII.length - 1) + '" step="1" value="' + ri + '" data-radius-range aria-label="Distance"></label>' +
      '<div class="filters"><div class="seg2" role="group" aria-label="Day">' + ["today", "tomorrow", "weekend"].map((w) => '<button data-when="' + w + '" aria-pressed="' + (S2.when === w) + '">' + ({ today: "Today", tomorrow: "Tomorrow", weekend: "Weekend" })[w] + (w === "weekend" && lockedDay(weekendDay()) ? ' <span class="ms f" style="font-size:14px;color:var(--gold-ink)" aria-label="Pro">lock</span>' : "") + "</button>").join("") + "</div></div>" +
      '<details class="morefilt"' + (nf ? " open" : "") + '><summary><span class="ms">tune</span>Filters' + (nf ? ' <span class="nfb">' + nf + "</span>" : "") + "</summary>" +
      '<div class="filters"><div class="seg2" role="group" aria-label="Snow on the upper slopes">' + [0, 10, 30, 60].map((v) => '<button data-min="' + v + '" aria-pressed="' + (S2.min === v) + '">' + (v ? U.dep(v) + "+ " + U.du() : "Any snow") + "</button>").join("") + "</div>" +
      '<button class="pill" data-fresh aria-pressed="' + S2.fresh + '">Fresh snow only</button></div></details>';
    if (ti < 0) return h + '<div class="prolock"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>This day is further than the free days.</b> Pro shows the full week ahead.</p></div>' + footer();
    const t3 = res.dates.indexOf(DATA.today);
    let rows = res.rows.map((x) => [x, o ? kmTo(o, x) : null]).filter(([x, d]) => {
      const sn = x.snow[ti] || [];
      if (sn[0] == null || sn[0] < Math.max(1, S2.min)) return false;
      if (S2.fresh && !((sn[1] || 0) >= 1 || ((x.snow[t3] || [])[2] || 0) >= 1)) return false;
      if (!o) return x.dom === st.region;
      return !S2.radius || d <= S2.radius;
    });
    const score = ([x, d]) => { const sn = x.snow[ti] || []; return (sn[0] || 0) + 3 * (sn[1] || 0) + 1.5 * ((x.snow[t3] || [])[2] || 0) - (d != null && S2.radius ? d / 10 : 0); };
    rows.sort((a, b) => score(b) - score(a));
    rows = rows.slice(0, 25);
    h += '<p class="none" style="padding:2px 0 8px"><span>' + (o ? (o.me ? "Around you" : "Around " + esc(o.label)) : esc(NAMES[st.region] || "")) + "</span> · <span>" + rows.length + " resorts</span></p>";
    if (!rows.length) h += '<p class="none">No resort with snow matches. Try a bigger distance or "Anywhere".</p>';
    h += rows.map(([x, d], i) => (i === 5 ? adSlot("banner", rows[0][0], res.dates[ti]) : "") + card(res, x, i, ti, d)).join("");
    if (rows.length) h += '<button class="btn ghost" data-propost="ski" style="margin:4px 0 8px"><span class="ms">add_photo_alternate</span>Create post' + (st.pro ? "" : ' <span class="pro">PRO</span>') + "</button>";
    return h + footer();
  }
  const FLAG = { Switzerland: "🇨🇭", "United States": "🇺🇸", Austria: "🇦🇹", Norway: "🇳🇴", France: "🇫🇷", Italy: "🇮🇹", Germany: "🇩🇪", Finland: "🇫🇮", Sweden: "🇸🇪", Canada: "🇨🇦",
    Slovenia: "🇸🇮", Spain: "🇪🇸", Andorra: "🇦🇩", Morocco: "🇲🇦", Liechtenstein: "🇱🇮", Croatia: "🇭🇷", Estonia: "🇪🇪", Russia: "🇷🇺" };
  const flagOf = (c) => (c || "").split(" / ").map((x) => FLAG[x.trim()] || "").join("");
  const newTier = (n) => (n >= 30 ? "#0C2C84" : n >= 10 ? "var(--accent-ink)" : "var(--ink)");
  function strip7(res, x) {         // fresh snow per day over the free window: small bars with the day letters
    const idx = res.dates.map((d, i) => i).filter((i) => !lockedDay(res.dates[i]));   // Pro split: free days only
    const dates = idx.map((i) => res.dates[i]);
    const n = dates.length, W = 300, H = 54, bw = W / n, vals = idx.map((i) => (x.snow[i] || [])[1] || 0), max = Math.max(5, ...vals);
    let o = '<svg class="strip7" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true">';
    dates.forEach((d, i) => { const h = (vals[i] / max) * 24, today = d === DATA.today;
      o += '<rect x="' + (i * bw + bw * 0.2) + '" y="' + (36 - h) + '" width="' + bw * 0.6 + '" height="' + Math.max(h, 1.5) + '" rx="2" fill="' + (today ? "var(--ink)" : d > DATA.today ? "var(--accent-tint)" : "var(--accent)") + '"/>' +
        (vals[i] >= 1 ? '<text x="' + (i * bw + bw / 2) + '" y="' + (32 - h) + '" text-anchor="middle" class="lbl">+' + U.dep(vals[i]) + "</text>" : "") +
        '<text x="' + (i * bw + bw / 2) + '" y="50" text-anchor="middle">' + esc(today ? "Today" : wd(d).slice(0, 2)) + "</text>"; });
    return o + "</svg>";
  }
  const trendOf = (x, ti) => { const a = (x.snow[ti] || [])[0], b = (x.snow[ti - 1] || [])[0]; if (a == null || b == null) return ""; const d = a - b;
    return d >= 1 ? '<em class="nw"><span class="ms">arrow_upward</span>' + U.dep(d) + " vs yesterday</em>" : d <= -1 ? '<em class="dn"><span class="ms">arrow_downward</span>' + U.dep(-d) + " vs yesterday</em>" : ""; };
  async function powderView() {
    const res = await RES.catch(() => null);
    if (!res) return '<p class="msg">Resorts are loading…</p>';
    await loadStations();
    const ti = res.dates.indexOf(DATA.today), k = NW_RES[st.nw === 3 ? 2 : st.nw] || 1, o = st.origin, R = st.ski.radius;
    const nwk = st.nw === 7 ? 7 : st.nw > 1 ? 2 : 1;
    const fresh = res.rows.filter((x) => x.snow[ti] && x.snow[ti][k] >= 1);
    let rows = fresh.filter((x) => !o || !R || kmTo(o, x) <= R).sort((a, b) => b.snow[ti][k] - a.snow[ti][k]).slice(0, 25);
    let title = rows.length ? (o ? "Powder near you" : "Fresh snow today") : (o ? "No fresh snow near you" : "No fresh snow today"), far = false;
    if (o && !rows.length && fresh.length) {       // outside the snow regions (or nothing within the radius): the nearest fresh snow from the position
      rows = fresh.sort((a, b) => kmTo(o, a) - kmTo(o, b)).slice(0, 25); far = true; title = "Nearest powder from your position";
    }
    const top = rows[0];
    // Pro split (owner 2026-11-18): the free ranking is the top 3, the others are counted behind a locked row
    const rkLocked = !!(SS.locked && SS.locked("ranking_full"));
    const rkMore = rkLocked ? Math.max(0, (far ? fresh.length : fresh.filter((x) => !o || !R || kmTo(o, x) <= R).length) - 3) : 0;
    if (rkLocked) rows = rows.slice(0, 3);
    let h = '<div class="over">Powder</div><h1>' + title + '</h1><div class="nopills">' + originBar(res) + "</div>";
    const ri = RADII.indexOf(R) < 0 ? 2 : RADII.indexOf(R);
    h += '<div class="filters"><div class="seg2" role="group" aria-label="Period">' + [[1, "24 hours"], [2, "48 hours"], [7, "7 days"]].map(([w, l]) => '<button data-pnw="' + w + '" aria-pressed="' + (nwk === w) + '">' + l + "</button>").join("") + "</div>" +
      '<button class="btn tonal" data-showpowder><span class="ms">map</span>Show on the map</button></div>' +
      '<label class="range"><span>' + (R ? "within " + U.dist(R) : "Anywhere") + '</span><input type="range" min="0" max="' + (RADII.length - 1) + '" step="1" value="' + ri + '" data-radius-range aria-label="Distance"></label>';
    if (top) {
      const tsn = top.snow[ti] || [], n7 = tsn[4] || 0;
      h += '<article class="card pwhero"><div class="over">' + (far ? "Nearest fresh snow" : nwk === 7 ? "Best powder, 7 days" : nwk === 2 ? "Best powder, 48 h" : "Best powder today") + '</div>' +
        '<div class="pwtop"><div class="nm"><b>' + esc(top.short) + "</b><small>" + flagOf(top.country) + " " + esc([top.country, o ? U.dist(Math.round(kmTo(o, top))) + " away" : ""].filter(Boolean).join(" · ")) + "</small></div>" +
        '<b class="big" style="color:' + newTier(tsn[k]) + '">+' + cmS(tsn[k]) + "</b></div>" +
        '<div class="stats"><div class="stat"><b>' + (tsn[0] != null ? cmS(tsn[0]) : "–") + "</b><small>on the upper slopes</small></div>" +
        '<div class="stat"><b>' + (nwk > 1 ? (tsn[1] ? "+" + cmS(tsn[1]) : "–") : (n7 ? "+" + cmS(n7) : "–")) + "</b><small>" + (nwk > 1 ? "in 24 hours" : "in 7 days") + "</small></div>" +
        '<div class="stat"><b>' + (top.top_m ? fmt(top.top_m) + "<small>m</small>" : "–") + "</b><small>upper slopes</small></div></div>" +
        strip7(res, top) + measuredHtml(top.lat, top.lon, top.top_m || null, false) +
        (staysOn() ? '<button class="rowlink stayrow" data-openstays="' + esc(top.slug) + '" data-via="powder"><span class="ms">hotel</span><span><b>' + esc(I18N.tu("Places to stay near {a}", top.short)) + "</b><small>" +
          esc(D(st.day > DATA.today ? st.day : DATA.today).toLocaleDateString(LOC, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })) + ' · <span class="partner">' + esc(I18N.t("Partner")) + '</span></small></span><span class="ms">chevron_right</span></button>' : "") +
        '<button class="rowlink alertrow" data-alert="' + esc(top.slug) + '"><span class="ms">notifications_active</span><span><b>' + esc(I18N.t("Get a powder alert")) + "</b><small>" + esc(I18N.tu("An e-mail when {a} gets fresh snow overnight.", top.short)) + '</small></span><span class="ms">chevron_right</span></button>' +
        '<div class="acts3"><button class="btn ink" data-open="' + esc(top.slug) + '"><span class="ms">info</span>Details</button><a class="btn tonal" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + top.lat + "," + top.lon + '"><span class="ms">directions_car</span>Directions</a>' +
        '<button class="btn tonal" data-share="' + esc(top.slug) + '" data-sd="' + DATA.today + '"><span class="ms">share</span>Share</button></div></article>';
    }
    if (window.SSC && rows.length >= 3) h += SSC.powder(rows.map((x) => ({ slug: x.slug, name: x.short, n24: x.snow[ti][1] || 0, nw: x.snow[ti][k] || 0, dep: x.snow[ti][0] || 0, href: BASE + "resorts/" + encodeURIComponent(x.slug) + ".html" })), nwk, rampCol);
    h += rows.length ? rows.map((x, i) => (i === 5 ? adSlot("infeed", rows[0], DATA.today) : "") + '<a class="rrow pw" href="' + BASE + "resorts/" + encodeURIComponent(x.slug) + '.html" data-open="' + esc(x.slug) + '"><span class="rk' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</span><span class="nm"><b>' + flagOf(x.country) + " " + esc(x.short) + "</b><small>" +
      esc([x.country, o ? U.dist(Math.round(kmTo(o, x))) + " away" : NAMES[x.dom] || ""].filter(Boolean).join(" · ")) + " " + trendOf(x, ti) + '</small>' + measuredHtml(x.lat, x.lon, x.top_m || null, true) + '</span>' +
      '<span class="val"><b style="color:' + newTier(x.snow[ti][k]) + '">+' + cmS(x.snow[ti][k]) + "</b><em>" + (nwk > 1 ? "+" + U.dep(x.snow[ti][1] || 0) + " in 24 h" : "+" + U.dep(x.snow[ti][4] || 0) + " in 7 days") + " · " + U.depth(x.snow[ti][0] || 0) + " deep</em></span></a>").join("")
      : '<p class="none">' + esc(I18N.tu("Nothing over {b} cm in the last {a}. Check tomorrow.", I18N.t(nwk === 7 ? "7 days" : nwk === 2 ? "48 hours" : "24 hours"), U.dep(1))) + "</p>";
    if (rkMore > 0) h += '<button type="button" class="rrow plock" data-pro-lock="ranking_full" data-src="ranking"><span class="ms f">lock</span>' + esc(I18N.tu("+{a} more resorts with Pro", rkMore)) + "</button>";
    if (rows.length) h += '<button class="btn ghost" data-propost="powder" style="margin-top:10px"><span class="ms">add_photo_alternate</span>Create post' + (st.pro ? "" : ' <span class="pro">PRO</span>') + "</button>";
    h += '<div id="bestPw" data-region="' + esc(st.region || "ALPS") + '"></div>';   // best powder, next 3 / 7 days (fillBestPowder)
    const storms = (DATA.storms || []).map((x, i) => [x, i]).sort((a, b) => b[0].cm - a[0].cm).slice(0, 8);
    h += '<div class="sect">Snow storms</div>' + (storms.length ? storms.map(([x, i]) => '<article class="card storm"><div class="over">' + esc((x.date === DATA.today ? "Today" : wd(x.date) + " " + dnum(x.date)) + " · " + (NAMES[x.region] || "")) + '</div>' +
      '<div class="pwtop"><div class="nm"><b>' + esc(x.place || NAMES[x.region] || x.region) + "</b><small>" + (x.hours === 72 ? "in 3 days" : "in 24 hours") + "</small></div><b class=\"big\" style=\"color:" + newTier(x.cm) + '">+' + cmS(x.cm) + "</b></div>" +
      measuredHtml(x.lat, x.lon, null, true) +
      '<div data-ptrip data-ptrip-mode="chip" data-where="storm" data-lat="' + x.lat + '" data-lon="' + x.lon + '" data-place="' + esc(x.place || "") + '" data-day="' + esc(x.date) + '"></div>' +
      '<div class="acts3">' + (x.slug ? '<button class="btn tonal" data-open="' + esc(x.slug) + '"><span class="ms">info</span>Details</button>' : "") +
      '<a class="btn tonal" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + x.lat + "," + x.lon + '"><span class="ms">directions_car</span>Directions</a>' +
      '<button class="btn ink" data-storm="' + i + '"><span class="ms">add_photo_alternate</span>Post image</button></div></article>').join("")
      : '<p class="none">' + esc(I18N.tu("No snow storm right now ({a} cm or more).", U.depN(20))) + "</p>");
    h += '<button class="btn ghost" data-viewpost style="margin-top:10px"><span class="ms">photo_camera</span>Post of this map view</button>';
    h += '<div id="demos3d"></div>';
    let shown = false; try { shown = !!sessionStorage.getItem("ss_stormstay"); } catch { /* private */ }
    const s0 = (DATA.storms || []).find((x) => x.slug);
    if (s0 && !shown && stayHref(s0.lat, s0.lon, s0.place, "storm")) {
      try { sessionStorage.setItem("ss_stormstay", "1"); } catch { /* private */ }
      h += '<a class="teaser" target="_blank" rel="sponsored noopener" href="' + esc(stayHref(s0.lat, s0.lon, s0.place, "storm", nextSat())) + '" style="margin-top:12px"><span class="ic" style="background:linear-gradient(160deg,#3B8BFF,#1463F3)"><span class="ms f">hotel</span></span><span><b>Powder this weekend?</b><small>Book a bed near ' + esc(s0.place) + ' · <span class="partner">Partner</span></small></span></a>';
    }
    h += '<a class="teaser" href="' + esc(SS.appUrl()) + '" style="margin-top:16px"><span class="ic" style="background:linear-gradient(160deg,#3B8BFF,#1463F3)"><span class="ms f">notifications</span></span><span><b>Powder alerts</b><small>Get a message when fresh snow is coming to your resorts. In the app.</small></span></a>';
    return h + footer();
  }
  function youView() {
    const S = SS.S, u = S.user;
    let acc;
    if (!SS.Auth.enabled()) acc = '<div class="card"><b>Your SnowScope account</b><p class="none" style="padding:4px 0 0">Your account and Pro live in the app. Signing in here is coming soon.</p></div>';
    else if (!u) acc = '<div class="card"><b>One account for the app and the website</b><p class="none" style="padding:4px 0 8px">Sign in to remove ads and unlock Pro if you have it.</p><button class="btn ink" data-signin>Sign in</button> <button class="btn ghost" data-signup>Create an account</button></div>';
    else acc = '<div class="card"><b>' + esc(u.displayName || u.email || "Signed in") + '</b><p class="none" style="padding:2px 0 8px">' + (S.pro ? '<span class="pro"><span class="ms f">workspace_premium</span>PRO</span> You have SnowScope Pro.' : S.state === "no_account" ? "Open the app once with this account to connect it." : S.state === "api_down" ? "Pro data is updating, try again in a minute." : "Free plan") + '</p><a class="btn tonal" href="' + BASE + 'account.html">Manage account</a></div>';
    const pro = S.pro ? "" : !SS.webPro() ? '<div class="card"><span class="pro"><span class="ms f">workspace_premium</span>PRO</span><p style="margin:8px 0;font-size:14px;color:var(--ink2)">Everything on the website is free. SnowScope Pro names every peak around you in the Android app, creates 3D videos and removes the ads, here and in the app: €4.99 a month or €29.99 for the whole season (1 year).</p>' + (window.SSPay && SSPay.enabled() ? '<button class="btn ink" data-buy-pro>Get Pro</button>' : '<a class="btn ink" href="' + esc(SS.appUrl()) + '">Get the app</a>') + '</div>' : '<div class="card"><span class="pro"><span class="ms f">workspace_premium</span>PRO</span><p style="margin:8px 0;font-size:14px;color:var(--ink2)">No ads, the sharpest snow map, 15 days, powder on every day, wind, freezing level, satellite snow, 7-day resort forecasts and past winters.</p>' + (window.SSPay && SSPay.enabled() ? '<button class="btn ink" data-buy-pro>Get Pro</button>' : '<a class="btn ink" href="' + esc(SS.appUrl()) + '">Get Pro in the app</a>') + '</div>';
    const teaser = (icon, bg, t, s) => '<a class="teaser" href="' + esc(SS.appUrl()) + '"><span class="ic" style="background:' + bg + '"><span class="ms f">' + icon + "</span></span><span><b>" + t + "</b><small>" + s + "</small></span></a>";
    const hide = S.pro ? '<button class="row" role="switch" data-nostay aria-checked="' + !store.get("ss_nostay") + '"><span class="ic"><span class="ms">hotel</span></span><span class="tx"><b>Hotel suggestions</b><small>Places to stay near resorts</small></span><span class="sw-t"></span></button>' : "";
    const units = '<div class="sect">Units</div><div class="seg2" role="group" aria-label="Units"><button data-units="metric" aria-pressed="' + !U.us() + '">Metric · cm, m, km, °C</button><button data-units="us" aria-pressed="' + U.us() + '">US · in, ft, mi, °F</button></div>';
    return '<div class="over">You</div><h1>Your SnowScope</h1>' + acc + pro + hide + units +
      '<a class="teaser" data-blog href="' + BASE + "blog/" + (I18N.lang || "en") + '/" style="margin-top:14px"><span class="ic" style="background:linear-gradient(160deg,#3B8BFF,#1463F3)"><span class="ms f">article</span></span><span><b>Snow reports</b><small>Daily snow reports for every region</small></span></a>' +
      '<div class="sect">3D videos</div>' +
      '<a class="teaser" href="' + BASE + 'studio.html"><span class="ic" style="background:linear-gradient(160deg,#6E59F2,#4330C9)"><span class="ms f">movie</span></span><span><b>Create a 3D video</b><small>A flyover of any summit or ski circuit with today\'s snow.</small></span></a>' +
      '<div class="sect">Only in the app</div>' +
      (SS.platform && SS.platform() === "ios" ? "" :                // Peak finder + Ski days: Android app only (iOS 1.0)
      teaser("landscape", "linear-gradient(160deg,#F2662B,#C9381A)", "Peak finder", "Point your camera at the mountains to name every summit.") +
      teaser("timeline", "linear-gradient(160deg,#3B8BFF,#1463F3)", "Ski days", "Record your day: distance, runs, vertical.")) +
      teaser("notifications", "linear-gradient(160deg,#3B8BFF,#1463F3)", "Powder alerts", "A message when fresh snow is coming.") + footer();
  }
  $("pbody").addEventListener("click", (e) => {
    const w = e.target.closest("[data-when]"), p7 = e.target.closest("[data-pnw]");
    if (w && w.dataset.when === "weekend" && lockedDay(weekendDay())) { SS.proSell("ranking_full", { src: "weekend", title: "See the weekend ranking with Pro" }); return; }   // Pro split
    if (w) { st.ski.when = w.dataset.when; renderPanel(); }
    const rb = e.target.closest("[data-radius]"); if (rb) { st.ski.radius = +rb.dataset.radius; store.set("ss_radius", st.ski.radius); renderPanel(); }
    const rr = e.target.closest("[data-radius-range]"); if (rr) { st.ski.radius = RADII[+rr.value] || 0; store.set("ss_radius", st.ski.radius); renderPanel(); }
    const mb = e.target.closest("[data-min]"); if (mb) { st.ski.min = +mb.dataset.min; renderPanel(); }
    if (e.target.closest("[data-fresh]")) { st.ski.fresh = !st.ski.fresh; renderPanel(); }
    if (e.target.closest("[data-locate]")) locate(false);
    const shb = e.target.closest("[data-share]"); if (shb) { e.preventDefault(); shareResort(shb.dataset.share, shb.dataset.sd); }
    const ql = e.target.closest("[data-place]"); const pl = ql && st.places ? st.places[+ql.dataset.place] : null; if (pl) { setOrigin({ lat: pl.lat, lon: pl.lon, label: pl.label, zoom: 8 }); }
    if (p7) { st.nw = +p7.dataset.pnw; renderPanel(); drawPins(); if (st.main === "powder") { renderMain(); drawLegend(); } }
    if (e.target.closest("[data-showpowder]")) { setMain("powder"); if (innerWidth <= 760) setSheet("peek"); }
    if (e.target.closest("[data-signup]")) SS.signInModal("up");
    const ub = e.target.closest("[data-units]"); if (ub && ub.dataset.units !== U.mode()) { U.set(ub.dataset.units); location.reload(); }
    if (e.target.closest("[data-nostay]")) { store.set("ss_nostay", store.get("ss_nostay") ? null : 1); drawStays(); renderPanel(); }
    const sb = e.target.closest("[data-storm]");
    if (sb) stormPost(DATA.storms[+sb.dataset.storm]);
    if (e.target.closest("[data-viewpost]")) viewPost();
    const al = e.target.closest("[data-alert]");      // older alert rows: the follow flow when follow.js is there
    if (al) { if (window.Follow) Follow.open({ slug: al.dataset.alert, via: st.slug ? "resort" : "home" }); else alertSheet(al.dataset.alert); }
    const pp = e.target.closest("[data-propost]");
    if (pp) proPost(pp.dataset.propost);
  });
  $("pbody").addEventListener("change", (e) => {     // the distance slider by keyboard (click covers the mouse)
    const rr = e.target.closest("[data-radius-range]"); if (rr && RADII[+rr.value] !== st.ski.radius) { st.ski.radius = RADII[+rr.value] || 0; store.set("ss_radius", st.ski.radius); renderPanel(); }
  });
  let qT = 0;
  $("pbody").addEventListener("input", (e) => {
    if (e.target.id !== "skiQ") return;
    clearTimeout(qT);
    const q = e.target.value.trim();
    qT = setTimeout(async () => {
      const ul = $("skiQl"); if (!ul) return;
      if (q.length < 2) { ul.hidden = true; return; }
      st.places = await placeSearch(q);
      ul.innerHTML = st.places.map((p, i) => '<li><button data-place="' + i + '"><b>' + esc(p.label) + "</b> <small>" + esc(p.sub || "") + "</small></button></li>").join("");
      ul.hidden = !st.places.length;
    }, 250);
  });
  $("pbody").addEventListener("change", (e) => {
    if (e.target.id === "skiRegion") { st.ski.region = e.target.value; st.ski.country = ""; renderPanel(); }
    if (e.target.id === "skiCountry") { st.ski.country = e.target.value; renderPanel(); }
  });

  // ------------------------------------------------------------------ any point: season vs past winters + next days
  function openPoint(pt, { quiet = false } = {}) {
    st.point = { lat: +pt.lat.toFixed(4), lon: +pt.lon.toFixed(4), name: pt.name || "" }; st.slug = null; clearPiste();
    history.replaceState(null, "", BASE + "?p=" + st.point.lat + "," + st.point.lon + (st.day !== DATA.today ? "&d=" + st.day : "") + (st.point.name ? "&n=" + encodeURIComponent(st.point.name) : "") + location.hash.replace(/^#@.*/, ""));
    if (map && map.getSource("pt")) map.getSource("pt").setData({ type: "Feature", geometry: { type: "Point", coordinates: [st.point.lon, st.point.lat] } });
    if (innerWidth <= 760 && !quiet) setSheet("half");
    $("pbody").scrollTop = 0;
    renderPanel();
    SS.pageView("/?p=" + st.point.lat + "," + st.point.lon);
  }
  // ------------------------------------------------------------------ piste transect: tap a piste (pistes layer on)
  const PCOL = { novice: "#0B7A53", easy: "#1463F3", intermediate: "#D7263D", advanced: "#111111", expert: "#111111", freeride: "#E58A00" };
  const PNAME = { novice: "Beginner", easy: "Easy", intermediate: "Intermediate", advanced: "Advanced", expert: "Expert", freeride: "Freeride" };
  const llKm = (a, b) => kmLL(a[1], a[0], b[1], b[0]);
  function clearPiste() { st.piste = null; if (map && map.getSource("pist_hi")) map.getSource("pist_hi").setData({ type: "FeatureCollection", features: [] }); }
  function openPiste(f, at) {
    // the full line from the loaded tiles (rendered geometry is cut at tile edges): same name + difficulty, nearest
    const lines = (g) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []);
    let best = null, bd = 1e9;
    for (const x of st.pistes.feats) {
      if (x.properties.kind === "lift" || x.properties.name !== f.properties.name || x.properties.difficulty !== f.properties.difficulty) continue;
      for (const ln of lines(x.geometry)) for (const c of ln) { const d = llKm(c, [at.lng, at.lat]); if (d < bd) { bd = d; best = ln; } }
    }
    const coords = best && bd < 0.3 ? best : lines(f.geometry)[0];
    if (!coords || coords.length < 2) return;
    st.point = null; st.slug = null; showMeasuredLink(null, null);
    if (map.getSource("pt")) map.getSource("pt").setData({ type: "FeatureCollection", features: [] });
    st.piste = { name: f.properties.name || "", diff: f.properties.difficulty || "", coords, id: Date.now() };
    if (!map.getSource("pist_hi")) {
      map.addSource("pist_hi", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "pist_hi_case", type: "line", source: "pist_hi", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.95 } });
      map.addLayer({ id: "pist_hi", type: "line", source: "pist_hi", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": 5 } });
    }
    map.getSource("pist_hi").setData({ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: { c: PCOL[st.piste.diff] || "#7A8590" } });
    if (innerWidth <= 760) setSheet("half");
    $("pbody").scrollTop = 0;
    renderPanel();
  }
  // Transect v2 (owner 2026-11-03): the API profile (depth corrected for the local height gradient, lo-hi band, per-point
  // flags, worst 200 m, lapse). Band = lo..hi, line coloured by segment (thin < 15 cm, ok < 40 cm, good >= 40 cm), labels top /
  // bottom / least, a marker on the worst 200 m, the local gradient in small print. false -> caller samples the pictures.
  async function pisteProfileV2(P, id) {
    if (!SS.S.api) return false;
    let c = P.coords;
    if (c.length > 300) { const k = Math.ceil(c.length / 299); c = c.filter((_, i) => i % k === 0 || i === c.length - 1); }
    let J;
    try { J = await SS.api("/v1/pistes/profile?coords=" + c.map((q) => q[0].toFixed(5) + "," + q[1].toFixed(5)).join(";") + "&day=" + st.day, { auth: false, timeout: 15000 }); }
    catch { return false; }
    if (!st.piste || st.piste.id !== id) return true;
    const pts = (J && J.points || []).filter((x) => x && x.d_m != null), sm = (J && J.summary) || {};
    if (pts.length < 2) return false;
    const len = sm.length_m || pts[pts.length - 1].d_m, top = sm.top_m, bot = sm.bottom_m;
    $("psMeta").textContent = [len >= 1000 ? U.dist(len / 1000) : U.us() ? U.num(Math.round(len * 3.28084)) + " ft" : Math.round(len) + " m", top != null && bot != null ? U.ev(top) + " → " + U.elev(bot) : ""].filter(Boolean).join(" · ");
    const W = 360, H = 200, L0 = 30, T = 16, B = 26, R0 = 8;
    const X = (d) => L0 + (d / Math.max(1, len)) * (W - L0 - R0);
    const vmax = Math.max(20, ...pts.map((x) => x.hi != null ? x.hi : x.depth_cm || 0)) * 1.12;
    const Y = (v) => H - B - (Math.max(0, v || 0) / vmax) * (H - B - T);
    const zs = pts.map((x) => x.z_m).filter((z) => z != null), zt = zs.length ? Math.max(...zs) : null, zb = zs.length ? Math.min(...zs) : null;
    const eY = (z) => (zt == null || zt === zb ? H - B : H - B - ((z - zb) / (zt - zb)) * (H - B - T) * 0.9);
    const band = pts.filter((x) => x.lo != null && x.hi != null);
    const bandP = band.length > 1 ? "M" + band.map((x) => X(x.d_m).toFixed(1) + "," + Y(x.hi).toFixed(1)).join("L") + "L" + band.slice().reverse().map((x) => X(x.d_m).toFixed(1) + "," + Y(x.lo).toFixed(1)).join("L") + "Z" : "";
    const elevA = zs.length ? "M" + X(0) + "," + (H - B) + pts.filter((x) => x.z_m != null).map((x) => "L" + X(x.d_m).toFixed(1) + "," + eY(x.z_m).toFixed(1)).join("") + "L" + X(len) + "," + (H - B) + "Z" : "";
    const cls = (v) => (v == null ? "na" : v < 15 ? "thin" : v < 40 ? "ok" : "good");
    const COL = { thin: "#E5484D", ok: "#F5A524", good: "#1463F3", na: "var(--ink4)" };
    let segs = "";
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], k = cls(((a.depth_cm || 0) + (b.depth_cm || 0)) / 2);
      segs += '<line x1="' + X(a.d_m).toFixed(1) + '" y1="' + Y(a.depth_cm).toFixed(1) + '" x2="' + X(b.d_m).toFixed(1) + '" y2="' + Y(b.depth_cm).toFixed(1) + '" stroke="' + COL[k] + '" stroke-width="3" stroke-linecap="round"/>';
    }
    const least = pts.reduce((m, x) => (x.depth_cm != null && (m == null || x.depth_cm < m.depth_cm) ? x : m), null);
    const w2 = sm.worst_200m, lbl = (x, y, t, a) => '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + (a || "middle") + '" class="pl">' + esc(t) + "</text>";
    const first = pts[0], last = pts[pts.length - 1];
    $("psChart").innerHTML = '<svg class="chart prof" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(I18N.t("Snow depth along the run, from the top")) + '">' +
      (elevA ? '<path d="' + elevA + '" fill="var(--ink3)" opacity=".10"/>' : "") +
      (w2 && w2.to_m > w2.from_m ? '<rect x="' + X(w2.from_m).toFixed(1) + '" y="' + T + '" width="' + Math.max(3, X(w2.to_m) - X(w2.from_m)).toFixed(1) + '" height="' + (H - B - T) + '" fill="#E5484D" opacity=".10"/>' +
        lbl((X(w2.from_m) + X(w2.to_m)) / 2, T - 4, I18N.t("worst 200 m")) : "") +
      (bandP ? '<path d="' + bandP + '" fill="var(--accent)" opacity=".16"/>' : "") + segs +
      '<line x1="' + L0 + '" x2="' + (W - R0) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="var(--hair)"/>' +
      '<text x="' + (L0 - 4) + '" y="' + (T + 4) + '" text-anchor="end">' + U.dep(vmax / 1.12) + '</text><text x="' + (L0 - 4) + '" y="' + (H - B) + '" text-anchor="end">0</text>' +
      (first.depth_cm != null ? lbl(X(first.d_m) + 2, Y(first.depth_cm) - 6, U.depth(first.depth_cm), "start") : "") +
      (last.depth_cm != null ? lbl(X(last.d_m) - 2, Y(last.depth_cm) - 6, U.depth(last.depth_cm), "end") : "") +
      (least && least !== first && least !== last && X(least.d_m) > L0 + 40 && X(least.d_m) < W - R0 - 40 ? '<circle cx="' + X(least.d_m).toFixed(1) + '" cy="' + Y(least.depth_cm).toFixed(1) + '" r="3.5" fill="var(--surface)" stroke="#E5484D" stroke-width="2"/>' + lbl(X(least.d_m), Math.min(H - B - 6, Y(least.depth_cm) + 14), I18N.t("least") + " " + U.depth(least.depth_cm)) : "") +
      '<text x="' + L0 + '" y="' + (H - 8) + '">' + esc(I18N.t("Top")) + (top != null ? " " + U.elev(top) : "") + '</text><text x="' + (W - R0) + '" y="' + (H - 8) + '" text-anchor="end">' + esc(I18N.t("Bottom")) + (bot != null ? " " + U.elev(bot) : "") + "</text></svg>" +
      '<div class="keyrow"><span><i style="background:#1463F3"></i>' + esc(I18N.t("good")) + '</span><span><i style="background:#F5A524"></i>' + esc(I18N.t("ok")) + '</span><span><i style="background:#E5484D"></i>' + esc(I18N.t("thin")) +
      '</span><span><i style="background:var(--accent);opacity:.3"></i>' + esc(I18N.t("likely range")) + "</span></div>" +
      (J.lapse && J.lapse.b_cm_per_100m != null ? '<p class="note proflapse">' + esc(I18N.tu("Locally {a} per 100 m of height", (J.lapse.b_cm_per_100m >= 0 ? "+" : "") + U.depth(Math.round(J.lapse.b_cm_per_100m)))) + (J.lapse.snowline_m ? " · " + esc(I18N.tu("snow line {a}", U.elev(J.lapse.snowline_m))) : "") + "</p>" : "");
    const V = { well_covered: "Well covered from top to bottom.", no_snow: "Little or no snow on this run.", thin_patches: "Thin patches along the run." };
    $("psVerdict").textContent = sm.verdict_code === "thin_lower" && sm.thin_below_m ? I18N.tu("Thin lower part below {a} m.", U.ev(sm.thin_below_m)) : V[sm.verdict_code] ? I18N.t(V[sm.verdict_code]) : "";
    const row = (k, v) => "<tr><td>" + esc(I18N.t(k)) + "</td><td>" + v + "</td></tr>";
    $("psKv").innerHTML = row("Length", $("psMeta").textContent.split(" · ")[0]) + (top != null ? row("Top", U.elev(top)) + row("Bottom", U.elev(bot)) : "") +
      (sm.min != null ? row("Least snow on the run", U.depth(sm.min)) + row("Average snow on the run", U.depth(sm.mean)) : "") +
      (sm.new24_max >= 1 ? row("New snow in 24 h", "+" + U.depth(sm.new24_max)) : "");
    return true;
  }
  async function pisteView(P) {
    const box = $("pbody"), id = P.id;
    const name = P.name || I18N.t("Unnamed run"), col = PCOL[P.diff] || "#7A8590";
    box.innerHTML = '<div class="phead"><button class="back" data-back><span class="ms">arrow_back</span>Back</button><div class="over"><i class="pdot" style="background:' + col + '"></i>' +
      esc(I18N.t(PNAME[P.diff] || "Piste")) + '</div><h1>' + esc(name) + '</h1><p class="lede" id="psMeta"><span class="skel" style="display:inline-block;height:14px;width:60%"></span></p></div>' +
      '<div class="card"><div class="over">Snow depth along the run</div><small class="none">' + esc(st.day === DATA.today ? I18N.t("Today") : longDay(st.day)) + '</small><div id="psChart"><div class="skel" style="height:180px;margin-top:8px"></div></div><p class="verdict" id="psVerdict"></p></div>' +
      stayModule(P.coords[0][1], P.coords[0][0], name, "piste") + '<table class="kv" id="psKv"></table>' + footer();
    box.querySelector("[data-back]").onclick = () => { clearPiste(); renderPanel(); };
    afterRender();
    if (await pisteProfileV2(P, id)) return;      // /v1/pistes/profile (height-corrected); the client sampling below is the fallback
    // resample the line every ~50 m (max 160 points), top first
    const pts = [[...P.coords[0], 0]];
    for (let i = 1; i < P.coords.length; i++) {
      const a = P.coords[i - 1], b = P.coords[i], d = llKm(a, b) * 1000, n = Math.max(1, Math.ceil(d / 50));
      for (let k = 1; k <= n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, pts[pts.length - 1][2] + d / n]);
    }
    const step = Math.max(1, Math.ceil(pts.length / 160)), S = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const r = regionAt({ lat: S[0][1], lng: S[0][0] });
    const els = await Promise.all(S.map((q) => elevAt(q[1], q[0], 13).catch(() => null)));
    const deps = r ? await Promise.all(S.map(async (q) => { const c = await codeAt(r, "d", { lat: q[1], lng: q[0] }, st.day, true); return c == null || c === 255 ? null : decDepth(c); })) : S.map(() => null);
    if (!st.piste || st.piste.id !== id) return;
    let rows = S.map((q, i) => ({ d: q[2], e: els[i], v: deps[i] }));
    if (rows[0].e != null && rows[rows.length - 1].e != null && rows[0].e < rows[rows.length - 1].e) { const L = rows[rows.length - 1].d; rows = rows.reverse().map((x) => ({ ...x, d: L - x.d })); }
    const len = rows[rows.length - 1].d, ev = rows.map((x) => x.e).filter((x) => x != null), dv = rows.map((x) => x.v).filter((x) => x != null);
    const top = ev.length ? Math.max(...ev) : null, bot = ev.length ? Math.min(...ev) : null;
    const mn = dv.length ? Math.min(...dv) : null, mean = dv.length ? dv.reduce((a, b) => a + b, 0) / dv.length : null;
    $("psMeta").textContent = [len >= 1000 ? U.dist(len / 1000) : U.us() ? U.num(Math.round(len * 3.28084)) + "\u00a0ft" : Math.round(len) + " m", top != null ? U.ev(top) + " → " + U.elev(bot) : ""].filter(Boolean).join(" · ");
    // chart: depth (bars-like area, ink) over the run, elevation profile as a faint area behind (own scale)
    const W = 360, H = 180, L0 = 30, T = 12, B = 24, R0 = 6;
    const X = (d) => L0 + (d / Math.max(1, len)) * (W - L0 - R0), dmax = Math.max(20, ...dv) * 1.15;
    const Y = (v) => H - B - (v / dmax) * (H - B - T);
    const eY = (e) => (top == null || top === bot ? H - B : H - B - ((e - bot) / (top - bot)) * (H - B - T) * 0.9);
    const elevA = ev.length ? "M" + X(0) + "," + (H - B) + rows.filter((x) => x.e != null).map((x) => "L" + X(x.d).toFixed(1) + "," + eY(x.e).toFixed(1)).join("") + "L" + X(len) + "," + (H - B) + "Z" : "";
    const depA = dv.length ? "M" + X(0) + "," + (H - B) + rows.map((x) => "L" + X(x.d).toFixed(1) + "," + Y(x.v || 0).toFixed(1)).join("") + "L" + X(len) + "," + (H - B) + "Z" : "";
    const depL = rows.map((x, i) => (i ? "L" : "M") + X(x.d).toFixed(1) + "," + Y(x.v || 0).toFixed(1)).join("");
    $("psChart").innerHTML = dv.length ? '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Snow depth along the run, from the top">' +
      (elevA ? '<path d="' + elevA + '" fill="var(--ink3)" opacity=".12"/>' : "") +
      '<path d="' + depA + '" fill="var(--accent)" opacity=".28"/><path d="' + depL + '" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<line x1="' + L0 + '" x2="' + (W - R0) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="var(--hair)"/>' +
      '<text x="' + (L0 - 4) + '" y="' + (T + 4) + '" text-anchor="end">' + U.dep(dmax / 1.15) + '</text><text x="' + (L0 - 4) + '" y="' + (H - B) + '" text-anchor="end">0</text>' +
      '<text x="' + L0 + '" y="' + (H - 6) + '">' + esc(I18N.t("Top")) + (top != null ? " " + U.elev(top) : "") + '</text><text x="' + (W - R0) + '" y="' + (H - 6) + '" text-anchor="end">' + (bot != null ? U.elev(bot) : "") + "</text></svg>" +
      '<div class="keyrow"><span><i style="background:var(--accent)"></i>' + esc(I18N.t("snow depth")) + " (" + U.du() + ')</span><span><i style="background:var(--ink3);opacity:.35"></i>' + esc(I18N.t("height")) + "</span></div>"
      : '<p class="none">No snow data along this run.</p>';
    // verdict: well covered / thin lower part below X / little snow
    let verdict = "";
    if (dv.length) {
      const thin = rows.filter((x) => x.v != null && x.v < 15 && x.e != null);
      if (mean < 5) verdict = I18N.t("Little or no snow on this run.");
      else if (!thin.length) verdict = I18N.t("Well covered from top to bottom.");
      else verdict = I18N.tu("Thin lower part below {a} m.", U.ev(Math.max(...thin.map((x) => x.e))));
    }
    $("psVerdict").textContent = verdict;
    const row = (k, v) => "<tr><td>" + esc(I18N.t(k)) + "</td><td>" + v + "</td></tr>";
    $("psKv").innerHTML = row("Length", $("psMeta").textContent.split(" · ")[0]) + (top != null ? row("Top", U.elev(top)) + row("Bottom", U.elev(bot)) : "") +
      (mn != null ? row("Least snow on the run", U.depth(mn)) + row("Average snow on the run", U.depth(mean)) : "");
  }
  function closePoint() {
    st.point = null;
    showMeasuredLink(null, null);
    if (map && map.getSource("pt")) map.getSource("pt").setData({ type: "FeatureCollection", features: [] });
    history.replaceState(null, "", BASE + "#" + slugOf(st.region));
    renderPanel();
  }
  const PTDAYS = new WeakMap(), PTCTX = new WeakMap();
  // sticky mini-header (point / resort / piste panels): shown once the page head has scrolled out of the panel
  function miniHead(box, id) {
    const mh = $(id), hd = box.querySelector(".phead, h1");
    if (!mh || !hd || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => { const e = es[es.length - 1]; if (!document.body.contains(mh)) { io.disconnect(); return; } mh.classList.toggle("on", !e.isIntersecting); }, { root: box, threshold: 0 });
    io.observe(hd);
  }
  async function pointView(pt) {
    const box = $("pbody"), ll = { lat: pt.lat, lng: pt.lon }, r = regionAt(ll);
    const days = r ? await Promise.all(DATA.dates.map(async (d) => {
      const [cd, cn] = await Promise.all([codeAt(r, "d", ll, d, true), codeAt(r, "n", ll, d, true)]);
      return { date: d, dep: cd == null || cd === 255 ? null : decDepth(cd), nw: cn == null || cn === 255 ? 0 : cn };
    })) : [];
    if (st.point !== pt) return;
    const today = days.find((d) => d.date === DATA.today) || {};
    const n = await nearest(ll);
    await loadStations();
    const [elev, s30] = await Promise.all([elevAt(pt.lat, pt.lon).catch(() => null), s30Point(pt.lat, pt.lon)]);
    if (st.point !== pt) return;
    const ns = nearestStation(pt.lat, pt.lon, elev);
    showMeasuredLink(pt, ns);
    const head = '<div class="phead"><button class="back" data-back><span class="ms">arrow_back</span>' + esc(r ? r.name : "Back") + "</button>" +
      '<div class="over">Snow here</div><h1>' + (pt.name ? esc(pt.name) : n ? "Near " + esc(n[0].short) : esc(r ? r.name : "This spot")) + '</h1><p class="lede" id="ptMeta">' +
      (elev != null ? '<span class="ms">landscape</span>' + U.elev(elev) + " · " : "") + pt.lat.toFixed(3) + ", " + pt.lon.toFixed(3) + "</p></div>";
    // v3 (UX audit P0): one headline card (today's depth, the verdict vs past winters, new snow and the next snow as
    // one line each), the key actions right under it, then collapsible sections; a sticky mini-header keeps the place
    // in view while scrolling
    const place = pt.name ? esc(pt.name) : n ? "Near " + esc(n[0].short) : esc(r ? r.name : "This spot");
    box.innerHTML = '<div class="minihead" id="ptMini" aria-hidden="true"><b>' + place + "</b><span>" + (elev != null ? U.elev(elev) + " · " : "") +
      (today.dep == null ? "–" : U.depth(today.dep >= 1 ? today.dep : 0)) + "</span></div>" + head +
      '<div class="card pthero"><div class="over">' + esc(I18N.t("Snow today")) + '</div><div class="pthn"><b class="n">' + (today.dep == null ? "–" : today.dep >= 1 ? cmS(today.dep) : cmS(0)) + "</b>" +
      '<span class="ptside">' + (today.nw >= 1 ? '<span class="ptnew">+' + cmS(today.nw) + " <small>" + esc(I18N.t("in 24 hours")) + "</small></span>" : '<span class="ptnew none">' + esc(I18N.t("No new snow in 24 h")) + "</span>") + "</span></div>" +
      '<p class="ptverd" id="ptRank"><span class="skel" style="display:block;height:16px;width:80%"></span></p><p class="ptnext" id="ptNext"></p><div id="ptRange"></div><div id="ptMtn"></div></div>' +
      '<div class="acts3 ptacts"><a class="btn tonal" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + pt.lat + "," + pt.lon + '"><span class="ms">directions_car</span>Directions</a>' +
      '<button class="btn tonal" data-sharept><span class="ms">share</span>Share</button>' +
      (n && staysOn() ? '<button class="btn tonal" data-openstays="' + esc(n[0].slug) + '" data-via="point" title="Places to stay (partner)"><span class="ms">hotel</span>Stay</button>' : "") + "</div>" +
      (await pointStay(pt)) +
      (s30 ? '<p class="measured s30"><span class="k">' + esc(I18N.t("Sharper view")) + '</span> <b>' + U.depth(Math.round(s30.depth_cm)) + "</b>" + (s30.elevation_m ? " · " + U.elev(s30.elevation_m) : "") + "</p>" : "") +
      fold("past", "Compared with past winters", '<div id="ptPast"><div class="skel" style="height:118px"></div></div><div id="ptChart"><div class="skel" style="height:190px;margin-top:10px"></div></div><div id="ptMore"></div>') +
      fold("stn", "Closest measured station", '<div id="ptStn"><div class="skel" style="height:120px"></div></div>') +
      (window.SSX ? fold("hours", "Hour by hour", '<div id="ptMeteo"><div class="skel" style="height:230px"></div></div>') : "") +
      (n ? '<button class="rrow" style="width:100%;border:0;background:none;text-align:start;margin-top:8px" data-open="' + esc(n[0].slug) + '"><span class="nm"><b>' + esc(n[0].short) + "</b><small>" + U.dist(Math.round(n[1])) + '</small></span><span class="ms">chevron_right</span></button>' : "") + footer();
    miniHead(box, "ptMini");
    box.querySelector("[data-back]").onclick = closePoint;
    box.querySelector("[data-sharept]").onclick = () => sharePoint(pt, n, today);
    afterRender();
    if (window.SSX) SSX.meteogram(pt, days, r);
    PTDAYS.set(pt, days); PTCTX.set(pt, { elev, ns });
    pointChart(pt, days, { elev, ns });
    ptMountain(pt);
  }
  // past winters for a spot (/v1/history/point, precomputed, answers in < 1 s): 15 s per try, one retry (the tunnel or
  // an expired sign-in token can fail once), answers kept for the visit (failures are never cached)
  const HIST = new Map();
  async function histPoint(lat, lon, auth, elev) {
    const k = (+lat).toFixed(4) + "," + (+lon).toFixed(4) + (elev != null ? "@" + Math.round(elev) : "");
    if (HIST.has(k)) return HIST.get(k);
    const q = "/v1/history/point?lat=" + lat + "&lon=" + lon + (elev != null ? "&elev=" + Math.round(elev) : "");
    let h;
    try { h = await SS.api(q, { auth, timeout: 15000 }); }
    catch (e) { await new Promise((ok) => setTimeout(ok, 1200)); h = await SS.api(q, { auth: false, timeout: 15000 }); }
    if (h) HIST.set(k, h);
    return h;
  }
  // BLEND contract (progress/data_requests.md "CONTRACT point blend + pixel range", Pro /v1/g500/point): the point's
  // recommended value as the headline ("A light dusting" for a 1 cm blend), a compact low-middle-high bar for the
  // ~500 m area with one plain sentence, and a hint when the forecasts disagree. Absent fields -> nothing changes.
  function pointBlend(p) {
    const today = !p.extras_day || p.extras_day === DATA.today;
    if (!today || st.day !== DATA.today) return;
    const b = p.blend, R = p.pixel_range, hb = document.querySelector(".pthero b.n"), out = $("ptRange");
    st.blendV = b && b.value != null ? { pt: st.point, v: b.value } : null;
    if (b && b.value != null && hb) {
      if (b.value >= 1 && b.value < 1.5 && b.method === "blend") hb.innerHTML = '<span class="dust">' + esc(I18N.t("A light dusting")) + "</span>";
      else hb.innerHTML = cmS(b.value >= 1 ? Math.round(b.value) : 0);
      // the sticky mini-header said the map pixel's depth (12 cm) under a headline of 5 cm: same number in both
      const mini = $("ptMini") && $("ptMini").querySelector("span");
      if (mini) mini.textContent = mini.textContent.replace(/[^·]*$/, " " + U.depth(b.value >= 1 ? Math.round(b.value) : 0));
    }
    if (!out) return;
    let h = "";
    const mtn = st.mtn === st.point;      // the real-mountain profile answered: no second depth-by-height chart
    const ns = !mtn && window.SSC && R && R.low && R.high ? SSC.elev({ box: out, fit: R.fit && R.fit.b_cm_per_100m != null ? { b: R.fit.b_cm_per_100m, snowline: R.fit.snowline_m } : null,
      pts: ["low", "median", "high"].filter((k) => R[k]).map((k) => ({ elev: R[k].elev_m, cm: R[k].depth_cm, kind: k })), here: R.point ? { elev: R.point.elev_m, cm: R.point.depth_cm } : null,
      stations: nearStations(st.point.lat, st.point.lon, 15) }) : null;
    if (ns) h += ns.html;
    else if (!mtn && R && R.low && R.high && R.low.depth_cm != null && R.high.depth_cm != null && R.high.depth_cm - R.low.depth_cm >= 2) {
      const mx = Math.max(1, R.high.depth_cm, (R.point && R.point.depth_cm) || 0), X = (v) => Math.max(0, Math.min(100, (v / mx) * 100)).toFixed(1) + "%";
      const dot = (q, cls) => (q && q.depth_cm != null ? '<i class="' + cls + '" style="left:' + X(q.depth_cm) + '"></i>' : "");
      h += '<div class="prng" role="img" aria-hidden="true"><span class="tr"></span><span class="rg" style="left:' + X(R.low.depth_cm) + ";width:calc(" + X(R.high.depth_cm) + " - " + X(R.low.depth_cm) + ')"></span>' +
        dot(R.median, "md") + dot(R.point, "me") + '</div><div class="prng-l"><span dir="ltr">' + esc(U.depth(Math.round(R.low.depth_cm))) + " · " + esc(U.elev(R.low.elev_m)) + '</span><span dir="ltr">' +
        esc(U.depth(Math.round(R.high.depth_cm))) + " · " + esc(U.elev(R.high.elev_m)) + "</span></div>" +
        '<p class="note">' + esc(I18N.tu("Snow changes a lot with height: in this ~500 m area it ranges from {a} on the lowest ground to {b} on the highest.", U.depth(Math.round(R.low.depth_cm)) + " (" + U.elev(R.low.elev_m) + ")", U.depth(Math.round(R.high.depth_cm)) + " (" + U.elev(R.high.elev_m) + ")")) + "</p>";
    }
    if (b && b.agreement === "differ") h += '<p class="note">' + esc(I18N.t("Forecasts disagree a little here; treat this as a rough guide.")) + "</p>";
    out.innerHTML = h;
    if (window.SSC) SSC.bind(out);
  }
  // the real mountain (owner 2026-11-06): terrain cross-section through the spot with the snow drawn on it and the
  // physical depth-by-height curve (/v1/point/height_profile, docs/HEIGHT_PROFILE.md). It replaces the straight-line
  // "depth by height" chart of the pixel range; when it is not there (outside the 500 m map, API down) the old chart
  // stays as the fallback.
  async function ptMountain(pt) {
    const box = $("ptMtn"); if (!box || !window.SSC || !SSC.mountain) return;
    let p = null;
    try { p = await SS.api("/v1/point/height_profile?lat=" + pt.lat + "&lon=" + pt.lon + (st.day && st.day !== DATA.today ? "&day=" + st.day : "") + "&lang=" + encodeURIComponent(I18N.lang || "en"), { auth: false, timeout: 15000 }); }
    catch { p = null; }
    if (st.point !== pt || !$("ptMtn")) return;
    const M = p ? SSC.mountain({ box, p }) : null;
    if (!M) return;
    st.mtn = pt;
    box.innerHTML = M.html;
    const old = $("ptRange"); if (old) old.querySelectorAll(".c-elev, .prng, .prng-l + .note, .prng-l").forEach((n) => n.remove());
    SSC.bind(box);
  }
  function ptElev(pt, e) {
    if (e == null || st.point !== pt) return;
    const m = $("ptMeta"), mini = $("ptMini") && $("ptMini").querySelector("span");
    if (m) m.innerHTML = '<span class="ms">landscape</span>' + U.elev(Math.round(e)) + " · " + pt.lat.toFixed(3) + ", " + pt.lon.toFixed(3);
    if (mini) mini.textContent = U.elev(Math.round(e)) + " · " + mini.textContent.replace(/^[^·]*·\s*/, "");
  }
  async function pointChart(pt, days, ctx = {}) {
    const box = $("ptChart");
    let h = null, live = null;
    let herr = null;
    const fl = lockedFc(), hl = lockedHist();
    if (fl) days = days.filter((d) => !lockedDay(d.date));     // Pro split: today -2 .. +2
    if (!hl) { try { h = await histPoint(pt.lat, pt.lon, true); } catch (e) { h = null; herr = e; } }
    // the heading shows the height the numbers are for: the model cell (500 m pixel) of today's depth and of the
    // past-winters comparison, else the ground height under the tap (polish 0.9.34: one height per card)
    const m5 = h && h.compare && h.compare.model_14d && h.compare.model_14d.point_500m;
    let cellE = m5 && m5.elev_m != null ? m5.elev_m : null;
    if (st.pro && proLive()) {
      try {
        const fine = DATA.regions.some((r) => r.fine && regionAt({ lat: pt.lat, lng: pt.lon }) === r);
        const p = await SS.api((fine ? "/v1/g500/point" : "/v1/grid/point") + "?lat=" + pt.lat + "&lon=" + pt.lon);
        live = (p.days || []).map((d) => ({ date: d.date, dep: d.depth_cm == null ? null : Math.round(d.depth_cm), nw: Math.round(d.new_cm || 0) }));
        if (st.point === pt) pointBlend(p);
        if (p.elev_m) cellE = p.elev_m;
      } catch { live = null; }
    }
    if (!box || st.point !== pt) return;
    ptElev(pt, cellE);
    // series: past from the history "current", then the free days, then (Pro) the live days up to +7
    const byDate = {};
    if (h) for (const q of h.current || []) if (q.depth_cm != null) byDate[q.date] = { dep: q.depth_cm, past: true };
    for (const d of days) if (d.dep != null) byDate[d.date] = { dep: d.dep, nw: d.nw };
    for (const d of live || []) if (d.dep != null && !(fl && lockedDay(d.date)) && (d.date > DATA.today || !byDate[d.date])) byDate[d.date] = { dep: d.dep, nw: d.nw };
    const freeEnd = addDays(DATA.today, fl ? 2 : 3), end = addDays(DATA.today, 15), pPro = st.pro && !fl;
    const year = +DATA.today.slice(0, 4), m = +DATA.today.slice(5, 7);
    // southern hemisphere (Andes, 2026-11-27): no Oct-May season there; the chart starts a week before the first day shown
    const first = Object.keys(byDate).sort()[0];
    const start = pt.lat < 0 ? addDays(first || DATA.today, -7) : (m >= 8 ? year : year - 1) + "-10-01";
    const nDays = Math.round((D(end) - D(start)) / 864e5);
    const X = (d) => Math.round((D(d) - D(start)) / 864e5);
    const clim = h && h.climatology, idx = clim ? Object.fromEntries(clim.mmdd.map((k, i) => [k, i])) : {};
    const at = (key, d) => (clim && clim[key] ? clim[key][idx[d.slice(5)]] : null);
    const W = 360, H = 190, top = 14, bot = 24;
    const all = Object.values(byDate).map((v) => v.dep);
    let max = Math.max(20, ...all);
    for (let k = 0; k <= nDays; k += 3) { const v = at("max", addDays(start, k)) ?? at("p90", addDays(start, k)); if (v != null) max = Math.max(max, Math.min(v, Math.max(...all, 20) * 3)); }
    max *= 1.08;
    const px = (k) => (k / nDays) * W, py = (v) => H - bot - (Math.min(v, max) / max) * (H - bot - top);
    const band = (lo, hi) => {
      let a = "", b = "";
      for (let k = 0; k <= nDays; k++) { const d = addDays(start, k), l = at(lo, d), u = at(hi, d); if (l == null || u == null) continue; a += (a ? "L" : "M") + px(k).toFixed(1) + "," + py(u).toFixed(1); b = "L" + px(k).toFixed(1) + "," + py(l).toFixed(1) + b; }
      return a ? a + b + "Z" : "";
    };
    const line = (key) => { let a = ""; for (let k = 0; k <= nDays; k++) { const v = at(key, addDays(start, k)); if (v != null) a += (a ? "L" : "M") + px(k).toFixed(1) + "," + py(v).toFixed(1); } return a; };
    const pts = Object.keys(byDate).filter((d) => d >= start && d <= end).sort();
    const path = (from, to) => pts.filter((d) => d >= from && d <= to).map((d, i) => (i ? "L" : "M") + px(X(d)).toFixed(1) + "," + py(byDate[d].dep).toFixed(1)).join("");
    const lockX = px(X(freeEnd));
    // DATAVIZ 2026-11-03: the season curve is drawn by charts.js (takeaway title, fan, today + storms labelled)
    const series = pts.filter((d) => d <= (pPro ? end : freeEnd)).map((d) => ({ d, v: byDate[d].dep, nw: byDate[d].nw, fc: d > DATA.today }));
    // HISTORY VIZ 2026-11-06: percentile bands of past winters (10-90, 25-75, usual) around today, this winter + forecast
    const SC = window.SSC ? SSC.bands({ box, today: DATA.today, series, clim: clim ? at : null, lockFrom: pPro ? null : freeEnd }) : null;
    const next = Object.keys(byDate).sort().find((d) => d > DATA.today && d <= (pPro ? end : freeEnd) && (byDate[d].nw || 0) >= 5);
    if ($("ptNext")) $("ptNext").textContent = next ? I18N.tu("Snow expected {a}: +{b} cm", D(next).toLocaleDateString(LOC, { weekday: "long", timeZone: "UTC" }), U.dep(byDate[next].nw)) : "";
    if (hl) {                          // apps (Pro split): past winters are Pro
      if ($("ptPast")) $("ptPast").innerHTML = proCard("history", "hist_point", "Is this a good winter?", "This season against past winters, and the best weeks to go.", "See past winters");
      if ($("ptRank")) $("ptRank").textContent = "";
    } else pastBlock(h, byDate, at, herr);
    stationBlock(pt, ctx, byDate);
    box.innerHTML = (SC ? SC.html : "") +
      (fl ? '<div class="prolock" style="margin-top:10px" data-pro-lock="forecast_plus" data-src="point_week"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>' + esc(I18N.t("Today and the next 2 days are free.")) + "</b><br>" + esc(I18N.t("Pro adds the whole week ahead and the outlook.")) + '</p><button class="btn ink" type="button">' + esc(I18N.t("See the 7-day forecast with Pro")) + "</button></div>"
        : !st.pro ? '<div class="prolock" style="margin-top:10px"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>The next 3 days are free.</b><br>Pro adds the whole week ahead and the outlook.</p><button class="btn ink" data-up>Unlock the week</button></div>' : "");
    const up = box.querySelector("[data-up]"); if (up) up.onclick = () => SS.upsell("The week ahead is in Pro");
    if (window.SSC) SSC.bind(box);
  }
  // collapsible sections (point / resort panels): <details> with the open state remembered per section
  const fold = (key, title, body, open) => {
    const o = get("ss_fold_" + key, open === false ? 0 : 1);
    return '<details class="fold" data-fold="' + key + '"' + (o ? " open" : "") + '><summary>' + title + "</summary>" + body + "</details>";
  };
  function bindFolds(box) {
    box.querySelectorAll("details[data-fold]").forEach((d) => d.addEventListener("toggle", () => store.set("ss_fold_" + d.dataset.fold, d.open ? 1 : 0)));
  }
  // ---- winter strip (owner 2026-11-03): today's depth among every past winter on this date. SIMPLE: one dot per past
  // winter (x = depth on this date, colour from the snow ramp), the normal range (25-75 %) shaded, the median tick, today
  // as a big marker with its value, the rank line; tap / Enter on a dot -> "2017–18: 142 cm". ADVANCED ("More"): the
  // season fan (min-max, 10-90, 25-75, median, this season, today), the 5 deepest / 5 thinnest winters on this date and
  // the pixel band (low / median / high) when the history answer has it. Data: /v1/history/point compare (v2).
  // episodic snow (HISTORY 2026-11-03, owner: Oukaimeden "envelope up to 40 cm but normal 0"): where fewer than half
  // of the past winters have snow on a date, the median of all winters is ~0 although snowy winters hold tens of cm.
  // There the charts show the "when snowy" band (wet_p25..wet_p75 of the winters with snow) instead of the 25-75 %
  // band and the median line, plus a thin line = share of winters with snow (0-100 % of the plot height).
  const EPI = 50;
  function epiLayers(get, n, X, Y, y0, y1) {
    const epi = (k) => { const f = get("snow_days_pct", k); return f != null && f < EPI && get("wet_p25", k) != null; };
    const seg = (lo, hi, want) => {
      let out = "", a = "", b = "";
      const flush = () => { if (a) out += a + b + "Z"; a = ""; b = ""; };
      for (let k = 0; k < n; k++) {
        const l = get(lo, k), u = get(hi, k);
        if (l == null || u == null || epi(k) !== want) { flush(); continue; }
        a += (a ? "L" : "M") + X(k).toFixed(1) + "," + Y(u).toFixed(1); b = "L" + X(k).toFixed(1) + "," + Y(l).toFixed(1) + b;
      }
      flush(); return out;
    };
    const ln = (key, want) => { let o = "", on = false; for (let k = 0; k < n; k++) { const v = get(key, k); if (v == null || epi(k) !== want) { on = false; continue; } o += (on ? "L" : "M") + X(k).toFixed(1) + "," + Y(v).toFixed(1); on = true; } return o; };
    let fq = "", any = false, on = false;
    for (let k = 0; k < n; k++) { const f = get("snow_days_pct", k); if (f == null) { on = false; continue; } if (f < EPI) any = true; fq += (on ? "L" : "M") + X(k).toFixed(1) + "," + (y1 - (f / 100) * (y1 - y0)).toFixed(1); on = true; }
    return { any, norm: seg("p25", "p75", false), wet: seg("wet_p25", "wet_p75", true), med: ln("p50", false), freq: any ? fq : "" };
  }
  const epiKey = () => '<span><i style="background:var(--accent);opacity:.35"></i>' + esc(I18N.t("when snowy")) + '</span><span><i style="background:var(--ink3);height:1px"></i>' + esc(I18N.t("% of winters with snow")) + "</span>";
  function rampCol(cm) {
    const R = DEPTH;
    if (cm == null || cm < 1) return "var(--surface3)";
    let c = R[R.length - 1][1];
    for (let i = 0; i < R.length; i++) { if (cm <= R[i][0]) { const a = R[Math.max(0, i - 1)], b = R[i], t = i ? (cm - a[0]) / Math.max(1, b[0] - a[0]) : 1; c = a[1].map((q, k) => Math.round(q + (b[1][k] - q) * t)); break; } }
    return "rgb(" + c.join(",") + ")";
  }
  // the episodic headline: "Snow on this date in 14 of 46 past winters. When there is snow, usually about 25 cm (up to 89 cm)."
  function epiHead(t, v) {
    if (!t || !t.episodic || t.typical_when_snowy_cm == null || t.snowy_winters == null || !t.n_winters) return "";
    const lead = v == null ? "" : v < 1 ? I18N.t("No snow today.") + " " : I18N.tu("Today: {a}.", U.depth(v)) + " ";
    return lead + I18N.tu("Snow on this date in {a} of {b} past winters.", t.snowy_winters, t.n_winters) + " " +
      I18N.tu("When there is snow, usually about {a} (up to {b}).", U.depth(t.typical_when_snowy_cm), U.depth(t.wet_max != null ? t.wet_max : t.typical_when_snowy_cm));
  }
  function stripRank(v, ys, t) {
    const n = t && t.rank_of ? t.rank_of - 1 : ys.length, below = t && t.rank ? t.rank_of - t.rank : ys.filter((y) => y < v - 0.5).length, snowy = ys.filter((y) => y >= 1).length;
    if (v < 1) return snowy ? I18N.tu("No snow today · {a} of {b} winters had snow on this date", snowy, n) : I18N.tu("No snow, like all {a} winters on this date", n);
    if (below === n) return I18N.tu("Deeper than all {a} winters", n);
    if (below === 0) return I18N.tu("Less snow than all {a} winters", n);
    return I18N.tu("Deeper than {a} of {b} winters", below, n);
  }
  // HISTORY VIZ 2026-11-06 (owner: "not parlant"): the verdict (SSC.verdict, plain words) + the rank bars (every past
  // winter on this date as one column, least to most snow, today highlighted). noHead: the verdict is shown elsewhere.
  function winterStrip(cp, noHead, v0) {
    const by = (cp && cp.by_year || []).filter((y) => y.today_cm != null);
    const v = v0 != null ? v0 : cp && cp.today ? cp.today.value_cm : null;
    if (by.length < 3 || v == null || !window.SSC) return "";
    const vd = SSC.verdict({ by, v, date: DATA.today });
    if (!vd) return "";
    const head = noHead ? "" : '<p class="ws-rank">' + esc(vd.head) + "</p>" + (vd.sub ? '<p class="note" style="margin:0 0 6px">' + esc(vd.sub) + "</p>" : "");
    if (!vd.snowy && v < 1) return '<div class="wsbox">' + head + '<p class="note">' + esc(vd.rank) + "</p></div>";
    const sy = +DATA.today.slice(0, 4) - (+DATA.today.slice(5, 7) >= 8 ? 0 : 1), lastSeason = (sy - 1) + "-" + String(sy).slice(2);
    return '<div class="wsbox">' + head + SSC.rankBars({ W: panelW(), by, v, date: DATA.today, lastSeason }).html + "</div>";
  }
  const panelW = () => Math.max(280, Math.min(560, (($("pbody") && $("pbody").clientWidth) || 372) - 32));
  function bindStrip(root) {
    root.querySelectorAll(".wsbox").forEach((b) => {
      const out = b.querySelector(".ws-out");
      const pick = (el) => { b.querySelectorAll(".ws-dot.on").forEach((x) => x.classList.remove("on")); el.classList.add("on"); out.innerHTML = '<bdi dir="ltr">' + esc(el.dataset.ws) + "</bdi>"; };
      b.querySelectorAll(".ws-dot").forEach((el) => { el.addEventListener("click", () => pick(el)); el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(el); } }); });
    });
    if (window.SSC) SSC.bind(root);
  }
  function winterMore(h, cp, noFan) {
    const clim = !noFan && h && h.climatology;
    let fan = "";
    if (clim && clim.mmdd && window.SSC) {        // DATAVIZ: the whole season (Oct - May), all bands, this season, today, storms
      const idx = Object.fromEntries(clim.mmdd.map((k, i) => [k, i])), g = (key, d) => (clim[key] && idx[d.slice(5)] != null ? clim[key][idx[d.slice(5)]] : null);
      const sy = +DATA.today.slice(0, 4) - (+DATA.today.slice(5, 7) >= 8 ? 0 : 1), start = sy + "-10-01", end = (sy + 1) + "-05-31";
      const ser = (h.current || []).filter((q) => q.depth_cm != null && q.date >= start && q.date <= end).map((q) => ({ d: q.date, v: q.depth_cm, fc: q.date > DATA.today }));
      fan = SSC.bands({ W: panelW(), start, end, today: DATA.today, series: ser, clim: g, title: SSC.t("The whole season"), H: 180 }).html;
    }
    const by = (cp && cp.by_year || []).filter((y) => y.today_cm != null);
    let bars = "";
    if (by.length >= 6) {
      const srt = by.slice().sort((a, b) => b.today_cm - a.today_cm), mx = Math.max(1, srt[0].today_cm);
      const li = (y) => '<li><span class="yr" dir="ltr">' + esc(String(y.season).replace("-", "–")) + '</span><span class="bar"><i style="width:' + Math.max(1, (y.today_cm / mx) * 100).toFixed(1) + "%;background:" + rampCol(y.today_cm) + '"></i></span><b dir="ltr">' + esc(U.depth(y.today_cm)) + "</b></li>";
      bars = '<div class="wsbars"><div><div class="over">' + esc(I18N.t("Deepest on this date")) + '</div><ol>' + srt.slice(0, 5).map(li).join("") + '</ol></div><div><div class="over">' + esc(I18N.t("Thinnest on this date")) + "</div><ol>" + srt.slice(-5).reverse().map(li).join("") + "</ol></div></div>";
    }
    // pixel band (HISTORY agent, /v1/history/point `pixel`): the usual depth on this date at the low / median / high
    // ground height of the surrounding model cell (5th / 50th / 95th percentile of the terrain)
    const px = (h && h.pixel) || (cp && cp.pixel);
    let pix = "";
    const lv = px ? ["low", "median", "high"].map((k) => [k, px[k]]).filter(([, q]) => q && q.today && q.today.p50 != null && q.elev_m != null) : [];
    if (lv.length >= 2) {
      const NM = { low: "Low ground", median: "Middle ground", high: "High ground" }, vmx = Math.max(5, ...lv.map(([, q]) => q.today.p75 != null ? q.today.p75 : q.today.p50));
      pix = '<div class="over" style="margin-top:12px">' + esc(I18N.t("Around this spot")) + '</div><ul class="wspix">' + lv.map(([k, q]) =>
        '<li><span>' + esc(I18N.t(NM[k])) + ' <small dir="ltr">' + esc(U.elev(q.elev_m)) + '</small></span><span class="bar"><i class="rg" style="left:' + ((q.today.p25 || 0) / vmx * 100).toFixed(1) + "%;width:" + Math.max(1, ((q.today.p75 != null ? q.today.p75 : q.today.p50) - (q.today.p25 || 0)) / vmx * 100).toFixed(1) + '%"></i><i class="md" style="left:' + (q.today.p50 / vmx * 100).toFixed(1) + '%"></i></span><b dir="ltr">' +
        // episodic level: the usual depth when there is snow + how often (the 0 median says nothing there)
        (q.today.snow_days_pct != null && q.today.snow_days_pct < EPI && q.today.typical_when_snowy_cm != null ? esc(U.depth(q.today.typical_when_snowy_cm)) + ' <small class="none" style="white-space:nowrap">' + esc(q.today.snow_days_pct + "\u00a0%") + "</small>" : esc(U.depth(q.today.p50))) + "</b></li>").join("") + "</ul>" +
        (lv.some(([, q]) => q.today.snow_days_pct != null && q.today.snow_days_pct < EPI) ? '<p class="note">' + esc(I18N.t("Where snow is rare on this date: the usual depth when there is snow, and the share of past winters with snow.")) + "</p>" : "") +
        '<p class="note">' + esc(I18N.tu("Usual depth on this date at the low, middle and high ground of the area around this spot ({a} – {b}); the bar shows the normal range.", U.ev(lv[0][1].elev_m), U.elev(lv[lv.length - 1][1].elev_m))) + "</p>";
    }
    return fan + bars + pix;
  }
  // today vs the same calendar day in past winters: percentile from the climatology bands, anomaly, range bar, table,
  // snowiest / leanest winter by peak (exact per-winter values on this date: progress/data_requests.md, day_values)
  function pastBlock(h, byDate, at, herr) {
    const box = $("ptPast"), rk = $("ptRank");
    if (!box) return;
    const cp = h && h.compare && h.compare.today && h.compare.today.normal ? h.compare : null;   // v2: exact per-winter values
    const t0 = cp && cp.today.value_cm != null ? { dep: cp.today.value_cm } : byDate[DATA.today];
    const B = ["min", "p10", "p25", "p50", "p75", "p90", "max"].map((k) => (cp ? cp.today.normal[k] : at(k, DATA.today)));
    if (!h || !t0 || B.some((v) => v == null)) {
      box.innerHTML = '<p class="none">' + (!h ? esc(I18N.t("Couldn't load past winters.")) + ' <button class="linkbtn" data-hretry><span class="ms" style="font-size:18px;vertical-align:-4px">refresh</span>' + esc(I18N.t("Retry")) + "</button>" : "No past winters for this spot.") + "</p>";
      if (rk) rk.textContent = "";
      const rb = box.querySelector("[data-hretry]");
      if (rb) rb.onclick = () => { const pt = st.point; if (!pt) return; box.innerHTML = '<div class="skel" style="height:118px"></div>'; if ($("ptChart")) $("ptChart").innerHTML = '<div class="skel" style="height:190px;margin-top:10px"></div>'; pointChart(pt, PTDAYS.get(pt) || [], PTCTX.get(pt) || {}); };
      return;
    }
    // a 1 cm "light dusting" from the blend (Pro) wins over the plain 0 so the verdict never says "No snow" under it
    const bv = st.blendV && st.blendV.pt === st.point && st.blendV.v >= 1 && t0.dep < 1 ? st.blendV.v : t0.dep;
    const [mn, p10, p25, p50, p75, p90, mx] = B, v = bv, P = [0, 10, 25, 50, 75, 90, 100];
    // share of past winters below a depth x (interpolated between the bands; ties count as "not below")
    const below = (x) => { if (x <= B[0]) return 0; if (x > B[6]) return 100; for (let i = 0; i < 6; i++) if (x > B[i] && x <= B[i + 1]) return P[i] + (P[i + 1] - P[i]) * (x - B[i]) / (B[i + 1] - B[i]); return 100; };
    const pct = mx < 1 && v < 1 ? null : cp ? cp.today.percentile : below(v), k10 = pct == null ? null : Math.round(pct / 10);
    const had = Math.round((100 - below(1)) / 10);          // past winters (of 10) with snow on this date
    const verdict = pct == null ? "No snow here on this date in past winters either."
      : v < 1 ? (had <= 2 ? "No snow yet, like most past winters on this date." : I18N.tu("No snow yet, while {a} of 10 past winters had snow on this date.", had))
      : v > mx ? "Deeper than every past winter on this date."
      : v < mn ? "Less snow than every past winter on this date."
      : k10 >= 10 ? "Deeper than nearly every past winter on this date."
      : k10 <= 0 ? "Less snow than nearly every past winter on this date."
      : cp ? I18N.tu("More snow than {a} of {b} past winters on this date.", cp.today.rank ? cp.today.rank_of - cp.today.rank : Math.round(cp.today.percentile / 100 * cp.today.n_winters), cp.today.rank_of ? cp.today.rank_of - 1 : cp.today.n_winters)
      : "Deeper than " + k10 + " of 10 past winters on this date.";
    const d = v - p50, dp = p50 >= 5 ? Math.round(100 * d / p50) : null;
    const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "±");
    // one verdict for the whole panel (v3): the exact per-winter rank when the answer has it, else the band verdict
    const by0 = cp && (cp.by_year || []).filter((y) => y.today_cm != null);
    const epi = cp ? epiHead(cp.today, v) : "";
    const exact = cp && by0 && by0.length >= 3 ? stripRank(v, by0.map((y) => y.today_cm), cp.today) : null;
    const vd = window.SSC && by0 && by0.length >= 3 ? SSC.verdict({ by: by0, v, date: DATA.today }) : null;
    const head = vd ? vd.head : epi || exact || verdict;
    if (rk) rk.innerHTML = esc(head) + (vd && vd.sub ? '<small class="ptsub">' + esc(vd.sub) + "</small>" : "");
    // range bar: min..max, 25-75 % band, median tick, today's marker (clamped)
    const hi = Math.max(mx, v, 1), X = (x) => Math.max(0, Math.min(100, (x / hi) * 100)).toFixed(1) + "%";
    const bar = '<div class="pbar" role="img" aria-label="' + esc(verdict) + '"><span class="rng" style="left:' + X(mn) + ";width:calc(" + X(mx) + " - " + X(mn) + ')"></span>' +
      '<span class="iq" style="left:' + X(p25) + ";width:calc(" + X(p75) + " - " + X(p25) + ')"></span><span class="md" style="left:' + X(p50) + '"></span>' +
      '<span class="me" style="left:' + X(v) + '"></span></div><div class="pbar-l"><span>' + U.depth(mn) + "</span><span>" + U.depth(mx) + "</span></div>";
    const seas = (h.seasons || []).filter((x) => x.max_depth_cm != null);
    const wet = seas.filter((x) => x.max_depth_cm > 0);
    const best = wet.length ? wet.reduce((a, b) => (b.max_depth_cm > a.max_depth_cm ? b : a)) : null;
    const worst = seas.length ? seas.reduce((a, b) => (b.max_depth_cm < a.max_depth_cm ? b : a)) : null;
    const sz = (x) => x.season.replace("-", "–");
    const row = (k, val) => "<tr><td>" + k + "</td><td>" + val + "</td></tr>";
    const far = (h.note_codes || []).includes("far_elevation");
    if (pct == null) { box.innerHTML = (rk ? "" : '<p class="verdict">' + esc(head) + "</p>") + (vd ? '<p class="note">' + esc(vd.rank) + "</p>" : "") + (seas.length ? '<p class="note">' + esc(I18N.tu("Compared with {a} past winters.", seas.length)) + "</p>" : ""); return; }
    const strip = cp ? winterStrip(cp, !!rk, v) : "";
    const tt = cp && cp.today;
    const moreBox = strip && $("ptMore");     // the details go under the season chart when the point panel has the slot
    box.innerHTML = (rk ? "" : '<p class="verdict">' + esc(head) + "</p>") + (strip || bar) + (moreBox ? "" : MORE());
    if (moreBox) { moreBox.innerHTML = MORE(); bindStrip(moreBox); }
    bindStrip(box);
    function MORE() { return (strip ? '<details class="wsmore"><summary>' + esc(I18N.t("More")) + "</summary>" + winterMore(h, cp) : "") +
      '<table class="kv">' + row("Today", U.depth(v)) +
      (epi ? row(esc(I18N.t("Winters with snow on this date")), esc(I18N.tu("{a} of {b}", tt.snowy_winters, tt.n_winters))) + row(esc(I18N.t("Usual depth when snowy")), U.depth(tt.typical_when_snowy_cm)) +
        (tt.wet_p25 != null && tt.wet_p75 != null ? row(esc(I18N.t("When snowy, most winters")), U.dep(tt.wet_p25) + "–" + U.depth(tt.wet_p75)) : "")
        : row("Usual on this date", U.depth(p50)) + row("Normal range", U.dep(p25) + "–" + U.depth(p75))) +
      row("Lowest – highest", U.dep(mn) + "–" + U.depth(mx)) +
      (cp && cp.extremes && cp.extremes.best_today && cp.extremes.best_today.cm > (cp.extremes.worst_today || {}).cm ? row("Most snow on this date", U.depth(cp.extremes.best_today.cm) + ' <small class="none">' + sz(cp.extremes.best_today) + "</small>") +
        row("Least snow on this date", U.depth(cp.extremes.worst_today.cm) + ' <small class="none">' + sz(cp.extremes.worst_today) + "</small>") : "") +
      (best ? row("Deepest winter peak", U.depth(best.max_depth_cm) + ' <small class="none">' + sz(best) + "</small>") : "") + (worst && best && worst !== best ? row("Lowest winter peak", U.depth(worst.max_depth_cm) + ' <small class="none">' + sz(worst) + "</small>") : "") + "</table>" +
      (seas.length ? '<p class="note">' + esc(I18N.tu("Compared with {a} past winters.", seas.length)) + (far ? " " + esc(I18N.t("Past winters are estimated for the mountain around this spot, so take the comparison as a guide.")) : "") + "</p>" : "") +
      (strip ? "</details>" : ""); }
  }
  // the nearest QC-ok measuring station (25 km, 36 h) next to the model at this spot: values, distance, height
  // difference and both last days side by side (measured at the station vs modelled here)
  async function stationBlock(pt, ctx, byDate) {
    const box = $("ptStn"); if (!box) return;
    const ns = ctx.ns === undefined ? nearestStation(pt.lat, pt.lon, ctx.elev) : ctx.ns;
    if (!ns) { box.innerHTML = '<p class="none">' + esc(I18N.tu("No measured station within {a} km", U.kmN(25))) + "</p>"; return; }
    const r = ns.r, hist = await loadHist();
    if (!$("ptStn")) return;
    const dE = ctx.elev != null && r[3] ? Math.round((r[3] - ctx.elev) / 10) * 10 : null;
    const dates = hist.dates || [], mv = (hist.rows && hist.rows[ns.i]) || [];
    const mod = dates.map((d) => (byDate[d] ? byDate[d].dep : null));
    let chart = "";
    const all = [...mv, ...mod].filter((x) => x != null);
    if (dates.length > 1 && all.length && window.SSC) { const P = SSC.paired({ box, dates, mv, mod, today: DATA.today }); chart = P ? P.html : ""; }
    const tm = byDate[DATA.today];
    box.innerHTML = '<div class="stncmp" data-stnfly="' + ns.i + '"><div class="sv"><div class="over">Measured</div><b>' + cmS(r[4]) + "</b><small>" + esc(r[2]) + "</small></div>" +
      '<div class="sv"><div class="over">Modelled here</div><b>' + (tm ? cmS(tm.dep) : "–") + "</b><small>" + (ctx.elev != null ? U.elev(ctx.elev) : "") + "</small></div></div>" +
      '<table class="kv">' + "<tr><td>Distance</td><td>" + U.dist(ns.km) + "</td></tr>" +
      (r[3] ? "<tr><td>Station height</td><td>" + U.elev(r[3]) + (dE != null && Math.abs(dE) >= 50 ? ' <small class="none">' + esc(I18N.tu(dE > 0 ? "{a} m higher" : "{a} m lower", U.ev(Math.abs(dE)))) + "</small>" : "") + "</td></tr>" : "") +
      "<tr><td>Measured at</td><td>" + esc(stnTime(r[5])) + "</td></tr></table>" + chart;
    bindStations($("pbody"));
    if (window.SSC) SSC.bind(box);
  }
  async function sharePoint(pt, n, today) {
    const url = "https://snowscope.app/?p=" + pt.lat + "," + pt.lon + "&d=" + st.day;
    if (window.SSPost) {
      toast("Preparing the image…", 3000);
      const snap = await shot3d(pt.lat, pt.lon);
      const ms = nearestStation(pt.lat, pt.lon, null);
      window.SSPost.open({ big: today.dep != null ? U.depth(today.dep) : "–", big2: today.nw ? "+" + U.depth(today.nw) : "", sub: "Snow on the ground" + (ms ? " · " + I18N.t("Measured nearby") + ": " + ms.r[2] + " " + U.depth(ms.r[4]) : ""),
        place: n ? "Near " + n[0].short : "", date: longDay(st.day), snapshot: snap, file: "snowscope-spot", url });
      return;
    }
    const text = (n ? n[0].short + ": " : "") + (today.dep != null ? U.depth(today.dep) : "") + (today.nw ? ", +" + U.depth(today.nw) + " new" : "");
    if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ title: "SnowScope", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    shareModal(text, url);
  }
  // ---- Stay22 map embed. Root cause of "We fell asleep for a second there" (2026-11-03): Stay22 answers /embed/gm with a
  // 404 page for most lat/lng (its reverse geocoder replies "accessDenied" except for a few cached points; ~88 % of our
  // resort points failed, e.g. Val Thorens 45.2845,6.577), while address= (forward geocoding) works for most names. So
  // the map is located by an address and framed by a bounding box (nelat/nelng/swlat/swlng = the view, verified), and
  // each candidate location is checked first (the embed answers with CORS *, 404 = refused) -> first that loads wins,
  // remembered per place. Nothing works / network blocked -> "Couldn't load the map" + the Allez link + Try again.
  const STAY_LJS = new Set(["en", "fr", "de", "es", "pt", "it", "nl", "pl", "zh", "ja", "cs", "no", "tr", "sv", "uk"]);  // dev.stay22.com/docs/maps/parameters
  const STAY_OK = new Map();
  const localToday = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const stayToday = () => { const t = localToday(); return DATA && DATA.today > t ? DATA.today : t; };
  function stayClean(s) {      // "Saas-Fee / Saas-Grund" -> "Saas-Fee", "Skilifte Sinswang" -> "Sinswang", "Bormio Ski" -> "Bormio"
    let t = String(s || "").split(/\s*[\/|(]\s*|\s+[-–]\s+|\s*,\s*/)[0];
    t = t.replace(/\b(ski\s*(area|resort|lifts?|cent(er|re)|bowl)?|skilifte?|skilift|skigebiet|skisenter|skicenter|skistadion|alpinsenter|alpinanlegg|skibakke|bergbahnen?|resort|domaine skiable)\b/gi, " ");
    return t.replace(/[&+]/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
  }
  function stayNear(lat, lon) {       // the resort nearest a point (piste card) for country / region
    let b = null, bd = 1e9;
    for (const x of Object.values(BY)) { const d = Math.hypot(x.lat - lat, (x.lon - lon) * Math.cos(lat * Math.PI / 180)); if (d < bd) { bd = d; b = x; } }
    return bd < 0.25 ? b : null;
  }
  function stayLocs(o) {             // candidate locations, best first (address + box, plain lat/lng, cleaner names, region, country)
    const x = stayNear(o.lat, o.lon) || {}, cty = String(x.country || "").split(/\s*\/\s*/)[0], dl = 0.035, dn = 0.05;
    const box = { nelat: (o.lat + dl).toFixed(4), nelng: (o.lon + dn).toFixed(4), swlat: (o.lat - dl).toFixed(4), swlng: (o.lon - dn).toFixed(4) };
    const names = [o.place, stayClean(o.place), x.short, stayClean(x.short), x.region].filter(Boolean).map((s) => String(s).trim()).filter((s) => s.length >= 2);
    const out = [], seen = new Set();
    const add = (p) => { const k = JSON.stringify(p); if (!seen.has(k)) { seen.add(k); out.push(p); } };
    names.slice(0, 2).forEach((n) => add({ address: cty ? n + ", " + cty : n, ...box }));
    add({ lat: o.lat.toFixed(5), lng: o.lon.toFixed(5) });
    names.slice(2).forEach((n) => add({ address: cty ? n + ", " + cty : n, ...box }));
    if (cty) add({ address: cty, ...box });
    return out;
  }
  function stayDates(o) {            // check-in never in the past (local day), check-out after it, at most 21 nights (Stay22 caps at 22)
    const t = stayToday();
    const cin = o.cin && o.cin >= t ? o.cin : t;
    let cout = o.cout && o.cout > cin ? o.cout : addDays(cin, 1);
    if (cout > addDays(cin, 21)) cout = addDays(cin, 21);
    return [cin, cout];
  }
  function stayUrl(o, loc) {
    const c = SS.S.cfg && SS.S.cfg.stay22;
    if (!c || !c.aid) return "";
    const [cin, cout] = stayDates(o), lang = String(I18N.lang || "en").toLowerCase();
    const q = new URLSearchParams({ aid: c.aid, ...(loc || stayLocs(o)[0]), checkin: cin, checkout: cout, adults: String(Math.min(Math.max(o.adults | 0 || 2, 1), 16)),
      campaign: (o.camp || ("snowscope_web_" + o.where + "map")).replace(/[^a-z0-9_]/gi, ""), maincolor: "1463F3", hidesettings: "true", hidebrandlogo: "true", hidefooter: "true",
      ljs: STAY_LJS.has(lang) ? lang : lang === "ar" ? "fr" : lang === "nb" ? "no" : "en", currency: U.us() ? "USD" : (SS.stayCur && SS.stayCur()) || "EUR", unitsystem: U.us() ? "imperial" : "metric", mapstyle: isDarkTheme() ? "dark" : "light" });
    if (o.f && o.f.budget) { q.set("max", "150"); q.set("priceper", "nightly"); }
    if (o.f && o.f.rentals) q.set("showhotels", "false");
    if (o.f && o.f.rated) q.set("minguestrating", "8");
    return "https://www.stay22.com/embed/gm?" + q.toString();
  }
  const STAY_RUN = new Map();
  function stayResolve(o) {          // one check per place at a time (panel re-renders reuse it)
    const key = o.lat.toFixed(4) + "," + o.lon.toFixed(4) + "|" + o.place;
    if (!STAY_RUN.has(key)) STAY_RUN.set(key, stayResolve1(o).finally(() => setTimeout(() => STAY_RUN.delete(key), 1000)));
    return STAY_RUN.get(key);
  }
  async function stayResolve1(o) {   // -> the first candidate location Stay22 accepts, or null (nothing / blocked)
    const key = o.lat.toFixed(4) + "," + o.lon.toFixed(4) + "|" + o.place;
    if (STAY_OK.has(key)) return STAY_OK.get(key);
    try { const v = JSON.parse(sessionStorage.getItem("ss_s22|" + key) || "null"); if (v) { STAY_OK.set(key, v); return v; } } catch { /* private */ }
    let reached = false;
    for (const loc of stayLocs(o)) {
      const u = stayUrl({ ...o, f: {} }, loc);
      try {
        const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000);
        const r = await fetch(u, { mode: "cors", credentials: "omit", signal: ctl.signal }).finally(() => clearTimeout(tm));
        reached = true;
        if (r.ok) { STAY_OK.set(key, loc); try { sessionStorage.setItem("ss_s22|" + key, JSON.stringify(loc)); } catch { /* private */ } return loc; }
      } catch { if (!reached) return undefined; }       // network / blocker: undefined = unknown (not "refused")
    }
    return null;
  }
  function stayAllez(o, loc) {        // Allez deep link (Stay22 picks the best site) with the location that works for the map
    const c = SS.S.cfg && SS.S.cfg.stay22;
    if (!c || !c.aid) return "";
    const [cin, cout] = stayDates(o);
    const q = new URLSearchParams({ aid: c.aid });
    if (loc && loc.address) q.set("address", loc.address); else { q.set("lat", o.lat.toFixed(4)); q.set("lng", o.lon.toFixed(4)); if (o.place) q.set("address", o.place); }
    q.set("checkin", cin); q.set("checkout", cout); q.set("adults", String(o.adults || 2)); q.set("campaign", o.camp || "snowscope_web_" + o.where + "allez");
    const cur = SS.stayCur && SS.stayCur(); if (cur) q.set("currency", cur);       // Nordic visitors: SEK / NOK / EUR
    return "https://www.stay22.com/allez/roam?" + q.toString();
  }
  function stayMapHref(lat, lon, place) {      // "See other deals" in the map popup: the same checked map, full page
    if (SS.staysHidden()) return "";
    const o = { lat, lon, place, where: "mappin_", adults: 2, cin: st.day, f: {} }, key = lat.toFixed(4) + "," + lon.toFixed(4) + "|" + place;
    return stayUrl(o, STAY_OK.get(key) || stayLocs(o)[0]);
  }
  // "Stays near the slopes": the Stay22 map of places to stay around a resort / piste, inside a collapsible card
  // (open on desktop, a one-line preview on phones until opened, open state remembered). The map loads by itself when
  // the card is open and on screen; in Europe only once the visitor has accepted (Google consent message / TCF), else a
  // still preview with the partner link, which turns into the map as soon as consent is given.
  const STAYF = { budget: "Under {a}", rentals: "Chalets & apartments", rated: "Top rated" };
  function stayModule(lat, lon, place, where, camp, rs) {
    if (SS.staysHidden() || !(SS.S.cfg && SS.S.cfg.stay22 && SS.S.cfg.stay22.aid)) return "";
    // rs = "Chalet & stay options" block: next weekend (Fri -> Sun, worked out here so it never goes stale), 2 adults
    const wk = rs && SS.nextWeekend ? SS.nextWeekend() : null;
    const cin0 = st.stayDay && st.stayDay >= stayToday() ? st.stayDay : wk ? wk[0] : st.day > stayToday() ? st.day : stayToday();
    const sv = (() => { try { return JSON.parse(sessionStorage.getItem("ss_staysel") || "null") || {}; } catch { return {}; } })();
    const cin = !st.stayDay && sv.cin && sv.cin >= stayToday() ? sv.cin : cin0, cout = sv.cout && sv.cout > cin ? sv.cout : wk && cin === wk[0] ? wk[1] : addDays(cin, 1), ad = sv.adults || 2;
    // compact card, open by default (owner 2026-11-03, Stay22 viewability): live map first (220 px desktop, 180 px phone),
    // then dates / guests / filters; the map loads only once the card is half on screen (bindStays)
    const open = 1;     // owner 2026-11-09 "show the mini-map direct": always open, the map loads with the panel
    return '<details class="fold stays' + (rs ? " rstayb" : "") + '" data-fold="stays2" data-lat="' + lat + '" data-lon="' + lon + '" data-place="' + esc(place) + '" data-where="' + where + '"' + (camp ? ' data-camp="' + esc(camp) + '"' : "") +
      (rs ? ' data-rs="1"' : "") + (open ? " open" : "") + ">" +
      (rs ? '<summary><span class="stsum"><span>' + esc(I18N.tu("Chalet & stay options near {a}", place)) + "</span><small>Hotels, chalets and apartments near the lifts.</small></span><span class=\"partner\">Partner</span></summary>"
        : '<summary><span class="stsum"><span>Stays near the slopes</span><small>Hotels and chalets near the slopes for your dates.</small></span><span class="partner">Partner</span></summary>') +
      '<div class="staymap" data-staybox><div class="stayload"><span class="ms">hotel</span><p>Loading places to stay…</p></div></div>' +
      '<div class="stayctl"><label><span>Check-in</span><input type="date" data-cin value="' + cin + '" min="' + stayToday() + '"></label>' +
      '<label><span>Check-out</span><input type="date" data-cout value="' + cout + '" min="' + addDays(cin, 1) + '"></label>' +
      '<label><span>Guests</span><select data-adults>' + [1, 2, 3, 4, 5, 6, 8].map((n) => '<option value="' + n + '"' + (n === ad ? " selected" : "") + ">" + n + "</option>").join("") + "</select></label></div>" +
      '<div class="pills inl stayf" role="group" aria-label="Filters">' + Object.entries(STAYF).map(([k, v]) => '<button class="pill" data-sf="' + k + '" aria-pressed="' + !!(sv.f && sv.f[k]) + '">' +
        esc(k === "budget" ? I18N.tu(v, U.us() ? "$150" : "€150") : v) + "</button>").join("") + "</div>" +
      '<div class="stayfoot">' + (rs ? '<button class="btn ink sm" type="button" data-staycheck><span class="ms">hotel</span>Check prices</button>' : "") +
      '<a class="btn tonal sm stayout" target="_blank" rel="sponsored noopener" data-stayout data-s22="' + esc(where) + '" href="#"><span class="ms">open_in_new</span>Open the full map</a>' +
      '<p class="note">Partner · we may earn a commission from bookings.</p></div></details>';
  }
  function bindStays(box) {
    box.querySelectorAll("details.stays").forEach((d) => {
      const read = () => ({ lat: +d.dataset.lat, lon: +d.dataset.lon, place: d.dataset.place, where: d.dataset.where, camp: d.dataset.camp || "",
        cin: d.querySelector("[data-cin]").value || stayToday(), cout: d.querySelector("[data-cout]").value, adults: +d.querySelector("[data-adults]").value || 2,
        f: Object.fromEntries([...d.querySelectorAll("[data-sf]")].map((b) => [b.dataset.sf, b.getAttribute("aria-pressed") === "true"])) });
      const sb = d.querySelector("[data-staybox]"), out = d.querySelector("[data-stayout]");
      let consent = null, seen = false, gen = 0, watching = false;
      const fail = (o, loc) => {
        sb.innerHTML = '<div class="stayask"><span class="ms">wrong_location</span><p>Couldn\'t load the map of places to stay.</p><div class="acts3">' +
          '<a class="btn ink" target="_blank" rel="sponsored noopener" href="' + esc(stayAllez(o, loc)) + '"><span class="ms">open_in_new</span>Open places to stay</a>' +
          '<button class="btn tonal" data-stayretry><span class="ms">refresh</span>Try again</button></div></div>';
        if (out) out.href = stayAllez(o, loc);
        sb.querySelector("[data-stayretry]").onclick = () => { const k = o.lat.toFixed(4) + "," + o.lon.toFixed(4) + "|" + o.place; STAY_OK.delete(k); try { sessionStorage.removeItem("ss_s22|" + k); } catch { /* private */ } sb.innerHTML = '<div class="stayload"><span class="ms">hotel</span><p>Loading places to stay…</p></div>'; load(); };
      };
      // no consent (EEA): the Stay22 embed sets cookies (session22, __cf_bm, Google Ads _gcl_ls in its storage; checked
      // 2026-11-09), so a still card until consent: "Show places to stay" loads the map here on an explicit tap
      // (two-click rule), the partner link opens the full list; consent given later -> the map loads by itself
      // 2026-11-26 (Stay22 view-to-load 12.7 %; partner card asked 151x, allowed 4x): Europe without consent gets a
      // cookie-free card instead of a grey "load the map" box: the 3-5 named places to stay near the resort
      // (stays/<DOM>.json, OpenStreetMap) each with its own Stay22 link for the dates, "Check prices" for the whole
      // resort, and "Show the map" (the tap = the partner consent, as before). Links = no third-party cookies here.
      let liteSeen = false;
      const liteView = () => { if (!liteSeen && vis && sb.querySelector(".lite")) { liteSeen = true; SS.hit("/ad/stay22/" + (d.dataset.where || "panel") + "/lite_view", "stay22"); } };
      const preview = async (o) => {
        const c = SS.S.cfg.stay22, x = stayNear(o.lat, o.lon), my = gen;
        let rows = [];
        if (x && c && c.link) { const f = await ostLoad(x.dom || "OTHER"); rows = (((f || {}).r || {})[x.slug] || []).slice(0, 4); }
        if (my !== gen || consent) return;
        if (!rows.length) { previewStill(o); return; }
        const [cin, cout] = stayDates(o), lang = String(I18N.lang || "en").toLowerCase(), w = (d.dataset.where || "panel") + "_lite";
        const link = (h) => {
          const v = { lat: (+h[2]).toFixed(5), lon: (+h[3]).toFixed(5), place: h[0] + ", " + (stayClean(x.short) || x.short), checkin: cin, checkout: cout, adults: String(o.adults || 2), lang: lang === "ar" ? "fr" : lang };
          return c.link.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? encodeURIComponent(v[k]) : m)).replace("campaign=snowscope_web", "campaign=snowscope_web_" + w);
        };
        sb.classList.add("litebox");
        sb.innerHTML = '<div class="lite"><div class="lith"><span class="ms">hotel</span><b>' + esc(I18N.tu("Stays near {a}", x.short)) + '</b></div>' +
          '<div class="litd"><span class="ms">event</span>' + esc(wd(cin) + " " + dnum(cin) + " – " + wd(cout) + " " + dnum(cout)) + "</div><ul>" +
          rows.map((h) => '<li><a target="_blank" rel="sponsored noopener" data-s22="' + esc(w) + '" href="' + esc(link(h)) + '"><span class="ltn"><bdi>' + esc(h[0]) + "</bdi><small>" +
            esc(I18N.t(OST_KIND[h[1]] || "Hotel")) + (h[4] > 0 ? " · " + "★".repeat(Math.min(h[4], 5)) : "") + '</small></span><span class="ltp">' + esc(I18N.t("Check prices")) + ' <span class="ms">chevron_right</span></span></a></li>').join("") +
          '</ul><div class="acts3"><a class="btn ink" target="_blank" rel="sponsored noopener" data-s22="' + esc(w) + '" href="' + esc(stayAllez(o, null)) + '"><span class="ms">search</span>' + esc(I18N.t("Check prices")) + "</a>" +
          '<button class="btn tonal" type="button" data-stayshow><span class="ms">map</span>' + esc(I18N.t("Map")) + "</button></div>" +
          '<small class="stayck">© OpenStreetMap · ' + esc(I18N.t("The partner map uses cookies; showing it remembers your choice (Cookie choices to change).")) + "</small></div>";
        sb.querySelector("[data-stayshow]").onclick = () => { consent = true; sb.classList.remove("litebox"); SS.hit("/ad/stay22/" + (d.dataset.where || "panel") + "/consent_tap", "stay22"); if (SS.partnerSet) SS.partnerSet(true, "map_tap"); load(); };
        if (out) out.href = stayAllez(o, null);
        if (!watching) { watching = true; SS.stayConsentWatch(() => { consent = true; sb.classList.remove("litebox"); load(); }); }
        liteView();
      };
      const previewStill = (o) => {
        sb.innerHTML = '<div class="stayask still"><span class="ms">hotel</span><p>Best prices for your dates on our partner\'s map.</p><div class="acts3">' +
          '<button class="btn ink" type="button" data-stayshow><span class="ms">map</span>Show places to stay</button>' +
          '<a class="btn tonal" target="_blank" rel="sponsored noopener" href="' + esc(stayAllez(o, null)) + '"><span class="ms">open_in_new</span>Open the list</a></div>' +
          '<small class="stayck">The partner map uses cookies; showing it remembers your choice (Cookie choices to change).</small></div>';
        sb.querySelector("[data-stayshow]").onclick = () => { consent = true; SS.hit("/ad/stay22/" + (d.dataset.where || "panel") + "/consent_tap", "stay22"); if (SS.partnerSet) SS.partnerSet(true, "map_tap"); load(); };
        if (out) out.href = stayAllez(o, null);
        if (!watching) { watching = true; SS.stayConsentWatch(() => { consent = true; load(); }); }
      };
      const load = async () => {
        if (!d.open || !seen) return;
        const o = read(), my = ++gen;
        const [cin, cout] = stayDates(o);
        if (o.cin !== cin) d.querySelector("[data-cin]").value = o.cin = cin;
        if (o.cout !== cout) d.querySelector("[data-cout]").value = o.cout = cout;
        d.querySelector("[data-cout]").min = addDays(o.cin, 1);
        try { sessionStorage.setItem("ss_staysel", JSON.stringify({ cin: o.cin, cout: o.cout, adults: o.adults, f: o.f })); } catch { /* private */ }
        if (consent === null) consent = await SS.stayConsent();
        if (my !== gen) return;
        if (!consent) { preview(o); return; }
        // map right away with the remembered (or first) location; the location check runs behind it and only swaps
        // the frame when Stay22 refused that location (was: check first, then the frame -> several seconds blank)
        const key0 = o.lat.toFixed(4) + "," + o.lon.toFixed(4) + "|" + o.place;
        let known = STAY_OK.get(key0);
        if (!known) { try { known = JSON.parse(sessionStorage.getItem("ss_s22|" + key0) || "null"); } catch { /* private */ } }
        const loc = known || stayLocs(o)[0];
        if (!known) stayResolve(o).then((good) => {
          if (my !== gen) return;
          if (good === null) { fail(o, null); return; }
          if (good && JSON.stringify(good) !== JSON.stringify(loc)) { const f2 = sb.querySelector("iframe"), u2 = stayUrl(o, good); if (f2) f2.src = u2; if (out) out.href = u2; }
        });
        const u = stayUrl(o, loc);
        if (out) out.href = u;
        let f = sb.querySelector("iframe");
        if (f) { if (f.src !== u) f.src = u; return; }
        sb.innerHTML = '<div class="stayload"><span class="ms">hotel</span><p>Loading places to stay…</p></div><iframe title="' + esc(I18N.tu("Stays near {a}", o.place)) + '" src="' + esc(u) + '" referrerpolicy="strict-origin-when-cross-origin"></iframe>';
        f = sb.querySelector("iframe");
        SS.hit("/ad/stay22/" + (d.dataset.where || "panel") + "/load", "stay22", "l|" + (d.dataset.where || "panel") + "|" + d.dataset.lat + "," + d.dataset.lon);
        const tm = setTimeout(() => { if (my === gen && !f.dataset.ok) fail(o, loc); }, 20000);      // the frame never answered
        f.addEventListener("load", () => { clearTimeout(tm); f.dataset.ok = 1; sb.classList.add("ok"); sb.dispatchEvent(new Event("s22load")); }, { once: true });
      };
      d.addEventListener("toggle", () => { if (d.open) load(); });
      d.addEventListener("change", (e) => { if (e.target.matches("input,select")) load(); });
      d.querySelectorAll("[data-sf]").forEach((b) => { b.onclick = () => { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); load(); }; });
      // viewability (owner 2026-11-03): the Stay22 frame (and its location check) loads only once the map box is at
      // least half on screen; "view" = frame loaded + half on screen for 1 s; "click" = focus moved into the frame
      const pl = d.dataset.where === "resort_stay" ? "resort_stay_map" : d.dataset.where || "panel", key = pl + "|" + d.dataset.lat + "," + d.dataset.lon;
      let vis = false, viewT = 0;
      const tryView = () => { clearTimeout(viewT); const f = sb.querySelector("iframe"); if (vis && f && f.dataset.ok) viewT = setTimeout(() => { if (vis) SS.hit("/ad/stay22/" + pl + "/view", "stay22", "v|" + key); }, 1000); };
      sb.addEventListener("s22load", tryView);
      // load-to-view (2026-11-18: panel 1215 loads / 4 views in a day, eager loads from crawlers that run the page and
      // from cards never scrolled to): the frame loads once the map box is half on screen AND the visitor has touched /
      // moved / scrolled the page (SS.isHuman, core.js). The card sits right under the snow numbers, so for a person it
      // still loads at once; 200 ms so a card replaced by the panel's second render never loads a frame for nothing
      let armed = false;
      const go = () => { if (armed && vis && d.isConnected && !seen && (!SS.isHuman || SS.isHuman())) { seen = true; load(); } };
      setTimeout(() => { armed = true; go(); }, 200);
      addEventListener("ss:human", go, { once: true });
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver((es) => {
          const e = es[es.length - 1]; vis = e.isIntersecting && e.intersectionRatio >= 0.5;
          go(); tryView(); liteView();
        }, { threshold: [0, 0.5, 1] });
        io.observe(sb);
      } else vis = true;
      window.addEventListener("blur", () => { const f = sb.querySelector("iframe"); if (f && document.activeElement === f) SS.hit("/ad/stay22/" + pl + "/click", "stay22", "c|" + key); });
      // "Chalet & stay options": the block on screen = /view (once per page); "Check prices" = /click, then the map
      // here (Europe: the tap is the partner consent, as on the blog map) or, once it shows, the full map in a new tab
      const ck = d.dataset.rs ? d.querySelector("[data-staycheck]") : null;
      if (ck) {
        if ("IntersectionObserver" in window) {
          const io2 = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { SS.hit("/ad/stay22/resort_stay/view", "stay22", "rsv|" + location.pathname); io2.disconnect(); } }, { threshold: 0.3 });
          io2.observe(d);
        } else SS.hit("/ad/stay22/resort_stay/view", "stay22", "rsv|" + location.pathname);
        ck.onclick = () => {
          SS.hit("/ad/stay22/resort_stay/click", "stay22");
          const f = sb.querySelector("iframe");
          if (f && consent && out && out.href && !/#$/.test(out.href)) { window.open(out.href, "_blank", "noopener"); return; }
          if (!consent && SS.partnerSet) SS.partnerSet(true, "resort_stay");
          consent = true; seen = true; d.open = true;
          load();
          sb.scrollIntoView({ behavior: "smooth", block: "center" });
        };
      }
      if (st.openStays) { st.openStays = false; d.open = true; setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 250); }
    });
  }
  function stayHref(lat, lon, place, where, day) {
    if (SS.staysHidden()) return "";
    const u = SS.stayLink(lat, lon, place, day || st.day);
    return u ? u.replace("campaign=snowscope_web", "campaign=snowscope_web_" + where) : "";
  }

  // ------------------------------------------------------------------ share a resort with friends
  async function shot3d(lat, lon) {
    // the map itself, flown to the spot: pitched 3D terrain (Mapbox) with the snow draped on it, then restored
    const cam = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
    const hadTerrain = st.terrain;
    if (!hadTerrain) { ensureDem(); map.setTerrain({ source: "dem", exaggeration: 1.5 }); }
    map.jumpTo({ center: [lon, lat], zoom: 11.2, pitch: 62, bearing: -18 });
    if (map.getSource("pt")) map.getSource("pt").setData({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] } });
    loadFine();
    await idle(); await new Promise((r) => setTimeout(r, 250));
    const img = snapshot();
    if (!hadTerrain) map.setTerrain(null);
    map.jumpTo(cam);
    return img;
  }
  async function shareResort(slug, date) {
    const res = await RES.catch(() => null), x = BY[slug];
    if (!x || !res) return;
    const i0 = res.dates.indexOf(date), sn = x.snow[i0 >= 0 ? i0 : res.dates.indexOf(DATA.today)] || [];
    toast("Preparing the image…", 3000);
    const snap = await shot3d(x.lat, x.lon);
    const bd = bestDay(res, x);
    window.SSPost.open({ big: sn[0] != null ? U.depth(sn[0]) : "–", big2: sn[1] ? "+" + U.depth(sn[1]) : "", sub: "on the upper slopes", place: x.short,
      date: longDay(date), extra: bd ? "Best day: " + bd : "", snapshot: snap, file: "snowscope-" + slug,
      url: "https://snowscope.app/resorts/" + encodeURIComponent(slug) + ".html?d=" + date });
  }
  async function shareResortLink(slug, date) {
    const res = await RES.catch(() => null), x = BY[slug];
    if (!x || !res) return;
    const i = res.dates.indexOf(date), s = x.snow[i >= 0 ? i : res.dates.indexOf(DATA.today)] || [];
    const url = "https://snowscope.app/resorts/" + encodeURIComponent(slug) + ".html?d=" + date;
    const t = (q) => (window.I18N ? I18N.t(q) : q);
    const text = x.short + ": " + (s[0] != null ? U.depth(s[0]) + " " + t("on the upper slopes") : t("snow report")) + (s[1] ? ", +" + U.depth(s[1]) + " " + t("new") : "") +
      " (" + (date === DATA.today ? t("Today") : wd(date) + " " + dnum(date)) + ")";
    if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ title: "SnowScope", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    shareModal(text, url);
  }
  function shareModal(text, url) {
    const t = (q) => (window.I18N ? I18N.t(q) : q);
    const m = SS.modal(SS.head(t("Share with friends")) + '<p style="margin:0 0 10px">' + esc(text) + '</p><div class="filters"><a class="btn ink" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text + " " + url) +
      '"><span class="ms">chat</span>WhatsApp</a><button class="btn tonal" data-copylink><span class="ms">link</span>' + t("Copy link") + "</button></div>" +
      '<input readonly class="filter" style="max-width:none;width:100%" value="' + esc(url) + '">');
    m.el.querySelector("[data-copylink]").onclick = async (e) => { try { await navigator.clipboard.writeText(text + " " + url); e.currentTarget.lastChild.textContent = t("Copied"); } catch { m.el.querySelector("input").select(); } };
  }

  // ------------------------------------------------------------------ post images (post.js)
  function snapshot() {
    const src = map.getCanvas(), c = document.createElement("canvas");
    c.width = src.width; c.height = src.height; c.getContext("2d").drawImage(src, 0, 0);
    return c;
  }
  const idle = () => new Promise((ok) => { let done = false; const f = () => { if (!done) { done = true; ok(); } }; map.once("idle", f); setTimeout(f, 6000); });
  async function stormPost(x) {
    if (!x || !map) return;
    toast("Preparing the image…", 4000);
    st.day = x.date; st.main = "powder"; st.nw = x.hours === 72 ? 3 : 1; drawDays(); drawLegend();
    map.jumpTo({ center: [x.lon, x.lat], zoom: 8 });
    renderMain(); await idle(); await new Promise((r) => setTimeout(r, 400));
    const place = x.place || NAMES[x.region] || "";
    SSPost.open({ big: "+" + U.depth(x.cm), sub: x.hours === 72 ? "in 3 days" : "in 24 hours", place, date: longDay(x.date),
      url: "https://snowscope.app/?r=" + (x.slug || x.lat + "," + x.lon), snapshot: snapshot(), file: "snowscope-storm-" + (x.slug || x.region.toLowerCase()) });
    if (!st.pro) { st.nw = 1; }
  }
  async function viewPost() {
    await idle();
    const r = regionAt(map.getCenter()) || DATA.regions.find((y) => y.code === st.region), d = r ? dayOf(r) : null;
    const big = d ? (st.main === "powder" ? "+" + U.depth(d.new_max_cm) : (d.top[0] ? U.depth(d.top[0].depth_cm) : "–")) : "–";
    const c = map.getCenter();
    SSPost.open({ big, sub: st.main === "powder" ? "New snow" : "Snow depth", place: r ? r.name : "", date: longDay(st.day),
      url: "https://snowscope.app/#@" + c.lat.toFixed(3) + "," + c.lng.toFixed(3) + "," + map.getZoom().toFixed(1), snapshot: snapshot(), file: "snowscope-map" });
  }
  async function proPost(kind) {
    const res = await RES.catch(() => null);
    if (!res) return;
    const ti = res.dates.indexOf(DATA.today);
    const r = DATA.regions.find((y) => y.code === (kind === "ski" ? st.ski.region : st.region)) || DATA.regions[0];
    let rows;
    const pk = NW_RES[st.nw] || 1;
    if (kind === "powder") rows = res.rows.filter((x) => x.snow[ti] && x.snow[ti][pk] >= 1).sort((a, b) => b.snow[ti][pk] - a.snow[ti][pk]).slice(0, 5)
      .map((x) => [x.short, "+" + U.depth(x.snow[ti][pk]) + " · " + U.depth(x.snow[ti][0] || 0)]);
    else rows = res.rows.filter((x) => x.dom === r.code && x.snow[ti] && x.snow[ti][0] != null).sort((a, b) => (b.snow[ti][0] + 3 * (b.snow[ti][1] || 0)) - (a.snow[ti][0] + 3 * (a.snow[ti][1] || 0))).slice(0, 5)
      .map((x) => [x.short, U.depth(x.snow[ti][0]) + (x.snow[ti][1] ? " · +" + U.dep(x.snow[ti][1]) : "")]);
    const d = dayOf(r);
    const best = (() => { let b = null; for (const y of r.days) if (y.date >= DATA.today && (!b || y.new_max_cm > b.new_max_cm)) b = y; return b; })();
    await idle();
    SSPost.open({ big: kind === "powder" ? "+" + U.depth(d.new_max_cm || 0) : (d.top[0] ? U.depth(d.top[0].depth_cm) : "–"),
      sub: kind === "powder" ? "Fresh snow today" : "Where to ski today", place: r.name,
      date: longDay(DATA.today) + (best && best.new_max_cm >= 5 ? " · " + wd(best.date) + " +" + U.depth(best.new_max_cm) : ""),
      lines: rows, url: "https://snowscope.app/#" + slugOf(r.code), snapshot: snapshot(), locked: !st.pro, file: "snowscope-" + kind,
      caption: null });
  }

  // ------------------------------------------------------------------ resort panel
  function openResort(slug, { push = true } = {}) {
    clearPiste();
    const x = BY[slug];
    st.slug = slug;
    if (push) { history.pushState({ slug }, "", BASE + "resorts/" + encodeURIComponent(slug) + ".html"); st.pushed = true; }
    setTimeout(() => SS.pageView(), 50);
    if (popup) popup.remove();
    if (x && map) map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(map.getZoom(), 10), duration: 1100, padding: innerWidth > 760 ? { left: 420 } : { bottom: 300 } });
    if (innerWidth <= 760) setSheet("half");
    $("pbody").scrollTop = 0;
    renderPanel();
  }
  function closeResort(silent) {
    st.slug = null;
    document.title = "SnowScope: Snow Forecast & Snow Depth Today at Every Ski Resort";
    if (st.pushed) { st.pushed = false; history.pushState(null, "", BASE + "#" + slugOf(st.region)); }
    else history.replaceState(null, "", BASE + "#" + slugOf(st.region));
    if (!silent) renderPanel();
  }
  const seasonBest = (weeks) => {
    const name = (w) => { const d = new Date(Date.UTC(2027, 0, 4 + (w - 1) * 7)); const m = d.toLocaleDateString(LOC, { month: "long", timeZone: "UTC" }); const day = d.getUTCDate(); return I18N.tu(day <= 10 ? "early {a}" : day <= 20 ? "mid-{a}" : "late {a}", m); };
    const two = [...new Set(weeks.map(name))].slice(0, 2);   // built in the page language (fix 0.9.34b: "early mars and early avril")
    return two.length > 1 ? I18N.tu("{a} and {b}", two[0], two[1]) : two.join("");
  };
  const unitsHtml = (h) => h.replace(/<span data-cm="(\d+)">[^<]*<\/span>/g, (m, v) => '<span data-cm="' + v + '">' + U.depth(+v) + "</span>")
      .replace(/<span data-m="(\d+)">[^<]*<\/span>/g, (m, v) => '<span data-m="' + v + '">' + U.elev(+v) + "</span>")
      .replace(/<span data-km="([\d.]+)">[^<]*<\/span>/g, (m, v) => '<span data-km="' + v + '">' + U.dist(+v) + "</span>");
  const guideHtml = (slug) => {
    if (!RGUIDE || RGUIDE.slug !== slug || (I18N.lang && I18N.lang !== "en")) return "";
    return unitsHtml(RGUIDE.html);
  };
  const richHtml = (slug) => (RRICH && RRICH.slug === slug && (I18N.lang || "en") === RRICH.lang ? unitsHtml(RRICH.html) : "");
  async function resortView(slug) {
    const box = $("pbody");
    const res = await RES.catch(() => null);
    await loadStations();
    const x = res && BY[slug];
    const s30 = x ? await s30Point(x.lat, x.lon) : null;
    if (st.slug !== slug) return;
    if (!x) { box.innerHTML = '<button class="back" data-back><span class="ms">arrow_back</span>Back</button><p class="msg">This resort could not be loaded.</p>'; box.querySelector("[data-back]").onclick = () => closeResort(); return; }
    const richOn = !!richHtml(slug);
    document.title = richOn && RRICH.title ? RRICH.title : x.short + " snow depth today · SnowScope";
    const ti = res.dates.indexOf(DATA.today) >= 0 ? res.dates.indexOf(DATA.today) : 2;
    const [d0, n0] = x.snow[ti] || [];
    const verdict = d0 == null ? "No snow data here yet." : d0 >= 100 ? "Deep snow." : d0 >= 40 ? "Good snow cover." : d0 >= 10 ? "Some snow." : d0 >= 1 ? "A thin layer." : "No snow yet.";
    const near = res.rows.filter((y) => y.dom === x.dom && y.slug !== slug).map((y) => [Math.hypot((y.lon - x.lon) * Math.cos(x.lat * Math.PI / 180), y.lat - x.lat) * 111, y]).sort((a, b) => a[0] - b[0]).slice(0, 6);
    box.innerHTML = '<button class="back" data-back><span class="ms">arrow_back</span>' + esc(NAMES[x.dom] || "Back") + "</button>" +
      '<div class="over">' + esc([x.region, x.country].filter(Boolean).join(" · ")) + "</div><h1>" + esc(x.short) + '</h1><p class="lede">' + esc(x.name !== x.short ? x.name : "") +
      (x.base_m && x.top_m ? (x.name !== x.short ? " · " : "") + U.ev(x.base_m) + "–" + U.elev(x.top_m) : "") + "</p>" +
      '<div class="hero2"><div class="card"><div class="over">Upper slopes today</div><b class="n">' + (d0 == null ? "–" : cmS(d0)) + '</b><small class="none">' + verdict + "</small></div>" +
      '<div class="card"><div class="over">New snow</div>' + (n0 >= 1 ? '<b class="n acc">+' + cmS(n0) + "</b><small class=\"none\">in 24 hours</small>" : '<b class="n">–</b><small class="none">No new snow in 24 h</small>') + "</div></div>" +
      (s30 ? '<p class="measured s30"><span class="k">' + esc(I18N.t("Sharper view")) + '</span> <b>' + U.depth(Math.round(s30.depth_cm)) + "</b>" + (s30.elevation_m ? " · " + U.elev(s30.elevation_m) : "") + "</p>" : "") +
      measuredHtml(x.lat, x.lon, x.top_m || null, false) +
      '<div id="rMix"></div>' +
      '<div class="sect">Snow depth on the upper slopes, ' + U.du() + '</div><div id="rDays"></div>' +
      adSlot("resort", x) +
      '<div class="sect">This season vs past winters</div><p class="note" id="rHElev" hidden></p><div id="rStrip"><div class="skel" style="height:118px"></div></div><div id="rHist"></div>' +
      '<div class="sect">Next 7 days</div><div id="rFc"></div>' +
      richHtml(slug) +
      '<div class="sect">Nearby resorts</div>' + near.map(([km, y]) => resRow(y, null, (y.snow[ti] || [])[0], U.dist(Math.round(km)), (y.snow[ti] || [])[1])).join("") +
      guideHtml(slug) + appCard() + footer();
    const sVia = st.staysVia || "panel";
    st.staysVia = null;
    const rsOn = RSTAY === slug && sVia === "panel" && !SS.S.noAds;   // Pro / no-ads: the plain Stays card as before
    box.querySelector("[data-back]").onclick = () => (st.pushed ? history.back() : closeResort());
    box.querySelector(".hero2").insertAdjacentHTML("afterend", '<div class="acts3" style="margin-bottom:6px"><a class="btn tonal" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + x.lat + "," + x.lon + '"><span class="ms">directions_car</span>Directions</a><button class="btn ink" data-share="' + esc(slug) + '" data-sd="' + st.day + '"><span class="ms">share</span>Share</button>' +
      (stayModule(0, 0, "", "x") ? '<button class="btn tonal" data-gostays><span class="ms">hotel</span>Stays</button>' : "") + "</div>" +
      '<a class="rowlink" href="' + BASE + "studio.html?slug=" + encodeURIComponent(slug) + '"><span class="ms">movie</span><span><b>Create a 3D video</b><small>A short flyover of ' + esc(x.short) + ' with today\'s snow</small></span><span class="ms">chevron_right</span></a>');
    const hb = box.querySelector(".hero2");
    if (hb) { hb.insertAdjacentHTML("afterend", '<div class="seasonrow" id="rSeason"><span class="ms">event</span><span class="tx"><span class="skel" style="display:block;height:16px;width:60%"></span></span></div>'); seasonRow(slug); }
    // LIVE-DATA (2026-11-03): new-snow totals right under the hero, the powder-alert button, lifts / webcams only with data
    if (hb) { hb.insertAdjacentHTML("afterend", '<div id="rFall"><div class="skel" style="height:132px;margin:0 0 8px"></div></div><div id="rElev"></div>'); snowfallRow(x); }
    // Stays card: see below (owner 2026-11-16 moved it up from under the 7-day strip, 114 loads vs 6 views; 2026-11-18
    // moved again to directly under the snow numbers). Partner label, consent rules (core.js stayConsent) and the Pro
    // switch (stayModule returns "" for Pro) are unchanged.
    const ra = box.querySelector(".acts3");
    // follow flow (owner 2026-11-09): big ★ Favourite + Powder alert right under the snow numbers
    if (hb) hb.insertAdjacentHTML("afterend", followResort(x) + (window.Follow && Follow.appCard ? Follow.appCard({ slug: x.slug, name: x.short || x.name, via: "resort" }) : ""));   // + "Get the app" card (owner 2026-11-12)
    // Stays card first under the snow numbers (2026-11-18, load-to-view): above Favourite / app card / snowfall row so
    // the map is in the half-open sheet on phones and the first screen on desktop; partner row right after it
    // rich pages: the partner map sits inside the rich block under the forecast (owner 2026-11-20), campaign
    // snowscope_resort_<slug>, check-in next weekend (19-26 Dec with ?stay=xmas), same consent / beacon rules
    // 2026-11-26 (Stay22: 12.7 % view-to-load): the rich-page map moves from under the forecast to the same first slot
    // under the snow numbers as every other resort; its campaign / next-weekend (or ?stay=xmas) dates are kept
    const rsb = richOn ? box.querySelector("[data-rstay]") : null;
    let rsHtml = "", rsDates = null;
    if (rsb) {
      const xmas = (() => { try { return new URLSearchParams(location.search).get("stay") === "xmas"; } catch { return false; } })();
      rsDates = xmas ? [rsb.dataset.xcin, rsb.dataset.xcout] : [rsb.dataset.cin, rsb.dataset.cout];
      rsHtml = stayModule(x.lat, x.lon, x.short, "resort", rsb.dataset.camp, !SS.S.noAds);
      if (hb) rsb.remove(); else { rsb.outerHTML = rsHtml; rsHtml = ""; }
    }
    if (hb) hb.insertAdjacentHTML("afterend", (richOn ? rsHtml : rsOn ? stayModule(x.lat, x.lon, x.short, "resort_stay", "snowscope_web_resort_stay", true) : stayModule(x.lat, x.lon, x.short, sVia)) + '<div data-ptrip data-where="panel" data-lat="' + x.lat + '" data-lon="' + x.lon + '" data-place="' + esc(x.short) + '"' + (st.stayDay ? ' data-day="' + st.stayDay + '"' : "") + "></div>");
    if (rsDates) {
      const d = box.querySelector("details.stays"), ci = d && d.querySelector("[data-cin]"), co = d && d.querySelector("[data-cout]");
      const [cin, cout] = rsDates;
      if (ci && cin && cin >= stayToday()) { ci.value = cin; if (co && cout > cin) co.value = cout; }
    }
    if (ra) ra.insertAdjacentHTML("afterend", '<div id="rLive"></div>');
    liveRows(x);
    jobsRow(x);
    resortMixCard(slug);
    const gs = box.querySelector("[data-gostays]");
    if (gs) gs.onclick = () => { const d = box.querySelector("details.stays"); if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); } };
    afterRender();
    daysChart(x, res);
    histChart(x); resortStrip(x);
    forecast(x);
  }
  // Ski jobs (docs/JOBS.md, owner 2026-11-13): "Jobs at this resort" when the employer feeds list open jobs here
  // (jobs/resorts.json = {resort slug: {n, key}}, written by the daily jobs run); nothing when there are none
  let jobsIdx = null;
  function jobsRow(x) {
    if (!jobsIdx) jobsIdx = SS.getJSON(BASE + "jobs/resorts.json").catch(() => ({}));
    jobsIdx.then((j) => {
      const e = j && j[x.slug], box = $("pbody"); if (!e || !e.n || st.slug !== x.slug || !box || box.querySelector("[data-jobsrow]")) return;
      const at = box.querySelector(".rowlink") || box.querySelector("#rLive"); if (!at) return;
      at.insertAdjacentHTML("afterend", '<a class="rowlink" data-jobsrow href="' + BASE + "jobs/" + encodeURIComponent(e.key) + '/"><span class="ms">work</span><span><b>' + esc(I18N.t("Jobs at this resort")) +
        "</b><small>" + esc(I18N.t("{a} open jobs: lifts, ski school, kitchens, hotels").replace("{a}", e.n)) + '</small></span><span class="ms">chevron_right</span></a>');
    });
  }
  // Snow quality (owner 2026-11-24, docs/SNOW_DENSITY.md): how light the new snow is, from the API `snow_density`
  // blocks (category code + kg/m³). Plain words only on screen (owner rule: no method / source wording).
  const DENS_LBL = { cold_smoke: "Cold smoke / very light powder", light: "Light powder", medium: "Medium / packable", heavy: "Heavy / wet", wet: "Wet, dense" };
  const DENS_COL = { cold_smoke: "#0C2C84", light: "var(--accent-ink)", medium: "var(--ink)", heavy: "var(--ink2)", wet: "var(--ink3)" };
  const densLbl = (c) => (c && DENS_LBL[c] ? I18N.t(DENS_LBL[c]) : "");
  function densCard(sd) {          // resort forecast card: next 3 days + next 7 days, at fall and a few days later
    if (!sd) return "";
    const row = (w, lab) => (w && w.category ? "<tr><th>" + esc(I18N.t(lab)) + '</th><td><b style="color:' + DENS_COL[w.category] + '">' + esc(densLbl(w.category)) + "</b><small> · " + w.density_at_fall_kg_m3 + " kg/m³</small></td><td><small>" +
      esc(I18N.tu("then {a} kg/m³", w.density_settled_kg_m3)) + "</small></td></tr>" : "");
    const a = row(sd.next_3d, "Next 3 days"), b = row(sd.next_7d, "Next 7 days");
    return '<div class="card dens" style="margin:0 0 10px"><div class="over">' + esc(I18N.t("Snow quality")) + "</div>" +
      (a || b ? '<table class="fc"><tbody>' + a + b + "</tbody></table>" : '<p class="none">' + esc(I18N.t("No new snow expected")) + "</p>") + "</div>";
  }
  // "Best powder" list (Powder tab): the region's resorts ranked by deep AND light new snow over the next 3 / 7 days
  let bestPwWin = 3;
  async function fillBestPowder() {
    const el = $("bestPw"); if (!el) return;
    const reg = el.dataset.region, win = bestPwWin;
    let j = null;
    try { j = await SS.api("/v1/powder/top?region=" + encodeURIComponent(reg) + "&window=" + win, { timeout: 15000 }); } catch { j = null; }
    const box = $("bestPw"); if (!box || box.dataset.region !== reg || win !== bestPwWin) return;
    const rows = (j && j.top) || [];
    const k = "next_" + win + "d";
    box.innerHTML = '<div class="sect">' + esc(I18N.t("Best powder")) + (NAMES[reg] ? " · " + esc(NAMES[reg]) : "") + "</div>" +
      '<div class="filters"><div class="seg2" role="group" aria-label="' + esc(I18N.t("Best powder")) + '">' + [[3, "Next 3 days"], [7, "Next 7 days"]].map(([w, l]) => '<button data-bpw="' + w + '" aria-pressed="' + (win === w) + '">' + esc(I18N.t(l)) + "</button>").join("") + "</div></div>" +
      (rows.length ? rows.map((x, i) => { const w = (x.snow_density || {})[k] || {};
        return '<a class="rrow pw" href="' + BASE + "resorts/" + encodeURIComponent(x.resort) + '.html" data-open="' + esc(x.resort) + '"><span class="rk' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</span><span class="nm"><b>' + esc(x.name) + "</b><small>" +
          esc(densLbl(w.category)) + (w.density_at_fall_kg_m3 != null ? " · " + w.density_at_fall_kg_m3 + " kg/m³" : "") + '</small></span><span class="val"><b style="color:' + newTier(w.new_cm || 0) + '">+' + cmS(w.new_cm || 0) + "</b></span></a>"; }).join("")
        : '<p class="none">' + esc(I18N.t(j ? "No new snow expected" : "Couldn't load the forecast.")) + "</p>") +
      (j && j.locked > 0 ? '<button type="button" class="rrow plock" data-pro-lock="ranking_full" data-src="bestpowder"><span class="ms f">lock</span>' + esc(I18N.tu("+{a} more resorts with Pro", j.locked)) + "</button>" : "");
    box.querySelectorAll("[data-bpw]").forEach((b) => { b.onclick = () => { bestPwWin = +b.dataset.bpw; fillBestPowder(); }; });
    box.querySelectorAll("[data-open]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); openResort(b.dataset.open); }; });
  }
  // "3D videos" card (Powder tab): the first demo cover from the static studio/demos.json, opens the 3D Studio page
  let demosLoad = null;
  function fillDemos() {
    const el = $("demos3d"); if (!el) return;
    if (!demosLoad) demosLoad = SS.getJSON(BASE + "studio/demos.json").catch(() => ({ demos: [] }));
    demosLoad.then((j) => {
      const e2 = $("demos3d"), d = (j.demos || [])[0]; if (!e2 || !d) return;
      e2.innerHTML = '<a class="card demo3d" href="' + BASE + 'studio.html"><img src="' + esc(BASE + d.cover_url) + '" alt="" loading="lazy"><span class="tx"><span class="over">3D videos</span><b>' + esc(d.title) + "</b><small>" +
        esc((d.subtitle || "").replace(/(\d+(?:\.\d+)?) ?cm\b/g, (m, v) => U.depth(+v))) + '</small><span class="lnk">See the 3D demos<span class="ms">chevron_right</span></span></span></a>';
    });
  }
  // Season row: the opening / closing dates with their source; when unknown or old, "Check opening dates" asks the
  // server to research them on the web (progress/data_requests.md, season research contract) and polls the job
  const fmtD = (iso) => (iso ? D(iso.slice(0, 10)).toLocaleDateString(LOC, { day: "numeric", month: "short", timeZone: "UTC" }) : "");
  // ---- new-snow totals (CONTRACT live data, /v1/resorts/{id}/snowfall): Base / Mid / Top x last | next 24 h, 48 h, 7 days,
  // big numbers, a dot when measured; no source names (owner rule)
  async function snowfallRow(x) {
    let sf = null;
    try { sf = await SS.api("/v1/resorts/" + encodeURIComponent(x.slug) + "/snowfall", { auth: false, timeout: 15000 }); } catch { sf = null; }
    const box = $("rFall"); if (!box || st.slug !== x.slug) return;
    const L = sf && sf.levels, lv = L ? ["base", "mid", "top"].filter((k) => L[k]) : [];
    if (!lv.length) { box.innerHTML = ""; return; }
    const NM = { base: "Base", mid: "Mid", top: "Top" };
    // DATAVIZ: each cell = the value + a bullet bar against the "big day" mark (charts.js fallCell)
    const fl = lockedFc();
    const cell0 = (q, k, mx) => { if (window.SSC) return SSC.fallCell(q && q.cm, k, mx, q && q.kind === "measured"); if (!q || q.cm == null) return "<td>–</td>"; const v = Math.round(q.cm); return "<td>" + (v >= 1 ? "<b>" + U.dep(v) + "</b>" : '<span class="z">0</span>') + (q.kind === "measured" ? '<i class="mdot" title="' + esc(I18N.t("measured")) + '"></i>' : "") + "</td>"; };
    const cell = cell0;
    // Pro split: the next 7 days are Pro (a locked row; the title is written without them)
    const Lt = fl ? Object.fromEntries(lv.map((l) => [l, { ...L[l], windows: { ...(L[l].windows || {}), next_7d: null } }])) : L;
    const rows = (pre) => [["24h", "24 h"], ["48h", "48 h"], ["7d", "7 days"]].map(([k, lab]) => { const mx = Math.max(0, ...lv.map((l) => ((L[l].windows && L[l].windows[pre + "_" + k]) || {}).cm || 0));
      if (fl && pre === "next" && k === "7d") return '<tr class="plk" data-pro-lock="forecast_plus" data-src="fall7" style="cursor:pointer"><th>' + esc(I18N.t(lab)) + '</th><td colspan="' + lv.length + '" class="plk"><span class="ms f">lock</span> ' + esc(I18N.t("See the 7-day forecast with Pro")) + "</td></tr>";
      return "<tr><th>" + esc(I18N.t(lab)) + "</th>" + lv.map((l) => cell(L[l].windows && L[l].windows[pre + "_" + k], k, mx)).join("") + "</tr>"; }).join("");
    const nextSum = lv.reduce((a, l) => a + ((L[l].windows && L[l].windows.next_7d && L[l].windows.next_7d.cm) || 0), 0), pastSum = lv.reduce((a, l) => a + ((L[l].windows && L[l].windows.past_7d && L[l].windows.past_7d.cm) || 0), 0);
    let mode = pastSum < 1 && nextSum >= 1 ? "next" : "past";
    const meas = lv.some((l) => L[l].windows && Object.values(L[l].windows).some((w) => w && w.kind === "measured"));
    const draw = () => {
      box.innerHTML = '<div class="card fall"><div class="fallh"><b>' + esc(I18N.t("New snow")) + ' <span class="unit">' + U.du() + '</span></b><div class="seg2" role="group" aria-label="' + esc(I18N.t("New snow")) + '"><button data-fm="past" aria-pressed="' + (mode === "past") + '">' + esc(I18N.t("Last days")) +
        '</button><button data-fm="next" aria-pressed="' + (mode === "next") + '">' + esc(I18N.t("Next days")) + "</button></div></div>" +
        (window.SSC ? '<p class="ssc-t falltt" data-noi18n>' + esc(SSC.fallTitle(mode === "next" ? Lt : L, lv, mode)) + "</p>" : "") +
        '<table class="falltb"><thead><tr><th></th>' + lv.map((l) => "<th>" + esc(I18N.t(NM[l])) + "<small>" + esc(U.elev(L[l].elev_m)) + "</small></th>").join("") + "</tr></thead><tbody>" + rows(mode) +
        '<tr class="dep"><th>' + esc(I18N.t("Snow depth")) + "</th>" + lv.map((l) => { const d = L[l].depth_cm && L[l].depth_cm.best; return "<td>" + (d == null ? "–" : U.dep(Math.round(d))) + (L[l].depth_cm && L[l].depth_cm.measured != null ? '<i class="mdot"></i>' : "") + "</td>"; }).join("") + "</tr></tbody></table>" +
        (meas ? '<p class="note"><i class="mdot"></i> ' + esc(I18N.t("measured")) + "</p>" : "") + "</div>";
      if (window.SSC) box.querySelector(".fall").insertAdjacentHTML("beforeend", '<div class="ssc-key" data-noi18n><span><em class="kbig"></em>' + esc(SSC.t("big day")) + " (" + esc(U.depth(20)) + ", 24 h)</span></div>");
      box.querySelectorAll("[data-fm]").forEach((b) => { b.onclick = () => { mode = b.dataset.fm; draw(); }; });
    };
    draw();
    resortElev(x, L, lv);
    // smart popup (b): big new snow beyond today +2 at this resort -> "Tignes gets 92 cm this week"
    if (fl && SS.proNudge) {
      const w = (k) => Math.max(0, ...lv.map((l) => ((L[l].windows && L[l].windows[k]) || {}).cm || 0));
      const wk = w("next_7d"), later = wk - w("next_48h");
      if (wk >= 30 && later >= 15) setTimeout(() => { if (st.slug === x.slug) SS.proNudge({ kind: "snow", name: x.short, cm: wk }); }, 6000);
    }
  }
  // DATAVIZ: snow depth by height at the resort (base / mid / top from our map, the local height line of the 500 m map
  // around the resort when the Pro point answers, measured stations nearby) -> charts.js elev
  async function resortElev(x, L, lv) {
    const box = $("rElev"); if (!box || !window.SSC) return;
    const NM = { base: "base", mid: "mid", top: "top" };
    const pts = lv.map((l) => ({ elev: L[l].elev_m, cm: L[l].depth_cm && L[l].depth_cm.model != null ? L[l].depth_cm.model : L[l].depth_cm && L[l].depth_cm.best, kind: NM[l] }));
    let fit = null;
    try {
      const fine = DATA.regions.some((r) => r.code === x.dom && r.fine);
      if (fine) { const p = await SS.api("/v1/g500/point?lat=" + x.lat + "&lon=" + x.lon, { timeout: 12000 }); const f = p && p.pixel_range && p.pixel_range.fit; if (f && f.b_cm_per_100m != null && f.snowline_m != null) fit = { b: f.b_cm_per_100m, snowline: f.snowline_m }; }
    } catch { fit = null; }
    if (!$("rElev") || st.slug !== x.slug) return;
    const E = SSC.elev({ box, fit, pts, stations: nearStations(x.lat, x.lon, 15, lv.flatMap((l) => (L[l].stations || []).map((q) => ({ name: q.name, elev: q.elev_m, cm: q.depth_cm })))) });
    box.innerHTML = E ? E.html : "";
    SSC.bind(box);
  }
  // measured stations within km (fresh, with a height), the API's own stations first, max 4
  function nearStations(lat, lon, km, first) {
    const out = (first || []).filter((q) => q.elev != null && q.cm != null), seen = new Set(out.map((q) => q.name));
    if (st.stations) {
      const fresh = Date.now() - 36 * 3600e3;
      st.stations.rows.map((r) => [r, kmLL(lat, lon, r[0], r[1])]).filter(([r, d]) => d <= km && r[3] && r[4] != null && Date.parse(r[5]) >= fresh).sort((a, b) => a[1] - b[1])
        .forEach(([r]) => { if (!seen.has(r[2])) { seen.add(r[2]); out.push({ name: r[2], elev: r[3], cm: r[4] }); } });
    }
    return out.slice(0, 4);
  }
  // lifts / webcams: rows only when there is something to show (CONTRACT live data 2 + 3)
  async function liveRows(x) {
    const [lf, wc] = await Promise.all([
      SS.api("/v1/resorts/" + encodeURIComponent(x.slug) + "/lifts", { auth: false, timeout: 12000 }).catch(() => null),
      SS.api("/v1/resorts/" + encodeURIComponent(x.slug) + "/webcams", { auth: false, timeout: 12000 }).catch(() => null)]);
    const box = $("rLive"); if (!box || st.slug !== x.slug) return;
    let h = "";
    if (lf && lf.available && lf.total) h += '<div class="rowlink static"><span class="ms">cable_car</span><span><b>' + esc(I18N.tu("{a} / {b} lifts open", lf.open, lf.total)) + "</b>" +
      "</span></div>";
    else if (lf && lf.status_url) h += '<a class="rowlink" target="_blank" rel="noopener" href="' + esc(lf.status_url) + '"><span class="ms">cable_car</span><span><b>' + (lf.total_mapped ? esc(I18N.tu("{a} lifts", lf.total_mapped)) : esc(I18N.t("Lifts"))) +
      "</b><small>" + esc(I18N.t("Lift status on the resort's site")) + '</small></span><span class="ms">open_in_new</span></a>';
    if (wc && wc.available && wc.webcams && wc.webcams.length) {
      const A = wc.attribution || {}, lk = A.links || {};
      h += '<div class="sect">' + esc(I18N.t("Webcams")) + '</div><div class="cams">' + wc.webcams.slice(0, 6).map((c) => '<a class="cam" target="_blank" rel="noopener" href="' + esc(c.link || "#") + '"><img src="' + esc(c.thumb_url || c.image_url) + '" alt="' + esc(c.title || "") + '" loading="lazy"><span>' + esc(c.title || "") + (c.elev_m ? " · " + esc(U.elev(c.elev_m)) : "") + "</span></a>").join("") + "</div>" +
        (A.text ? '<p class="camattr">' + (lk.windy ? '<a href="' + esc(lk.windy) + '" target="_blank" rel="noopener">' + esc(A.text) + "</a>" : esc(A.text)) + (A.add_text ? " - " + (lk.add ? '<a href="' + esc(lk.add) + '" target="_blank" rel="noopener">' + esc(A.add_text) + "</a>" : esc(A.add_text)) : "") + "</p>" : "");
    }
    box.innerHTML = h;
  }
  // ---- powder alert sign-up (CONTRACT powder alert): e-mail + threshold + storm, POST subscribe, double opt-in
  function alertSheet(slug) {
    const x = BY[slug]; if (!x) return;
    const us = U.us(), TH = [10, 20, 30];
    const m = SS.modal(SS.head(esc(I18N.t("Get a powder alert"))) + '<p class="none" style="margin:0 0 8px">' + esc(I18N.tu("An e-mail when {a} gets fresh snow overnight.", x.short)) + "</p>" +
      '<label class="field"><span>' + esc(I18N.t("E-mail")) + '</span><input type="email" data-ae autocomplete="email" required></label>' +
      '<div class="over" style="margin:10px 0 6px">' + esc(I18N.t("Tell me from")) + '</div><div class="seg2" role="group" data-at>' + TH.map((t, i) => '<button data-t="' + t + '" aria-pressed="' + (i === 0) + '">' + (us ? [4, 8, 12][i] + " in" : t + " cm") + "</button>").join("") + "</div>" +
      '<label class="chk"><input type="checkbox" data-as checked> ' + esc(I18N.t("Also tell me when a big storm is coming")) + "</label>" +
      '<button class="btn ink full" data-ago style="margin-top:12px">' + esc(I18N.t("Get alerts")) + '</button><p class="msg" data-amsg hidden></p>' +
      '<p class="note" style="margin-top:10px">' + esc(I18N.t("We'll e-mail you only about these resorts. You can unsubscribe in one click. We keep your e-mail address and choices only for this.")) + "</p>");
    const el = m.el;
    el.querySelectorAll("[data-t]").forEach((b) => { b.onclick = () => el.querySelectorAll("[data-t]").forEach((q) => q.setAttribute("aria-pressed", q === b)); });
    el.querySelector("[data-ago]").onclick = async () => {
      const em = el.querySelector("[data-ae]").value.trim(), msg = el.querySelector("[data-amsg]"), btn = el.querySelector("[data-ago]");
      const say = (t, cls) => { msg.hidden = false; msg.className = "msg" + (cls ? " " + cls : ""); msg.textContent = t; };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { say(I18N.t("Please enter a valid e-mail address."), "err"); return; }
      const th = +(el.querySelector('[data-t][aria-pressed="true"]') || {}).dataset.t || 10;
      const payload = {
        email: em, resorts: [slug], threshold: th, storm: !!el.querySelector("[data-as]").checked,
        lang: ["fr", "de", "it", "es"].includes(I18N.lang) ? I18N.lang : "en", units: us ? "imperial" : "metric",
      };
      btn.disabled = true;
      try {
        const apiBase = (SS.S && SS.S.api) || "https://api.snowscope.app";
        const ctl = new AbortController();
        const tm = setTimeout(() => ctl.abort(), 15000);
        let r;
        try {
          const resp = await fetch(apiBase + "/v1/alerts/powder/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: ctl.signal,
          });
          if (!resp.ok) { const e = new Error("HTTP " + resp.status); e.status = resp.status; throw e; }
          r = await resp.json();
        } finally { clearTimeout(tm); }
        say(r && r.status === "active" ? I18N.t("Done - alerts updated.") : I18N.t("Check your inbox to confirm."), "ok");
        SS.hit("/alert/powder/subscribe", "web");
      } catch (e) {
        if (e.status === 402 && SS.proSell) { m.close(); SS.proSell("alerts_plus", { src: "alerts" }); return; }   // Pro split
        say(e.status === 429 ? I18N.t("Please try again later.") : e.status === 422 ? I18N.t("Please enter a valid e-mail address.") : I18N.t("Couldn't sign you up right now. Please try again later."), "err");
      } finally { btn.disabled = false; }
    };
  }
  async function seasonRow(slug) {
    const el = $("rSeason"); if (!el) return;
    let sz = null;
    try { sz = await SS.api("/v1/resorts/" + encodeURIComponent(slug) + "/season", { auth: false, timeout: 12000 }); } catch { sz = null; }
    if (!$("rSeason") || st.slug !== slug) return;
    const a = sz && sz.announced, on = !(SS.S.cfg && SS.S.cfg.season_research_enabled === false);
    const stale = !a || !a.retrieved || (Date.now() - Date.parse(a.retrieved)) > 45 * 864e5;
    const src = (u, n) => (u ? ' <a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(n || new URL(u).hostname) + "</a>" : "");
    const tx = !sz ? '<b>Season dates</b><small>Not available right now.</small>'
      : '<b>' + esc(sz.label || "Season dates not published yet") + "</b><small>" +
        (a && (a.opening || a.closing) ? esc([a.opening ? I18N.t("Opens") + " " + fmtD(a.opening) : "", a.closing ? I18N.t("closes") + " " + fmtD(a.closing) : ""].filter(Boolean).join(" · ")) + " · " : "") +
        (a ? esc(I18N.t("Source")) + ":" + src(a.source_url, a.source_name) + (a.retrieved ? " · " + esc(I18N.tu("checked {a}", fmtD(a.retrieved))) : "") : esc(I18N.t("No dates found yet."))) + "</small>";
    el.innerHTML = '<span class="ms">event</span><span class="tx">' + tx + "</span>" + (on && sz && (sz.state === "unknown" || stale) ? '<button class="btn tonal sm" data-research>Check opening dates</button>' : "");
    const btn = el.querySelector("[data-research]");
    if (btn) btn.onclick = () => research(slug, el);
  }
  async function research(slug, el) {
    const out = (m) => { const t = el.querySelector(".tx small"); if (t) t.textContent = m; };
    const btn = el.querySelector("[data-research]"); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="ms spin">progress_activity</span>Checking…'; }
    let r = null, t0 = Date.now();
    try {
      r = await SS.api("/v1/season/research?slug=" + encodeURIComponent(slug), { auth: false, timeout: 20000 });
      if (r && r.status === "sign_in_required") {
        if (!SS.S || !SS.S.user) {
          out(r.message || I18N.t("Sign in to check live opening dates."));
          if (btn) { btn.disabled = false; btn.textContent = I18N.t("Sign in"); }
          if (SS.signInModal) SS.signInModal("in");
          return;
        }
        r = await SS.api("/v1/season/research", { method: "POST", body: JSON.stringify({ slug }), headers: { "Content-Type": "application/json" }, timeout: 20000 });
      }
      while (r && (r.status === "queued" || r.status === "running") && Date.now() - t0 < 150000) {
        out(r.message || I18N.t("Looking this up on the web, this takes about half a minute."));
        await new Promise((ok) => setTimeout(ok, Math.max(3, r.poll_after_s || 5) * 1000));
        if (!$("rSeason") || st.slug !== slug) return;
        r = await SS.api("/v1/season/research/" + encodeURIComponent(r.job_id), { auth: false, timeout: 20000 });
      }
    } catch { r = null; }
    if (!$("rSeason") || st.slug !== slug) return;
    const x = r && r.resorts && r.resorts[0];
    if (r && r.status === "done" && x) {
      el.querySelector(".tx").innerHTML = "<b>" + esc(x.label || r.message || "") + "</b><small>" +
        (x.quote ? "“" + esc(x.quote) + "” · " : "") + (x.source_url ? '<a href="' + esc(x.source_url) + '" target="_blank" rel="noopener">' + esc(x.source_name || new URL(x.source_url).hostname) + "</a> · " : "") +
        esc(I18N.tu("checked {a}", fmtD(x.checked_utc || new Date().toISOString()))) + "</small>";
      if (btn) btn.remove();
    } else {
      out((r && r.message) || I18N.t("We could not check the dates right now, try again later."));
      if (btn) { btn.disabled = false; btn.textContent = I18N.t("Try again"); }
    }
  }
  function svgBars(days, todayD, locked) {
    const W = 360, H = 150, n = days.length, bw = W / n, max = Math.max(20, ...days.map((d) => d.dep || 0)) * 1.15;
    let s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Snow depth per day">';
    days.forEach((d, i) => {
      const x = i * bw, h = d.dep ? (d.dep / max) * (H - 46) : 0, today = d.date === todayD;
      const col = d.date > todayD ? "var(--accent-tint)" : "var(--accent)";
      s += '<rect x="' + (x + bw * 0.18) + '" y="' + (H - 30 - h) + '" width="' + bw * 0.64 + '" height="' + Math.max(h, 1) + '" rx="3" fill="' + (today ? "var(--ink)" : col) + '"' + (d.date > todayD ? ' stroke="var(--accent)" stroke-width="1"' : "") + "/>";
      if (d.dep != null) s += '<text class="lbl" x="' + (x + bw / 2) + '" y="' + (H - 34 - h) + '" text-anchor="middle">' + U.dep(d.dep) + "</text>";
      if (d.nw >= 1) s += '<text x="' + (x + bw / 2) + '" y="' + 12 + '" text-anchor="middle" style="fill:var(--accent-ink);font-weight:650">+' + U.dep(d.nw) + "</text>";
      s += '<text x="' + (x + bw / 2) + '" y="' + (H - 16) + '" text-anchor="middle">' + (today ? "Today" : wd(d.date)) + '</text><text x="' + (x + bw / 2) + '" y="' + (H - 3) + '" text-anchor="middle">' + dnum(d.date) + "</text>";
    });
    return s + "</svg>" + '<div class="keyrow"><span><i style="background:var(--accent)"></i>past</span><span><i style="background:var(--accent-tint);outline:1px solid var(--accent)"></i>forecast</span><span style="color:var(--accent-ink)">+N new snow</span></div>' + (locked || "");
  }
  async function daysChart(x, res) {
    const box = $("rDays");
    const stat = res.dates.map((d, i) => ({ date: d, dep: (x.snow[i] || [])[0], nw: (x.snow[i] || [])[1] }));
    const lock = '<div class="prolock" style="margin-top:10px"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>15 days at ' + esc(x.short) + "</b><br>The past week and the week ahead.</p><button class=\"btn ink\" data-up>See 15 days</button></div>";
    if (lockedFc()) {                // Pro split: today -2 .. +2, then a locked card
      box.innerHTML = svgBars(stat.filter((d) => !lockedDay(d.date)), DATA.today, '<div class="prolock" style="margin-top:10px" data-pro-lock="forecast_plus" data-src="days15"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>' +
        esc(I18N.t("See the 7-day forecast with Pro")) + "</b><br>" + esc(I18N.t("The past week and the week ahead.")) + '</p><button class="btn ink" type="button">' + esc(I18N.t("See 15 days")) + "</button></div>");
      return;
    }
    if (!st.pro) { box.innerHTML = svgBars(stat, DATA.today, lock); box.querySelector("[data-up]").onclick = () => SS.upsell("15 days of snow at " + x.short + " are in Pro"); return; }
    box.innerHTML = svgBars(stat, DATA.today);
    try {
      const fine = DATA.regions.some((r) => r.code === x.dom && r.fine);
      const p = await SS.api((fine ? "/v1/g500/point" : "/v1/grid/point") + "?lat=" + x.lat + "&lon=" + x.lon);
      const days = (p.days || []).filter((d) => d.date >= addDays(DATA.today, -7) && d.date <= addDays(DATA.today, 7)).map((d) => ({ date: d.date, dep: d.depth_cm == null ? null : Math.round(d.depth_cm), nw: Math.round(d.new_cm || 0) }));
      if (days.length > stat.length && st.slug === x.slug) box.innerHTML = svgBars(days, DATA.today);
    } catch { /* keep the free days */ }
  }
  async function resortStrip(x) {     // the winter strip for the resort point (free /v1/history/point), same component as a point
    const box = $("rStrip"); if (!box || !SS.S.api) return;
    if (lockedHist()) { box.innerHTML = ""; return; }     // apps (Pro split): the season chart card carries the lock
    let h = null;
    // one "today" on the resort page (polish 0.9.34): the rank bars use the resort history's height (mid-mountain,
    // the season chart's /v1/history/resort and snow/hist elevation) and that history's depth today, not the 500 m pixel
    const mid = x.base_m && x.top_m ? (x.base_m + x.top_m) / 2 : null;
    try { h = await histPoint(x.lat, x.lon, false, mid); } catch {
      if ($("rStrip") && st.slug === x.slug) {
        $("rStrip").innerHTML = '<p class="none">' + esc(I18N.t("Couldn't load past winters.")) + ' <button class="linkbtn" data-hretry><span class="ms" style="font-size:18px;vertical-align:-4px">refresh</span>' + esc(I18N.t("Retry")) + "</button></p>";
        $("rStrip").querySelector("[data-hretry]").onclick = () => { $("rStrip").innerHTML = '<div class="skel" style="height:118px"></div>'; resortStrip(x); };
      }
      return;
    }
    const cp = h && h.compare && h.compare.today ? h.compare : null;
    if (!$("rStrip") || st.slug !== x.slug) return;
    const t0 = mid != null ? ((h && h.current) || []).find((q) => q.date === DATA.today && q.depth_cm != null) : null;
    const strip = cp ? winterStrip(cp, false, t0 ? t0.depth_cm : null) : "";
    if (!strip) { $("rStrip").innerHTML = ""; return; }
    resElev(x, h && h.elev_m != null ? h.elev_m : mid);
    $("rStrip").innerHTML = strip + '<details class="wsmore"><summary>' + esc(I18N.t("More")) + "</summary>" + winterMore(h, cp, true) + "</details>";
    bindStrip($("rStrip"));
  }
  // the height the past-winters section is for, in plain words, once above the rank bars and the season chart
  function resElev(x, e) {
    const el = $("rHElev");
    if (el && e != null && st.slug === x.slug) { el.textContent = I18N.tu("At mid-mountain ({a}): this season and past winters", U.elev(Math.round(e / 10) * 10)); el.hidden = false; }
  }
  async function histChart(x) {
    const box = $("rHist");
    if (box && lockedHist()) {       // Pro split: season vs past winters is Pro in the apps (website: free)
      box.innerHTML = proCard("history", "hist", "Is this a good winter?", "This season against past winters, and the best weeks to go.", "See past winters");
      return;
    }
    let h = null;
    if (x.h) { try { h = await SS.getJSON(BASE + "snow/hist/" + encodeURIComponent(x.slug) + ".json?v=" + DATA.digest); } catch { h = null; } }
    if (!h && st.pro) {
      try {
        const v = await SS.api("/v1/history/resort/" + encodeURIComponent(x.slug));
        const c = v.climatology, keep = c.mmdd.map((m, i) => [m, i]).filter(([m]) => m >= "10-01" || m <= "05-31");
        h = { mmdd: keep.map(([m]) => m), p10: keep.map(([, i]) => c.p10[i]), p50: keep.map(([, i]) => c.p50[i]), p90: keep.map(([, i]) => c.p90[i]),
          p25: c.p25 && keep.map(([, i]) => c.p25[i]), p75: c.p75 && keep.map(([, i]) => c.p75[i]), snow_days_pct: c.snow_days_pct && keep.map(([, i]) => c.snow_days_pct[i]),
          wet_p25: c.wet_p25 && keep.map(([, i]) => c.wet_p25[i]), wet_p75: c.wet_p75 && keep.map(([, i]) => c.wet_p75[i]), typical_when_snowy_cm: c.typical_when_snowy_cm && keep.map(([, i]) => c.typical_when_snowy_cm[i]), wet_max: c.wet_max && keep.map(([, i]) => c.wet_max[i]),
          elev_m: v.elev_m, current: v.current.map((q) => [q.date, q.depth_cm]), best_weeks: v.best_weeks.slice(0, 3).map((w) => w.week) };
      } catch (e) { box.innerHTML = '<p class="msg">' + (e.down ? esc(I18N.t("Couldn't load past winters.")) : "No past winters for this resort yet.") + "</p>"; return; }
    }
    if (!h) {
      box.innerHTML = '<div class="prolock"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>Is this a good winter?</b><br>This season against the last 34 winters, and the best weeks to go.</p><button class="btn ink" data-up>See past winters</button></div>';
      box.querySelector("[data-up]").onclick = () => SS.upsell("Past winters at " + x.short + " are in Pro");
      return;
    }
    const n = h.mmdd.length, idx = Object.fromEntries(h.mmdd.map((m, i) => [m, i]));
    const sy = +DATA.today.slice(0, 4) - (+DATA.today.slice(5, 7) >= 8 ? 0 : 1), start = sy + "-10-01", end = (sy + 1) + "-05-31";
    // this season only (the cached history can still hold last winter's days: they were drawn on top of this one)
    const cur = h.current.filter(([d, v]) => v != null && d >= start && d <= DATA.today && idx[d.slice(5)] != null).map(([d, v]) => [idx[d.slice(5)], v, d]);
    const ser = h.current.filter(([d, v]) => v != null && d >= start && d <= end).map(([d, v]) => ({ d, v, fc: d > DATA.today }));
    const g = (key, d) => (h[key] && idx[d.slice(5)] != null ? h[key][idx[d.slice(5)]] : null);
    const SC = window.SSC && $("rHist") ? SSC.season({ box, start, end, today: DATA.today, series: ser, clim: g }) : null;
    if (h.elev_m != null) resElev(x, h.elev_m);
    const last = cur[cur.length - 1];
    let verdict = "";
    const lf = last && h.snow_days_pct ? h.snow_days_pct[last[0]] : null;
    if (last && lf != null && lf < EPI && h.typical_when_snowy_cm && h.typical_when_snowy_cm[last[0]] != null) {
      verdict = (last[1] < 1 ? I18N.t("No snow today.") : I18N.tu("Today: {a}.", U.depth(last[1]))) + " " + I18N.tu("Snow on this date in {a} % of past winters.", lf) + " " +
        I18N.tu("When there is snow, usually about {a} (up to {b}).", U.depth(h.typical_when_snowy_cm[last[0]]), U.depth(h.wet_max && h.wet_max[last[0]] != null ? h.wet_max[last[0]] : h.typical_when_snowy_cm[last[0]]));
    } else if (last && h.p50[last[0]] != null) {
      const p50 = h.p50[last[0]], p10 = h.p10[last[0]], p90 = h.p90[last[0]];
      verdict = last[1] > p90 ? "Much more snow than usual for this time of year." : last[1] > p50 * 1.2 + 2 ? "More snow than usual for this time of year."
        : last[1] < p10 ? "Much less snow than usual for this time of year." : last[1] < p50 * 0.8 - 2 ? "Less snow than usual for this time of year." : "About as much snow as usual for this time of year.";
    }
    const epiV = last && lf != null && lf < EPI;
    box.innerHTML = (SC ? SC.html : "") + (epiV && verdict ? '<p class="note">' + esc(verdict) + "</p>" : "") +
      (h.best_weeks && h.best_weeks.length ? '<p style="margin:10px 0 0;font-size:14px"><span class="ms" style="font-size:18px;color:var(--accent)">event</span> Usually the best time to go: <b>' + seasonBest(h.best_weeks) + "</b></p>" : "");
    if (window.SSC) SSC.bind(box);
  }
  async function forecast(x) {
    const box = $("rFc");
    if (box && lockedFc()) {         // Pro split: the 7-day meteogram card is Pro (blurred placeholder, no API call)
      const fake = '<table class="fc"><tbody>' + [0, 1, 2, 3, 4].map((i) => "<tr><td>" + wd(addDays(DATA.today, i + 3)) + "</td><td>" + U.depth([12, 4, 0, 25, 8][i]) + "</td><td>-6° / 1°</td><td>" + U.wind(20) + "</td></tr>").join("") + "</tbody></table>";
      box.innerHTML = proCard("forecast_plus", "fc7", "See the 7-day forecast with Pro", "New snow, temperature and wind for each day.", "See 7 days", fake);
      return;
    }
    if (!st.pro) {
      box.innerHTML = '<div class="prolock"><span class="pro"><span class="ms f">lock</span>PRO</span><p><b>7 more days at ' + esc(x.short) + "</b><br>New snow, temperature and wind for each day.</p><button class=\"btn ink\" data-up>See 7 days</button></div>";
      box.querySelector("[data-up]").onclick = () => SS.upsell("The 7-day forecast for " + x.short + " is in Pro");
      return;
    }
    box.innerHTML = '<p class="none">Loading…</p>';
    try {
      const rep = await SS.api("/v1/resorts/" + encodeURIComponent(x.slug) + "/report");
      const m = (q) => (q && q.median != null ? q.median : null);
      const WK = window.SSC && (rep.outlook || []).length >= 3 ? SSC.week({ box, days: rep.outlook.map((d) => ({ date: d.date, sn: d.snowfall_cm, fl: d.freezing_level_max_m })),
        base: x.base_m, top: x.top_m, mid: x.base_m && x.top_m ? Math.round((x.base_m + x.top_m) / 2 / 10) * 10 : null }) : null;
      box.innerHTML = (WK ? WK.html : "") + densCard(rep.snow_density) + (rep.powder_score ? '<p style="margin:0 0 8px">Powder score today: <b>' + (Math.round(rep.powder_score.score * 10) / 10) + " / 10</b></p>" : "") +
        '<table class="fc"><thead><tr><th>Day</th><th>New snow</th><th>Low / high</th><th>Wind</th></tr></thead><tbody>' +
        (rep.outlook || []).map((d) => "<tr><td>" + wd(d.date) + " " + dnum(d.date) + "</td><td>" + (m(d.snowfall_cm) >= 1 ? U.depth(Math.round(m(d.snowfall_cm))) + "" : "–") + "</td><td>" +
          (m(d.temp_min_c) != null ? U.tv(m(d.temp_min_c)) + "° / " + U.tv(m(d.temp_max_c)) + "°" : "–") + "</td><td>" + (m(d.wind_max_kmh) != null ? U.wind(m(d.wind_max_kmh)) : "–") + "</td></tr>").join("") + "</tbody></table>" +
        (rep.bulletin && rep.bulletin.url ? '<p style="margin:8px 0 0;font-size:13.5px"><a target="_blank" rel="noopener" href="' + esc(rep.bulletin.url) + '">Official avalanche bulletin · ' + esc(rep.bulletin.provider || "") + "</a></p>" : "");
      if (window.SSC) SSC.bind(box);
    } catch (e) { box.innerHTML = '<p class="msg">' + (e.status === 422 ? "No forecast for this resort yet." : esc(I18N.t("Couldn't load the forecast."))) + "</p>"; }
  }
  // ------------------------------------------------------------------ boot (runs after every helper is defined)
  async function main() {
  const started = SS.start();
  try { DATA = await SS.getJSON(BASE + "snow/data.json?v=" + Math.floor(Date.now() / 3e5)); }
  catch { toast("Today's snow could not be loaded. Try again in a minute.", 8000); return; }
  // "Today" is the visitor's real date, not the date of the last published run (owner 2026-11-03: before the morning run
  // the site said "Today 2" on the 3rd). The published days hold the next days as forecast, so today's values are there;
  // days before today read as analysis, today and later as forecast. A run older than yesterday -> "Updating…" chip.
  DATA.runDay = DATA.today;
  { const real = localToday(); if (DATA.dates.includes(real)) DATA.today = real; DATA.stale = !!DATA.run && DATA.run < addDays(real, -1); }
  RES = SS.resorts().then((r) => { BY = Object.fromEntries(r.rows.map((x) => [x.slug, x])); RDATES = r.dates; return r; });
  st.day = DATA.dates.includes(DATA.today) ? DATA.today : DATA.dates[DATA.dates.length - 1];
  const dq = new URLSearchParams(location.search).get("d");
  if (dq && DATA.dates.includes(dq)) st.day = dq;
  started.then(() => { if (lockedDay(st.day)) { st.day = DATA.today; drawDays(); if (ready) renderMain(); } });
  // powder-alert deep links (?d=<storm day>, MONETIZATION): the Stays card checks in on that day even beyond the map days
  if (dq && /^\d{4}-\d{2}-\d{2}$/.test(dq) && dq >= DATA.today && dq <= addDays(DATA.today, 30)) st.stayDay = dq;
  st.region = homeRegion();
  st.ski.region = st.region;
  initialSlug = document.body.dataset.slug || null;
  window.SSApp = { open: (slug) => openResort(slug),
    // header search, a town (snow/places.json): fly there and open the point forecast under the town's name
    point: (lat, lon, name) => { if (map) map.flyTo({ center: [lon, lat], zoom: 10 }); openPoint({ lat, lon, name }); } };
  // bridge for the expert chrome (expert.js: layer rail, timeline scrub, hour steps, meteogram, keyboard, theme)
  window.SSApp.x = { st, data: () => DATA, map: () => map, setMain, setDay, toggleOver, overOn, layersSheet, play, isPlaying: () => !!playT, scrub, settle, radarFrame,
    isStatic, dayLocked, proLive, addDays, wd, dnum, longDay, D, fmt, toast, codeAt, regionAt, decDepth, renderMain, drawLegend, openPoint, closePoint, openPiste, pointBlend,
    has: (id) => id === "stn" ? typeof drawStations === "function" : id === "s30" ? s30Enabled() : true, LOC, DEPTH, NEW, rampAt };
  drawRegions(); drawDays(); drawLegend(); setupSheet(); setupTabs();
  if (window.SSX) SSX.init(window.SSApp.x);
  $("layersBtn").onclick = layersSheet;
  $("btn3d").onclick = () => { st.terrain = !st.terrain; store.set("ss_terrain", st.terrain); $("btn3d").setAttribute("aria-pressed", st.terrain); applyTerrain(); };
  $("btn3d").setAttribute("aria-pressed", st.terrain);
  $("play").onclick = play;
  // resort pages (/resorts/<slug>.html): the map STARTS on the resort (owner 2026-11-09: Chamonix first showed the
  // visitor's home range, Morocco, for ~2.5 s until the "load" event jumped). Resort row, else the page's JSON-LD geo.
  let startLL = null;
  if (initialSlug) {
    st.slug = initialSlug; await RES.catch(() => null);
    const x = BY[initialSlug];
    if (x) startLL = { lat: x.lat, lng: x.lon };
    else { try { const g = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent).geo; if (g && isFinite(g.latitude)) startLL = { lat: +g.latitude, lng: +g.longitude }; } catch { /* no geo */ } }
    const rr = startLL && regionAt(startLL);
    if (rr && rr.code !== st.region) { st.region = rr.code; st.ski.region = rr.code; drawRegions(); }
    // a resort page opened from a post / a search on a phone: show the resort's numbers, not only the map
    if (innerWidth <= 760) setSheet("half");
  }
  renderPanel();
  window.addEventListener("ss:favs", () => { if (!st.slug && !st.point && !st.piste && (st.tab || "map") === "map") renderPanel(); });
  // Facebook / Instagram / old Android web views without WebGL (or a blocked map script): no map, but the page keeps
  // working (panel full height, tabs, resort pages, back button) instead of stopping here with an error
  const glOk = (() => { try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl"))); } catch { return false; } })();
  try { if (!glOk) throw new Error("no webgl"); ML = await SS.mapLib(); LIB = ML.lib; }
  catch {
    document.body.classList.add("nomap"); setSheet("full");
    await started; SS.onChange(onAccount); onAccount(SS.S);
    window.addEventListener("popstate", (e) => { const s = (e.state && e.state.slug) || null; if (s) openResort(s, { push: false }); else { st.slug = null; renderPanel(); } });
    return;
  }
  const R0 = DATA.regions.find((r) => r.code === st.region) || DATA.regions[0];
  const hash = /^#@(-?[\d.]+),(-?[\d.]+),([\d.]+)$/.exec(location.hash);
  // first paint already framed on the snow (no z5 overview that waits for the "load" event before jumping)
  const plain = !hash && !initialSlug && !new URLSearchParams(location.search).get("p") && !new URLSearchParams(location.search).get("r");
  if (plain) await Promise.race([RES.catch(() => null), new Promise((ok) => setTimeout(ok, 2500))]);
  const b0 = plain ? snowBounds(R0) : null;
  try { map = mkMap(); } catch {
    map = null; document.body.classList.add("nomap"); setSheet("full");
    await started; SS.onChange(onAccount); onAccount(SS.S);
    window.addEventListener("popstate", (e) => { const s = (e.state && e.state.slug) || null; if (s) openResort(s, { push: false }); else { st.slug = null; renderPanel(); } });
    return;
  }
  function mkMap() { if (LIB.addProtocol) try { LIB.addProtocol("sspic", picTile); } catch { /* already there */ } return new LIB.Map({ container: "map", style: styleUrl(), center: startLL ? [startLL.lng, startLL.lat] : R0.center, zoom: startLL ? 10 : 5, minZoom: 2, attributionControl: { compact: true },
    ...(b0 ? { bounds: b0, fitBoundsOptions: { padding: startPad(), maxZoom: 8.2 } } : {}),
    transformRequest: (url) => SS.transformRequest(url), preserveDrawingBuffer: true, maxPitch: 75, dragRotate: true, pitchWithRotate: true }); }
  window.SSApp.map = map;
  zoomControls();   // own + / − / north / locate stack (owner 2026-11-02 "zoom in / zoom out, add them"), replaces the small MapLibre control
  map.on("style.load", onStyle);
  map.on("load", () => {
    const r = initialSlug && BY[initialSlug];
    const pq = /^(-?[\d.]+),(-?[\d.]+)$/.exec(new URLSearchParams(location.search).get("p") || "");
    if (pq) { map.jumpTo({ center: [+pq[2], +pq[1]], zoom: 9 }); openPoint({ lat: +pq[1], lon: +pq[2], name: (new URLSearchParams(location.search).get("n") || "").slice(0, 80) }, { quiet: true }); }
    const rq = new URLSearchParams(location.search).get("r");
    const rll = rq && /^(-?[\d.]+),(-?[\d.]+)$/.exec(rq);
    if (rq && BY[rq] && !r) openResort(rq, { push: false });
    else if (rll) { map.jumpTo({ center: [+rll[2], +rll[1]], zoom: 8.5 }); setMain("powder"); }
    if (r || startLL) { if (r) map.jumpTo({ center: [r.lon, r.lat], zoom: 10 }); }
    else if (hash) map.jumpTo({ center: [+hash[2], +hash[1]], zoom: +hash[3] });
    else if (!new URLSearchParams(location.search).get("p") && !new URLSearchParams(location.search).get("r")) RES.finally(() => { flyRegion(st.region, true); nearMe(); });   // framed on the snowy resorts, then the visitor's own range
    map.on("click", onClick);
    map.on("error", (e) => {      // tiles refused (not signed in on a Pro-only server): the static map stays, chip off
      if (e && e.sourceId && String(e.sourceId).startsWith("m_s30_") && !st.s30fail && e.error && [401, 402, 403].includes(e.error.status)) { st.s30fail = true; removeS30(); chip30(); }
    });
    map.on("sourcedata", (e) => { if (e && e.sourceId && String(e.sourceId).startsWith("m_s30_") && e.isSourceLoaded && map.getSource(e.sourceId)) { st.s30loaded = true; chip30(); } });
    map.on("zoom", chip30);
    map.on("moveend", () => {
      if (SS.S.scope && SS.proHere(map.getCenter()) !== st.pro) onAccount(SS.S);   // regional Pro: entered / left the Atlas
      chip30();
      if (!st.slug && !regionMove) history.replaceState(history.state, "", location.pathname + location.search + "#@" + map.getCenter().lat.toFixed(3) + "," + map.getCenter().lng.toFixed(3) + "," + map.getZoom().toFixed(1));
      if (!regionMove) syncRegion();
      regionMove = false;
      if (st.over.pistes) loadPistes();
      drawStays();
      refreshStations();
      loadFine();
    });
    map.once("idle", () => drawStays());   // the start view was set before the moveend listener: show the stay chip now
    syncRegion();                      // same: a shared link / hash straight into another region
    refreshStations();                 // the start view was set above, before this listener existed
    loadFine();
    if (st.over.pistes) loadPistes();  // same: onStyle ran at the z5 start view
  });
  await started;
  SS.onChange(onAccount);
  SS.onChange(() => autoStays());
  onAccount(SS.S);
  loadS30();
  window.addEventListener("popstate", (e) => {
    const s = (e.state && e.state.slug) || null;
    if (s) openResort(s, { push: false }); else { st.slug = null; renderPanel(); }
  });
  }
  main();
})();

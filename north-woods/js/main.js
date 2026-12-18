/* Scrolling drives everything: each card has a view, and the map blends from one view to the next. */
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (q) => document.querySelector(q);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (t) => t * t * (3 - 2 * t);
const YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];

/* ---------- opening video ---------- */
const video = $(".opening video"), pause = $(".pause");
function playing(on) {
  if (on) video.play().catch(() => playing(false)); else video.pause();
  pause.textContent = on ? "Pause video" : "Play video"; pause.setAttribute("aria-pressed", String(!on));
}
let wanted = !calm;
pause.onclick = () => { wanted = !wanted; playing(wanted); };
new IntersectionObserver(([e]) => playing(wanted && e.isIntersecting)).observe(video);

/* ---------- map ---------- */
start();
async function start() {
  const line = await (await fetch("data/line.json")).json();
  const map = new maplibregl.Map({
    container: "map", interactive: false, attributionControl: false, maxPitch: 75, fadeDuration: 0,
    center: [-69.2, 45.2], zoom: 6, pixelRatio: Math.min(devicePixelRatio, 2),
    style: {
      version: 8,
      sources: {
        states: { type: "geojson", data: "data/states.geojson" },
        route: { type: "geojson", data: "data/route.geojson" },
        dem: { type: "raster-dem", tiles: [new URL("data/dem/", location.href).href + "{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, minzoom: 9, maxzoom: 13,
               bounds: [line.sat[0][0] - .8, line.sat[2][1] - .55, line.sat[1][0] + .8, line.sat[0][1] + .55] },
        ...Object.fromEntries(YEARS.map((y) => ["sat" + y, { type: "image", url: `data/sat_${y}.webp`, coordinates: line.sat }])),
      },
      layers: [
        { id: "back", type: "background", paint: { "background-color": "#14181c" } },
        { id: "states", type: "fill", source: "states", paint: { "fill-color": ["match", ["get", "name"], "Maine", "#2a3a35", "#1e2529"], "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, 1, 9.8, 0] } },
        { id: "borders", type: "line", source: "states", paint: { "line-color": "#4d5d5a", "line-width": 1, "line-opacity": ["interpolate", ["linear"], ["zoom"], 8, 1, 9.8, 0] } },
        ...YEARS.map((y) => ({ id: "sat" + y, type: "raster", source: "sat" + y, paint: { "raster-opacity": 0, "raster-opacity-transition": { duration: 0 }, "raster-fade-duration": 0 } })),
        { id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#f08a3e", "line-width": 3, "line-opacity": 1, "line-opacity-transition": { duration: 0 } } },
      ],
    },
  });
  const cloud = new PointCloud();
  await map.once("load");
  map.setTerrain({ source: "dem", exaggeration: 1 });
  map.addLayer(cloud);
  if (location.hash === "#test") window.page = { map, cloud };      // used by the automatic screenshots only

  drawSide(line);
  const cards = [...document.querySelectorAll(".card")].map((el) => ({ el, ...el.dataset, at: Number(el.dataset.at) }));
  const firstWalk = cards.findIndex((c) => c.view === "walk");

  /* Where is this many metres along the line? */
  function place(m) {
    const i = clamp(m / line.step, 0, line.lon.length - 1.001), k = Math.floor(i), t = i - k;
    return [mix(line.lon[k], line.lon[k + 1], t), mix(line.lat[k], line.lat[k + 1], t)];
  }
  function heading(m) {                             // look at a long piece of line so corners turn gently
    const a = place(m - 350), b = place(m + 350), c = Math.cos(45.45 * Math.PI / 180);
    return Math.atan2((b[0] - a[0]) * c, b[1] - a[1]) * 180 / Math.PI;
  }
  function camera(card) {
    const small = innerWidth < 700;
    if (card.view === "maine") return { lon: small ? -69.3 : -70.2, lat: 45.25, zoom: small ? 5.7 : 6.5, pitch: 0, bearing: 0 };
    if (card.view === "area" || card.view === "sat") {
      const near = card.view === "sat";
      if (!near) return { lon: -70.125, lat: 45.46, zoom: small ? 10.6 : 12, pitch: 50, bearing: -24 };
      const [lon, lat] = place(4600);               // the long straight piece, seen from the south
      return { lon: lon - .004, lat, zoom: small ? 11.9 : 13.05, pitch: 60, bearing: -8 };
    }
    return walkCamera(card.at);
  }
  function walkCamera(m) {
    const [lon, lat] = place(m);
    return { lon, lat, zoom: innerWidth < 700 ? 16.1 : 16.9, pitch: 66, bearing: heading(m) + 16 };
  }
  const turn = (a, b, t) => a + (((b - a + 540) % 360) - 180) * t;

  const focus = () => (innerWidth < 700 ? .56 : .5);     // a card is "current" when its middle reaches this height
  let tops = [];
  function measure() { tops = cards.map((c) => { const r = c.el.getBoundingClientRect(); return r.top + scrollY + r.height / 2; }); }

  function update() {
    const y = scrollY + innerHeight * focus();
    let i = tops.findLastIndex((t) => t <= y); i = clamp(i, 0, cards.length - 1);
    const j = Math.min(i + 1, cards.length - 1);
    let raw = i === j || y < tops[0] ? 0 : (y - tops[i]) / (tops[j] - tops[i]);
    if (calm) raw = Math.round(raw);                // no camera moves: switch views instead
    const a = cards[i], b = cards[j], t = ease(clamp((raw - .18) / .64));

    /* camera */
    let v;
    const metres = a.view === "walk" && b.view === "walk" ? mix(a.at, b.at, t) : a.view === "walk" ? a.at : b.at;
    if (a.view === "walk" && b.view === "walk") v = walkCamera(metres);
    else {
      const p = camera(a), q = camera(b);
      v = { lon: mix(p.lon, q.lon, t), lat: mix(p.lat, q.lat, t), zoom: mix(p.zoom, q.zoom, t), pitch: mix(p.pitch, q.pitch, t), bearing: turn(p.bearing, q.bearing, t) };
      if (Math.abs(p.zoom - q.zoom) > 2) {          // long zooms: get over the target early, then go down
        const w = p.zoom < q.zoom ? 1 - (1 - t) ** 3 : t ** 3;
        v.lon = mix(p.lon, q.lon, w); v.lat = mix(p.lat, q.lat, w);
      }
    }
    // Keep the subject clear of the cards (left) and the side view (bottom)
    const wide = innerWidth >= 900, w = (c) => (c.view === "walk" ? 1 : 0), low2 = mix(w(a), w(b), t);
    map.jumpTo({ center: [v.lon, v.lat], zoom: v.zoom, pitch: v.pitch, bearing: v.bearing,
                 padding: { left: wide ? Math.min(innerWidth * .28, 420) : 0, right: 0, top: 0, bottom: innerHeight * (wide ? low2 * .2 : mix(.46, .5, low2)) } });

    /* satellite years */
    const yearOf = (c, other) => Number(c.year) || (c.view === "walk" ? 2024 : Number(other.year) || 2020);
    const year = mix(yearOf(a, b), yearOf(b, a), t);
    const strength = (c) => (c.view === "maine" ? 0 : c.view === "walk" ? .34 : 1);
    const satellite = mix(strength(a), strength(b), t);
    const low = Math.floor(year + 1e-6);
    for (const k of YEARS) map.setPaintProperty("sat" + k, "raster-opacity", k === low ? satellite : k === low + 1 ? satellite * (year - low) : 0);
    const route = (c) => (c.view === "maine" ? 1 : c.view === "area" ? .9 : 0);
    map.setPaintProperty("route", "line-opacity", mix(route(a), route(b), t));
    const inYears = a.view === "sat" || (b.view === "sat" && t > .5);
    $(".year").style.opacity = inYears && !(b.view === "walk" && t > .4) ? 1 : 0;
    $(".year").textContent = Math.round(year);

    /* laser points: start downloading one card early */
    const cloudOf = (c, y2) => (c.view === "walk" && c.cloud === String(y2) ? 1 : 0);
    for (const k of [2016, 2024]) cloud.show[k] = mix(cloudOf(a, k), cloudOf(b, k), t);
    if (i >= firstWalk - 3 && y > tops[0]) for (const k of [2016, 2024]) cloud.load(k).then(note, note);
    note();

    /* side view */
    const walking = (a.view === "walk" && (b.view === "walk" || t < .5)) || (b.view === "walk" && t > .5);
    $(".walk").classList.toggle("on", walking);
    if (walking) showAt(metres);
    map.triggerRepaint();

    function note() {
      const need = [2016, 2024].find((k) => cloud.show[k] > .3 && !cloud.clouds[k]);
      $(".loading").textContent = need ? "Loading laser points…" : "";
    }
  }

  /* ---------- side view ---------- */
  function showAt(m) {
    $(".marker").style.left = (m / line.length) * 100 + "%";
    const plants = line.plants[clamp(Math.floor(m / 10), 0, line.plants.length - 1)];
    const wire = line.wires.find(([s]) => Math.abs(s - m) <= 6);
    const tell = plants === null ? "no reading" : plants < 1 ? "plants under 1 m" : `plants about ${Math.round(plants)} m tall`;
    $(".km").textContent = `${(m / 1000).toFixed(1)} of ${(line.length / 1000).toFixed(1)} km`;
    $(".what").textContent = `Fall 2024: ${tell}, ${wire ? `wires ${Math.round(wire[1])} m up` : "no complete wires"}`;
  }
  function drawSide(d) {
    const top = 56, svg = $(".side"), y = (h) => (top - h).toFixed(1);
    svg.setAttribute("viewBox", `0 0 ${d.length} ${top}`);
    const bars = d.plants.map((h, i) => (h > .3 ? `M${i * 10} ${top}V${y(h)}h10V${top}z` : "")).join("");
    const wires = d.wires.map(([s, h], i) => (i && s - d.wires[i - 1][0] < 50 ? "L" : "M") + s + " " + y(h)).join("");
    const poles = d.poles.map(([s, h]) => `M${s} ${top}V${y(h)}`).join("");
    svg.innerHTML = `<path d="${bars}" fill="#68b07e"/><path d="${poles}" stroke="#b0b6b8" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
      <path d="${wires}" fill="none" stroke="#f08a3e" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  }
  /* Clicking the side view scrolls to the matching place in the story */
  $(".chart").onclick = (e) => {
    const box = $(".chart").getBoundingClientRect();
    const walk = cards.map((c, k) => ({ ...c, k })).filter((c) => c.view === "walk" && c.cloud === "2024");
    const m = clamp((e.clientX - box.left) / box.width * line.length, walk[0].at, walk.at(-1).at);
    const n = Math.max(0, walk.findLastIndex((c) => c.at <= m)), p = walk[n], q = walk[Math.min(n + 1, walk.length - 1)];
    const want = p === q ? 0 : (m - p.at) / (q.at - p.at);
    let lo = 0, hi = 1;                             // undo the easing by halving
    for (let k = 0; k < 20; k++) { const c = (lo + hi) / 2; if (ease(c) < want) lo = c; else hi = c; }
    const raw = p === q ? 0 : .18 + lo * .64;
    scrollTo({ top: mix(tops[p.k], tops[q.k], raw) - innerHeight * focus(), behavior: calm ? "auto" : "smooth" });
  };

  let queued = false;
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
  addEventListener("scroll", ask, { passive: true });
  new ResizeObserver(() => { measure(); ask(); }).observe(document.body);
  addEventListener("resize", () => { measure(); ask(); });
  measure(); update();
}

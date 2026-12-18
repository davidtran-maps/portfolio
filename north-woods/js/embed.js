/* Lidar viewer for embedding in another page. It shows one place on the line at a time;
   it moves along the line by itself until the reader touches anything. */
const $ = (q) => document.querySelector(q);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const gl2 = !!document.createElement("canvas").getContext("webgl2");

if (window.top !== window.self) document.body.classList.add("framed");   // the page around it already has the title
if (innerWidth < 640 || !gl2) {                     // too small or no 3D: show the film loop instead
  document.body.classList.add("small");
  const v = $(".still"); v.hidden = false;
  if (calm) v.removeAttribute("autoplay"); else v.play().catch(() => {});
} else start();

async function start() {
  const line = await (await fetch("data/line.json")).json();
  const SAT = { 2016: 2020, 2024: 2024 };           // ground image under each scan: 2020 is the last summer before the cut
  const map = new maplibregl.Map({
    container: "map", interactive: false, attributionControl: false, maxPitch: 75, fadeDuration: 0,
    center: [line.lon[20], line.lat[20]], zoom: 16, pitch: 62, pixelRatio: Math.min(devicePixelRatio, 2),
    style: { version: 8, sources: {
        dem: { type: "raster-dem", tiles: [new URL("data/dem/", location.href).href + "{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, minzoom: 9, maxzoom: 13,
               bounds: [line.sat[0][0] - .8, line.sat[2][1] - .55, line.sat[1][0] + .8, line.sat[0][1] + .55] },
        sat2020: { type: "image", url: "data/sat_2020.webp", coordinates: line.sat },
        sat2024: { type: "image", url: "data/sat_2024.webp", coordinates: line.sat } },
      layers: [
        { id: "back", type: "background", paint: { "background-color": "#14181c" } },
        { id: "sat2020", type: "raster", source: "sat2020", paint: { "raster-opacity": .34, "raster-fade-duration": 0 } },
        { id: "sat2024", type: "raster", source: "sat2024", paint: { "raster-opacity": 0, "raster-fade-duration": 0 } } ] },
  });
  const cloud = new PointCloud();
  await map.once("load");
  map.setTerrain({ source: "dem", exaggeration: 1 });
  map.addLayer(cloud);
  if (location.hash === "#test") window.page = { map, cloud };

  /* ---- state ---- */
  let at = 700, goal = null, year = 2016, fade = 0;  // fade: 0 shows 2016, 1 shows 2024
  let turn = 0, tilt = 0, touched = calm, since = performance.now();
  const stopDemo = () => { touched = true; };

  $(".loading").textContent = "Loading laser points…";
  Promise.all([cloud.load(2016), cloud.load(2024)]).then(() => { $(".loading").textContent = ""; },
    () => { $(".loading").textContent = "The laser points could not load."; });

  function place(m) {
    const i = clamp(m / line.step, 0, line.lon.length - 1.001), k = Math.floor(i), t = i - k;
    return [mix(line.lon[k], line.lon[k + 1], t), mix(line.lat[k], line.lat[k + 1], t)];
  }
  function heading(m) {
    const a = place(m - 350), b = place(m + 350), c = Math.cos(45.45 * Math.PI / 180);
    return Math.atan2((b[0] - a[0]) * c, b[1] - a[1]) * 180 / Math.PI;
  }
  function setYear(y, byHand) {
    if (byHand) stopDemo();
    year = y; since = performance.now();
    document.querySelectorAll(".years button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.year === String(y))));
  }
  document.querySelectorAll(".years button").forEach((b) => (b.onclick = () => setYear(Number(b.dataset.year), true)));

  /* ---- drag the view to turn and tilt it ---- */
  const box = $("#map");
  box.addEventListener("pointerdown", (e) => {
    stopDemo(); box.classList.add("held"); box.setPointerCapture(e.pointerId);
    let x = e.clientX, y = e.clientY;
    box.onpointermove = (f) => { turn += (f.clientX - x) * .25; tilt = clamp(tilt - (f.clientY - y) * .15, -30, 8); x = f.clientX; y = f.clientY; };
    box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; box.classList.remove("held"); };
  });

  /* ---- the side view: click or drag to move along the line, arrow keys too ---- */
  drawSide();
  const chart = $(".chart");
  const pick = (e) => { const r = chart.getBoundingClientRect(); goal = clamp((e.clientX - r.left) / r.width) * line.length; };
  chart.addEventListener("pointerdown", (e) => {
    stopDemo(); chart.setPointerCapture(e.pointerId); pick(e);
    chart.onpointermove = pick; chart.onpointerup = chart.onpointercancel = () => (chart.onpointermove = null);
  });
  chart.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 200, ArrowLeft: -200 }[e.key];
    if (step) { stopDemo(); goal = clamp((goal ?? at) + step, 0, line.length); e.preventDefault(); }
  });

  /* ---- every frame ---- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    if (!touched) {                                  // the demo: glide forward, switch years every 6 s
      at += 9 * dt; if (at > 9000) at = 700;
      if (now - since > 6000) setYear(year === 2016 ? 2024 : 2016);
    } else if (goal !== null) {
      at = calm ? goal : at + (goal - at) * (1 - Math.exp(-dt * 4));
      if (Math.abs(goal - at) < .5) { at = goal; goal = null; }
    }
    fade = calm ? (year === 2024 ? 1 : 0) : clamp(fade + (year === 2024 ? 1 : -1) * dt * 2);
    cloud.show[2016] = 1 - fade; cloud.show[2024] = fade;
    map.setPaintProperty("sat2020", "raster-opacity", .34 * (1 - fade));
    map.setPaintProperty("sat2024", "raster-opacity", .34 * fade);

    const [lon, lat] = place(at);
    map.jumpTo({ center: [lon, lat], zoom: innerHeight < 520 ? 16.3 : 16.6, pitch: 62 + tilt, bearing: heading(at) + 16 + turn,
                 padding: { top: 0, left: 0, right: 0, bottom: $(".walk").offsetHeight * .8 } });
    showAt(at);
    map.triggerRepaint();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function showAt(m) {
    $(".marker").style.left = (m / line.length) * 100 + "%";
    const k = clamp(Math.floor(m / 10), 0, line.plants.length - 1);
    const h = fade > .5 ? line.plants[k] : line.plants2016[k];
    const tell = h === null ? "no reading" : h < 1 ? "plants under 1 m" : `plants about ${Math.round(h)} m tall`;
    const wire = line.wires.find(([s]) => Math.abs(s - m) <= 6);
    $(".km").textContent = `${(m / 1000).toFixed(1)} of ${(line.length / 1000).toFixed(1)} km`;
    $(".what").textContent = fade > .5 ? `Fall 2024: ${tell}, ${wire ? `wires ${Math.round(wire[1])} m up` : "no complete wires"}` : `Spring 2016: ${tell}, no line yet`;
  }
  function drawSide() {
    const top = 56, svg = $(".side"), y = (h) => (top - h).toFixed(1), d = line;
    svg.setAttribute("viewBox", `0 0 ${d.length} ${top}`);
    const bars = d.plants.map((h, i) => (h > .3 ? `M${i * 10} ${top}V${y(h)}h10V${top}z` : "")).join("");
    const wires = d.wires.map(([s, h], i) => (i && s - d.wires[i - 1][0] < 50 ? "L" : "M") + s + " " + y(h)).join("");
    const poles = d.poles.map(([s, h]) => `M${s} ${top}V${y(h)}`).join("");
    svg.innerHTML = `<path d="${bars}" fill="#68b07e"/><path d="${poles}" stroke="#b0b6b8" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
      <path d="${wires}" fill="none" stroke="#f08a3e" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  }
}

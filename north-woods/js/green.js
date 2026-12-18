/* Greenness chart: two lines, the strip under the power line and the forest next to it. */
(async () => {
  const data = await (await fetch("data/greenness.json")).json();
  const years = Object.keys(data).map(Number);
  const svg = document.querySelector(".green svg"), tip = document.querySelector(".green .tip");
  const series = [
    { name: "Under the line", i: 0, color: "#f08a3e", dash: "" },
    { name: "Forest nearby", i: 1, color: "#b0b6b8", dash: "6 5" },
  ];
  document.querySelector(".green tbody").innerHTML = years.map((y) =>
    `<tr><td>${y}</td><td>${data[y][0].toFixed(2)}</td><td>${data[y][1].toFixed(2)}</td></tr>`).join("");

  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight, small = W < 560;
    if (W < 200) return;                                              // not laid out yet
    const L = 34, R = small ? 12 : 120, T = 14, B = 26;
    const x = (y) => L + (y - years[0]) / (years.at(-1) - years[0]) * (W - L - R);
    const v = (n) => T + (1 - (n - .4) / .6) * (H - T - B);           // axis 0.4 to 1.0
    let s = "";
    for (const n of [.4, .6, .8, 1]) s += `<line x1="${L}" x2="${W - R}" y1="${v(n)}" y2="${v(n)}" stroke="#2a3237"/><text x="${L - 8}" y="${v(n) + 4}" text-anchor="end">${n.toFixed(1)}</text>`;
    for (const y of years) if (!small || y % 2 === 0) s += `<text x="${x(y)}" y="${H - 4}" text-anchor="middle">${y}</text>`;
    // the line was cleared between the 2020 and 2021 summers
    s += `<text x="${(x(2020) + x(2021)) / 2}" y="${v(.42)}" text-anchor="middle">cleared</text>`;
    for (const d of series) {
      const pts = years.map((y) => `${x(y)},${v(data[y][d.i])}`).join(" ");
      s += `<polyline points="${pts}" fill="none" stroke="${d.color}" stroke-width="2" stroke-dasharray="${d.dash}" stroke-linejoin="round"/>`;
      const last = years.at(-1), lv = data[last][d.i];
      if (!small) s += `<text class="lab" x="${x(last) + 10}" y="${v(lv) + (d.i ? -4 : 5)}">${d.name}</text>`;
      else s += `<text class="lab" x="${x(d.i ? 2022.6 : 2022) + 8}" y="${v(d.i ? .965 : data[2022][0]) + 4}">${d.name}</text>`;
    }
    s += `<line class="cross" y1="${T}" y2="${H - B}" stroke="#f0eade" stroke-opacity=".5" visibility="hidden"/>`;
    s += years.map((y) => `<rect x="${x(y) - (W - L - R) / (years.length - 1) / 2}" y="0" width="${(W - L - R) / (years.length - 1)}" height="${H}" fill="transparent" data-y="${y}"/>`).join("");
    svg.innerHTML = s;
    const cross = svg.querySelector(".cross");
    svg.querySelectorAll("rect").forEach((r) => {
      const y = Number(r.dataset.y);
      r.onpointerenter = () => {
        cross.setAttribute("x1", x(y)); cross.setAttribute("x2", x(y)); cross.setAttribute("visibility", "visible");
        tip.innerHTML = `<b>Summer ${y}</b>Under the line ${data[y][0].toFixed(2)}<br>Forest nearby ${data[y][1].toFixed(2)}`;
        tip.hidden = false; tip.style.left = Math.min(Math.max(x(y), 80), W - 80) + "px";
      };
    });
    svg.onpointerleave = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
  }
  draw();
  new ResizeObserver(draw).observe(svg);
})();

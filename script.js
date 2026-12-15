// 3 типовых двигателя серии АИР (380 В, 50 Гц)
const MOTORS = {
  air80a4: {
    name: "АИР80А4 (1.1 кВт, 1500 об/мин)",
    pNom: 1.1, uNom: 380, freq: 50, poles: 2,
    nNom: 1410, eta: 75.0, cosPhi: 0.81,
    lambdaM: 2.2, kP: 2.0, kI: 6.0
  },
  air100s4: {
    name: "АИР100S4 (3.0 кВт, 1500 об/мин)",
    pNom: 3.0, uNom: 380, freq: 50, poles: 2,
    nNom: 1430, eta: 82.0, cosPhi: 0.83,
    lambdaM: 2.2, kP: 2.0, kI: 7.0
  },
  air132s4: {
    name: "АИР132S4 (7.5 кВт, 1500 об/мин)",
    pNom: 7.5, uNom: 380, freq: 50, poles: 2,
    nNom: 1455, eta: 87.5, cosPhi: 0.86,
    lambdaM: 2.2, kP: 2.0, kI: 7.5
  }
};

const THEME_KEY = "ad_calc_theme";
const charts = {};
let lastResult = null;

// --- Тема оформления ---
function getTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "dark" || saved === "light") return saved;
  return "dark";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
  const btn = document.getElementById("themeToggle");
  if (btn) {
    btn.innerHTML = theme === "dark" ? "&#9728; Светлая" : "&#9790; Темная";
  }
  if (lastResult) renderCharts(lastResult);
}

function getColors() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    bg: dark ? "#1e1829" : "#ffffff",
    text: dark ? "#f1edf8" : "#1c1528",
    muted: dark ? "#afa3c7" : "#5d5173",
    grid: dark ? "#332a47" : "#e2daf0",
    axis: dark ? "#736591" : "#8b7ca8",
    line1: dark ? "#a882ff" : "#6d3cc7",
    line2: dark ? "#e879f9" : "#a21caf",
    ptNom: dark ? "#4ade80" : "#15803d",
    ptCrit: dark ? "#fb7185" : "#be123c",
    ptStart: dark ? "#fbbf24" : "#b45309"
  };
}

// Ставим тему сразу до полной загрузки DOM
applyTheme(getTheme());

// --- Математический расчет ---
function validate(d) {
  const err = [];
  const n1 = (60 * d.freq) / d.poles;
  if (!(d.pNom > 0 && d.pNom <= 5000)) err.push("Мощность Pн должна быть больше 0.");
  if (!(d.uNom >= 36 && d.uNom <= 10000)) err.push("Напряжение Uн должно быть от 36 до 10000 В.");
  if (!(d.freq >= 10 && d.freq <= 400)) err.push("Частота f должна быть от 10 до 400 Гц.");
  if (!(d.nNom > 0 && d.nNom < n1)) err.push("Скорость nн должна быть меньше n1 (" + n1.toFixed(0) + " об/мин).");
  if (!(d.eta > 10 && d.eta <= 99.5)) err.push("КПД ηн должен быть в диапазоне 10–99.5%.");
  if (!(d.cosPhi > 0.1 && d.cosPhi <= 1)) err.push("cos φн должен быть от 0.1 до 1.0.");
  if (!(d.lambdaM > 1.05 && d.lambdaM <= 6)) err.push("Кратность λm должна быть больше 1.05.");
  if (!(d.kP > 0.1 && d.kP <= 5)) err.push("Кратность kп должна быть от 0.1 до 5.");
  if (!(d.kI > 1.2 && d.kI <= 15)) err.push("Кратность kI должна быть от 1.2 до 15.");
  if (d.refined && (d.coeffA < 0 || d.coeffA > 2)) err.push("Коэффициент a должен быть от 0 до 2.");
  return err;
}

function calculate(d) {
  const eta = d.eta / 100;
  const n1 = (60 * d.freq) / d.poles;
  const w0 = (Math.PI * n1) / 30;
  const wNom = (Math.PI * d.nNom) / 30;
  const sNom = (n1 - d.nNom) / n1;

  const p1 = d.pNom / eta;
  const mNom = (d.pNom * 1000) / wNom;
  const mCrit = d.lambdaM * mNom;
  const mStartPass = d.kP * mNom;

  const iNom = (d.pNom * 1000) / (Math.sqrt(3) * d.uNom * eta * d.cosPhi);
  const iStart = d.kI * iNom;

  const a = d.refined ? d.coeffA : 0;
  let sCrit = sNom * (d.lambdaM + Math.sqrt(d.lambdaM * d.lambdaM - 1));
  if (a > 0) {
    const A = 1 - 2 * a * sNom * (d.lambdaM - 1);
    if (A > 0.05 && d.lambdaM * d.lambdaM >= A) {
      sCrit = (d.lambdaM * sNom + sNom * Math.sqrt(d.lambdaM * d.lambdaM - A)) / A;
    }
  }
  const nCrit = n1 * (1 - sCrit);

  function torque(s) {
    if (Math.abs(s) < 1e-8) return 0;
    return (2 * mCrit * (1 + a * sCrit)) / (s / sCrit + sCrit / s + 2 * a * sCrit);
  }

  const mStartCalc = torque(1);

  // Оценка тока холостого хода и кривая I(s)
  const sinPhi = Math.sqrt(Math.max(0, 1 - d.cosPhi * d.cosPhi));
  const i0Ratio = Math.min(0.65, Math.max(0.25, sinPhi - d.cosPhi * (sNom / sCrit)));
  const i0 = iNom * i0Ratio;
  const dn = iNom * iNom - i0 * i0;
  const dp = iStart * iStart - i0 * i0;
  let B = (dn - dp * sNom * sNom) / (sNom * sNom * (dp - dn));
  if (!isFinite(B) || B <= 0) B = 1 / (sCrit * sCrit);
  const C = dp * (1 + B);

  function current(s) {
    return Math.sqrt(i0 * i0 + (C * s * s) / (1 + B * s * s));
  }

  // Массив точек для графиков (двигательный режим 0..1)
  const curve = [];
  for (let i = 0; i <= 35; i++) {
    const s = (sCrit * i) / 35;
    curve.push({ s: s, n: n1 * (1 - s), M: torque(s), I: current(s) });
  }
  for (let i = 1; i <= 45; i++) {
    const s = sCrit + ((1 - sCrit) * i) / 45;
    curve.push({ s: s, n: n1 * (1 - s), M: torque(s), I: current(s) });
  }

  // Расширенный диапазон M(s) от -0.4 до 1.4
  const extended = [];
  for (let i = -20; i <= 70; i++) {
    const s = i * 0.02;
    extended.push({ s: s, M: torque(s) });
  }

  // Короткая таблица: 7 ключевых и промежуточных точек
  const tableSpec = [
    { label: "Холостой ход", s: 0, key: true },
    { label: "Промежуточная (ХХ–ном.)", s: sNom * 0.5, key: false },
    { label: "Номинальный", s: sNom, key: true },
    { label: "Промежуточная (ном.–крит.)", s: (sNom + sCrit) * 0.5, key: false },
    { label: "Критический", s: sCrit, key: true },
    { label: "Промежуточная (крит.–пуск)", s: (sCrit + 1) * 0.5, key: false },
    { label: "Пусковой", s: 1, key: true }
  ];

  const rows = tableSpec.map(function (item) {
    const n = n1 * (1 - item.s);
    const w = w0 * (1 - item.s);
    const M = torque(item.s);
    const I = current(item.s);
    const p2 = (M * w) / 1000;
    return { label: item.label, key: item.key, s: item.s, n: n, w: w, M: M, I: I, p2: p2 };
  });

  return {
    input: d,
    n1: n1, w0: w0, sNom: sNom, sCrit: sCrit, nCrit: nCrit,
    mNom: mNom, mCrit: mCrit, mStartPass: mStartPass, mStartCalc: mStartCalc,
    p1: p1, i0: i0, iNom: iNom, iStart: iStart,
    curve: curve, extended: extended, rows: rows
  };
}

// --- Простой отрисовщик графиков на Canvas + экспорт PNG и SVG ---
function niceStep(range, count) {
  const raw = (range || 1) / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  if (f <= 1) return pow;
  if (f <= 2) return 2 * pow;
  if (f <= 5) return 5 * pow;
  return 10 * pow;
}

function getBounds(cfg) {
  let xMin = cfg.xMin !== undefined ? cfg.xMin : Infinity;
  let xMax = cfg.xMax !== undefined ? cfg.xMax : -Infinity;
  let yMin = cfg.yMin !== undefined ? cfg.yMin : Infinity;
  let yMax = cfg.yMax !== undefined ? cfg.yMax : -Infinity;

  cfg.points.forEach(function (p) {
    if (cfg.xMin === undefined && p.x < xMin) xMin = p.x;
    if (cfg.xMax === undefined && p.x > xMax) xMax = p.x;
    if (cfg.yMin === undefined && p.y < yMin) yMin = p.y;
    if (cfg.yMax === undefined && p.y > yMax) yMax = p.y;
  });

  const xStep = niceStep(xMax - xMin, 6);
  const yStep = niceStep(yMax - yMin, 5);
  return {
    xMin: Math.floor(xMin / xStep) * xStep,
    xMax: Math.ceil(xMax / xStep) * xStep,
    yMin: Math.floor(yMin / yStep) * yStep,
    yMax: Math.ceil(yMax / yStep) * yStep,
    xStep: xStep,
    yStep: yStep
  };
}

function fmtTick(v, step) {
  if (Math.abs(v) < 1e-9) return "0";
  if (step >= 1) return Number.isInteger(v) ? String(v) : v.toFixed(1);
  return v.toFixed(2);
}

function drawChart(canvasId, cfg) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const c = getColors();
  const b = getBounds(cfg);
  const pad = { l: 58, r: 18, t: 18, b: 40 };

  const w = Math.max(260, Math.round(canvas.parentElement.clientWidth));
  const h = Math.max(220, Math.round(canvas.parentElement.clientHeight));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";

  const pw = w - pad.l - pad.r;
  const ph = h - pad.t - pad.b;
  const toX = function (x) { return pad.l + ((x - b.xMin) / (b.xMax - b.xMin)) * pw; };
  const toY = function (y) { return pad.t + ph - ((y - b.yMin) / (b.yMax - b.yMin)) * ph; };

  function paint(hoverPt) {
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);

    // Сетка и подписи осей
    ctx.font = "11px Consolas, monospace";
    for (let x = b.xMin; x <= b.xMax + b.xStep * 0.5; x += b.xStep) {
      const px = toX(x);
      ctx.beginPath();
      ctx.strokeStyle = Math.abs(x) < 1e-6 ? c.axis : c.grid;
      ctx.lineWidth = Math.abs(x) < 1e-6 ? 1.3 : 1;
      ctx.moveTo(px, pad.t);
      ctx.lineTo(px, pad.t + ph);
      ctx.stroke();
      ctx.fillStyle = c.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fmtTick(x, b.xStep), px, pad.t + ph + 5);
    }

    for (let y = b.yMin; y <= b.yMax + b.yStep * 0.5; y += b.yStep) {
      const py = toY(y);
      ctx.beginPath();
      ctx.strokeStyle = Math.abs(y) < 1e-6 ? c.axis : c.grid;
      ctx.lineWidth = Math.abs(y) < 1e-6 ? 1.3 : 1;
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + pw, py);
      ctx.stroke();
      ctx.fillStyle = c.muted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(fmtTick(y, b.yStep), pad.l - 6, py);
    }

    // Рамка графика
    ctx.strokeStyle = c.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(pad.l, pad.t, pw, ph);

    // Названия осей
    ctx.fillStyle = c.text;
    ctx.font = "bold 12px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(cfg.xLabel, pad.l + pw / 2, h - 4);

    ctx.save();
    ctx.translate(14, pad.t + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = "top";
    ctx.fillText(cfg.yLabel, 0, 0);
    ctx.restore();

    // Кривая
    ctx.beginPath();
    ctx.strokeStyle = cfg.color;
    ctx.lineWidth = 2.2;
    cfg.points.forEach(function (p, i) {
      const px = toX(p.x);
      const py = toY(p.y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // Особые точки
    (cfg.markers || []).forEach(function (m) {
      ctx.beginPath();
      ctx.arc(toX(m.x), toY(m.y), 5, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = c.bg;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });

    // Подсказка при наведении
    if (hoverPt) {
      const hx = toX(hoverPt.x);
      const hy = toY(hoverPt.y);
      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fillStyle = cfg.color;
      ctx.fill();

      const label = hoverPt.label ? hoverPt.label + ": " : "";
      const txt = label + cfg.xShort + "=" + hoverPt.x.toFixed(2) + ", " + cfg.yShort + "=" + hoverPt.y.toFixed(2);
      ctx.font = "12px Consolas, monospace";
      const tw = ctx.measureText(txt).width + 12;
      let bx = hx + 10;
      let by = hy - 28;
      if (bx + tw > w - 4) bx = hx - tw - 10;
      if (by < 4) by = hy + 10;

      ctx.fillStyle = c.text;
      ctx.fillRect(bx, by, tw, 22);
      ctx.fillStyle = c.bg;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, bx + 6, by + 11);
    }

    ctx.restore();
  }

  // Наведение мыши
  canvas.onmousemove = function (e) {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = null;
    let bestDist = 24;
    const all = (cfg.markers || []).concat(cfg.points);
    all.forEach(function (p) {
      const dist = Math.hypot(toX(p.x) - mx, toY(p.y) - my);
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    });
    paint(best);
  };
  canvas.onmouseleave = function () { paint(null); };

  // Генерация SVG для экспорта
  function toSvg() {
    const out = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">',
      '<rect width="100%" height="100%" fill="' + c.bg + '"/>'
    ];
    for (let x = b.xMin; x <= b.xMax + b.xStep * 0.5; x += b.xStep) {
      const px = toX(x).toFixed(1);
      out.push('<line x1="' + px + '" y1="' + pad.t + '" x2="' + px + '" y2="' + (pad.t + ph) + '" stroke="' + c.grid + '"/>');
      out.push('<text x="' + px + '" y="' + (pad.t + ph + 16) + '" fill="' + c.muted + '" font-family="Consolas,monospace" font-size="11" text-anchor="middle">' + fmtTick(x, b.xStep) + '</text>');
    }
    for (let y = b.yMin; y <= b.yMax + b.yStep * 0.5; y += b.yStep) {
      const py = toY(y).toFixed(1);
      out.push('<line x1="' + pad.l + '" y1="' + py + '" x2="' + (pad.l + pw) + '" y2="' + py + '" stroke="' + c.grid + '"/>');
      out.push('<text x="' + (pad.l - 6) + '" y="' + (Number(py) + 4) + '" fill="' + c.muted + '" font-family="Consolas,monospace" font-size="11" text-anchor="end">' + fmtTick(y, b.yStep) + '</text>');
    }
    out.push('<rect x="' + pad.l + '" y="' + pad.t + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + c.axis + '"/>');
    out.push('<text x="' + (pad.l + pw / 2) + '" y="' + (h - 6) + '" fill="' + c.text + '" font-family="Arial,sans-serif" font-size="12" font-weight="bold" text-anchor="middle">' + cfg.xLabel + '</text>');
    out.push('<text x="14" y="' + (pad.t + ph / 2) + '" fill="' + c.text + '" font-family="Arial,sans-serif" font-size="12" font-weight="bold" text-anchor="middle" transform="rotate(-90 14 ' + (pad.t + ph / 2) + ')">' + cfg.yLabel + '</text>');

    const pts = cfg.points.map(function (p) { return toX(p.x).toFixed(1) + "," + toY(p.y).toFixed(1); }).join(" ");
    out.push('<polyline fill="none" stroke="' + cfg.color + '" stroke-width="2.2" points="' + pts + '"/>');
    (cfg.markers || []).forEach(function (m) {
      out.push('<circle cx="' + toX(m.x).toFixed(1) + '" cy="' + toY(m.y).toFixed(1) + '" r="5" fill="' + m.color + '" stroke="' + c.bg + '" stroke-width="1.5"/>');
    });
    out.push("</svg>");
    return out.join("\n");
  }

  paint(null);
  charts[canvasId] = {
    png: function (name) {
      paint(null);
      canvas.toBlob(function (blob) { saveBlob(blob, name); }, "image/png");
    },
    svg: function (name) {
      saveBlob(new Blob([toSvg()], { type: "image/svg+xml;charset=utf-8" }), name);
    }
  };
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

// --- Вывод на страницу ---
function renderCharts(res) {
  const c = getColors();
  const ext = document.getElementById("extendedToggle").checked;

  drawChart("mechChart", {
    xLabel: "Момент M, Н·м",
    yLabel: "Скорость n, об/мин",
    xShort: "M", yShort: "n",
    xMin: 0, yMin: 0,
    color: c.line1,
    points: res.curve.map(function (p) { return { x: p.M, y: p.n }; }),
    markers: [
      { x: res.mNom, y: res.input.nNom, color: c.ptNom, label: "Номинал" },
      { x: res.mCrit, y: res.nCrit, color: c.ptCrit, label: "Критический" },
      { x: res.mStartCalc, y: 0, color: c.ptStart, label: "Пуск" }
    ]
  });

  drawChart("torqueChart", {
    xLabel: "Скольжение s, о.е.",
    yLabel: "Момент M, Н·м",
    xShort: "s", yShort: "M",
    xMin: ext ? -0.4 : 0,
    xMax: ext ? 1.4 : 1,
    yMin: ext ? undefined : 0,
    color: c.line1,
    points: (ext ? res.extended : res.curve).map(function (p) { return { x: p.s, y: p.M }; }),
    markers: [
      { x: res.sNom, y: res.mNom, color: c.ptNom, label: "Номинал" },
      { x: res.sCrit, y: res.mCrit, color: c.ptCrit, label: "Критический" }
    ]
  });

  drawChart("currentChart", {
    xLabel: "Скольжение s, о.е.",
    yLabel: "Ток статора I, А",
    xShort: "s", yShort: "I",
    xMin: 0, xMax: 1, yMin: 0,
    color: c.line2,
    points: res.curve.map(function (p) { return { x: p.s, y: p.I }; }),
    markers: [
      { x: 0, y: res.i0, color: c.line1, label: "ХХ" },
      { x: res.sNom, y: res.iNom, color: c.ptNom, label: "Номинал" },
      { x: 1, y: res.iStart, color: c.ptStart, label: "Пуск" }
    ]
  });
}

function renderResults(res) {
  const cards = [
    ["Синхронная скорость n₁", res.n1.toFixed(0) + " об/мин", "ω₀ = " + res.w0.toFixed(2) + " рад/с"],
    ["Номинальное скольжение sн", (res.sNom * 100).toFixed(2) + " %", res.sNom.toFixed(4) + " о.е."],
    ["Критическое скольжение sк", (res.sCrit * 100).toFixed(2) + " %", "nк = " + res.nCrit.toFixed(0) + " об/мин"],
    ["Номинальный момент Mн", res.mNom.toFixed(2) + " Н·м", "при nн = " + res.input.nNom + " об/мин"],
    ["Критический момент Mк", res.mCrit.toFixed(2) + " Н·м", "λm = " + res.input.lambdaM.toFixed(2)],
    ["Пусковой момент Mп", res.mStartCalc.toFixed(2) + " Н·м", "паспорт: " + res.mStartPass.toFixed(2) + " Н·м"],
    ["Номинальный ток Iн", res.iNom.toFixed(2) + " А", "I₀ ≈ " + res.i0.toFixed(2) + " А"],
    ["Пусковой ток Iп", res.iStart.toFixed(1) + " А", "P₁ = " + res.p1.toFixed(2) + " кВт"]
  ];

  document.getElementById("metricsGrid").innerHTML = cards.map(function (item) {
    return '<div class="metric"><div class="metric-name">' + item[0] +
      '</div><div class="metric-val">' + item[1] +
      '</div><div class="metric-sub">' + item[2] + "</div></div>";
  }).join("");

  document.getElementById("tableBody").innerHTML = res.rows.map(function (r) {
    return '<tr' + (r.key ? ' class="key-row"' : "") + ">" +
      "<td>" + r.label + "</td>" +
      "<td>" + r.s.toFixed(4) + "</td>" +
      "<td>" + (r.s * 100).toFixed(2) + "</td>" +
      "<td>" + r.n.toFixed(1) + "</td>" +
      "<td>" + r.w.toFixed(2) + "</td>" +
      "<td>" + r.M.toFixed(2) + "</td>" +
      "<td>" + r.I.toFixed(2) + "</td>" +
      "<td>" + r.p2.toFixed(3) + "</td></tr>";
  }).join("");

  renderCharts(res);
}

function exportCsv(res) {
  const head = ["Режим", "s (о.е.)", "s (%)", "n (об/мин)", "w (рад/с)", "M (Н*м)", "I (А)", "P2 (кВт)"];
  const lines = [head.join(";")];
  res.rows.forEach(function (r) {
    lines.push([
      r.label, r.s.toFixed(4), (r.s * 100).toFixed(2),
      r.n.toFixed(1), r.w.toFixed(2), r.M.toFixed(2), r.I.toFixed(2), r.p2.toFixed(3)
    ].join(";").replace(/\./g, ","));
  });
  saveBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" }), "motor_calc.csv");
}

// --- Инициализация страницы ---
function fillForm(m) {
  ["pNom", "uNom", "freq", "poles", "nNom", "eta", "cosPhi", "lambdaM", "kP", "kI"].forEach(function (id) {
    document.getElementById(id).value = m[id];
  });
}

function readForm() {
  return {
    pNom: parseFloat(document.getElementById("pNom").value),
    uNom: parseFloat(document.getElementById("uNom").value),
    freq: parseFloat(document.getElementById("freq").value),
    poles: parseInt(document.getElementById("poles").value, 10),
    nNom: parseFloat(document.getElementById("nNom").value),
    eta: parseFloat(document.getElementById("eta").value),
    cosPhi: parseFloat(document.getElementById("cosPhi").value),
    lambdaM: parseFloat(document.getElementById("lambdaM").value),
    kP: parseFloat(document.getElementById("kP").value),
    kI: parseFloat(document.getElementById("kI").value),
    refined: document.getElementById("refinedToggle").checked,
    coeffA: parseFloat(document.getElementById("coeffA").value)
  };
}

function run() {
  const data = readForm();
  const errors = validate(data);
  const errBox = document.getElementById("errorBox");
  if (errors.length > 0) {
    errBox.classList.remove("hidden");
    errBox.innerHTML = errors.join("<br>");
    return;
  }
  errBox.classList.add("hidden");
  lastResult = calculate(data);
  renderResults(lastResult);
}

document.addEventListener("DOMContentLoaded", function () {
  applyTheme(getTheme());

  const themeBtn = document.getElementById("themeToggle");
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "dark" ? "light" : "dark");
    });
  }

  const form = document.getElementById("motorForm");
  if (!form) return;

  const preset = document.getElementById("presetSelect");
  Object.keys(MOTORS).forEach(function (key) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = MOTORS[key].name;
    preset.appendChild(opt);
  });

  preset.value = "air100s4";
  fillForm(MOTORS.air100s4);

  preset.addEventListener("change", function () {
    if (MOTORS[this.value]) {
      fillForm(MOTORS[this.value]);
      run();
    }
  });

  document.getElementById("refinedToggle").addEventListener("change", function () {
    document.getElementById("coeffAWrap").classList.toggle("hidden", !this.checked);
    run();
  });

  document.getElementById("extendedToggle").addEventListener("change", function () {
    if (lastResult) renderCharts(lastResult);
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    run();
  });

  document.getElementById("resetBtn").addEventListener("click", function () {
    preset.value = "air100s4";
    document.getElementById("refinedToggle").checked = false;
    document.getElementById("coeffAWrap").classList.add("hidden");
    document.getElementById("coeffA").value = "0.2";
    fillForm(MOTORS.air100s4);
    run();
  });

  document.getElementById("csvBtn").addEventListener("click", function () {
    if (lastResult) exportCsv(lastResult);
  });
  document.getElementById("printBtn").addEventListener("click", function () {
    window.print();
  });

  document.getElementById("mechPng").addEventListener("click", function () { charts.mechChart.png("n_M.png"); });
  document.getElementById("mechSvg").addEventListener("click", function () { charts.mechChart.svg("n_M.svg"); });
  document.getElementById("torquePng").addEventListener("click", function () { charts.torqueChart.png("M_s.png"); });
  document.getElementById("torqueSvg").addEventListener("click", function () { charts.torqueChart.svg("M_s.svg"); });
  document.getElementById("currPng").addEventListener("click", function () { charts.currentChart.png("I_s.png"); });
  document.getElementById("currSvg").addEventListener("click", function () { charts.currentChart.svg("I_s.svg"); });

  window.addEventListener("resize", function () {
    if (lastResult) renderCharts(lastResult);
  });

  run();
});

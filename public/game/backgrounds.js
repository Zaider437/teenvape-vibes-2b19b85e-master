// 2D-фоны локаций. Рисуются один раз при смене локации или размера экрана.
(() => {
  const cv = document.createElement("canvas");
  cv.id = "bg2d";
  cv.style.cssText = "position:absolute;inset:0";
  document.getElementById("gameWrap").appendChild(cv);
  const c = cv.getContext("2d");
  let W, H, h, U, cx, seed;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  function grad(y0, y1, colors, x = 0, w = W) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
    c.fillStyle = g;
    c.fillRect(x, y0, w, y1 - y0);
  }
  function poly(color, ...p) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.fill();
  }
  function dot(x, y, r, color, glow = 0) {
    c.shadowColor = color; c.shadowBlur = glow; c.fillStyle = color;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.shadowBlur = 0;
  }
  function box(x, y, w, ht, color, glow = 0) {
    c.shadowColor = color; c.shadowBlur = glow; c.fillStyle = color;
    c.fillRect(x, y, w, ht);
    c.shadowBlur = 0;
  }
  function stars(n, maxY) {
    for (let i = 0; i < n; i++) dot(rnd() * W, rnd() * maxY, rnd() * 1.3 + 0.3, "rgba(255,255,255,.8)");
  }
  function ridge(color, base, amp, step) {
    const p = [0, H, 0, base];
    for (let x = 0; x <= W + step; x += step) p.push(x, base - rnd() * amp);
    poly(color, ...p, W, H);
  }
  // дорога в перспективе: t = 0 у горизонта, t = 1 внизу экрана
  const half = (t) => U * (0.03 + 0.34 * t);
  const road = (color) => poly(color, cx - half(0), h, cx + half(0), h, cx + half(1), H, cx - half(1), H);
  function pine(x, y, s, color) {
    for (let i = 0; i < 3; i++) poly(color, x, y - s * (1.5 - i * 0.35), x - s * (0.3 + i * 0.12), y - s * (0.8 - i * 0.4), x + s * (0.3 + i * 0.12), y - s * (0.8 - i * 0.4));
  }

  function house(x, y, s) {
    box(x - s / 2, y - s * 0.6, s, s * 0.6, "#5b4668");
    poly("#e3ecff", x - s * 0.65, y - s * 0.58, x, y - s * 1.15, x + s * 0.65, y - s * 0.58);
    for (const dx of [-0.34, 0.14]) box(x + s * dx, y - s * 0.44, s * 0.2, s * 0.2, "#ffd27a", s * 0.25);
    const colors = ["#ff5f6d", "#ffe066", "#5fe3a1", "#6ec6ff"];
    for (let i = 0; i <= 8; i++) dot(x - s * 0.6 + i * s * 0.15, y - s * 0.56 + Math.sin((i / 8) * Math.PI) * s * 0.05, s * 0.022, colors[i % 4], 6);
  }

  const scenes = {
    winter() {
      grad(0, h, ["#0a1438", "#2b3a75", "#7a6fa8"]);
      stars(90, h * 0.8);
      dot(W * 0.8, h * 0.42, U * 0.06, "#fff3d0", 30);
      ridge("#46558c", h, h * 0.45, U * 0.18);
      ridge("#6275a8", h + 6, h * 0.2, U * 0.12);
      grad(h, H, ["#7f97c9", "#aac0e6", "#8aa3d2"]);
      road("#c4d4f0");
      for (let x = 0; x < W; x += U * 0.07) if (Math.abs(x - cx) > U * 0.1) pine(x, h + 8 + rnd() * 8, U * (0.04 + rnd() * 0.03), "#1f3a52");
      for (const t of [0.08, 0.25, 0.5, 0.85]) {
        const s = U * (0.09 + 0.2 * t), y = h + (H - h) * t, off = half(t) + s * 0.72;
        for (const side of [-1, 1]) {
          pine(cx + side * (off + s * 0.95), y, s * 0.8, "#1e4a4c");
          house(cx + side * off, y, s);
        }
      }
    },
    space() {
      grad(0, H, ["#04020f", "#160a36", "#07051c"]);
      for (const [x, y, r, col] of [[0.2, 0.25, 0.7, "170,60,200"], [0.85, 0.6, 0.8, "40,140,210"], [0.3, 0.85, 0.6, "90,60,190"]]) {
        const g = c.createRadialGradient(W * x, H * y, 0, W * x, H * y, U * r);
        g.addColorStop(0, `rgba(${col},.32)`); g.addColorStop(1, `rgba(${col},0)`);
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }
      stars(260, H);
      const px = W * 0.76, py = H * 0.2, r = U * 0.17;
      dot(px, py, r, "#d9925f", 40);
      c.save(); c.beginPath(); c.arc(px, py, r, 0, 7); c.clip();
      for (let i = -3; i < 4; i += 2) box(px - r, py + i * r * 0.22, r * 2, r * 0.16, "rgba(120,50,90,.45)");
      c.restore();
      c.strokeStyle = "rgba(255,220,170,.75)"; c.lineWidth = r * 0.1;
      c.beginPath(); c.ellipse(px, py, r * 1.65, r * 0.4, -0.35, -0.2, Math.PI + 0.2); c.stroke();
      dot(W * 0.16, H * 0.12, U * 0.04, "#8fd8c4", 18);
    },
    field() {
      grad(0, h, ["#2a2858", "#8a4f72", "#e38a5c", "#f2bd77"]);
      dot(cx + U * 0.25, h, U * 0.12, "#ffd89a", 40);
      ridge("#76506a", h, h * 0.28, U * 0.3);
      // замок в конце дороги
      const k = U * 0.05, stone = "#3d2b48";
      box(cx - k * 1.6, h - k * 2, k * 3.2, k * 2.2, stone);
      for (const [dx, ht] of [[-2.1, 3], [-0.5, 4], [1.1, 3]]) {
        box(cx + k * dx, h - k * ht, k, k * ht, stone);
        poly("#8c3f4f", cx + k * (dx - 0.15), h - k * ht, cx + k * (dx + 0.5), h - k * (ht + 1.2), cx + k * (dx + 1.15), h - k * ht);
        box(cx + k * (dx + 0.35), h - k * (ht - 0.6), k * 0.3, k * 0.5, "#ffd27a", 8);
      }
      grad(h, H, ["#a57444", "#b98a3e", "#6f4c26"]);
      road("#8b6a52");
      c.lineWidth = 1.5;
      for (let i = 0; i < 1400; i++) {
        const t = rnd(), y = h + (H - h) * t, x = rnd() * W;
        if (Math.abs(x - cx) < half(t) + 4) continue;
        c.strokeStyle = rnd() > 0.5 ? "#d9ac55" : "#8f6a30";
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + rnd() * 4 - 2, y - 3 - t * 16); c.stroke();
      }
    },
    city() {
      grad(0, h * 1.1, ["#0d0524", "#2c0c4a", "#7a2370"]);
      stars(50, h * 0.6);
      const neon = ["#35f0ff", "#ff4fd0", "#ffe14d"];
      for (const [color, scale] of [["#2a1548", 1], ["#140a2a", 0.65]]) {
        for (let x = -10; x < W; ) {
          const w = U * (0.09 + rnd() * 0.09), ht = h * (0.3 + rnd() * 0.65) * scale;
          box(x, h - ht, w, ht + 2, color);
          for (let wy = h - ht + 6; wy < h - 6; wy += 11)
            for (let wx = x + 5; wx < x + w - 6; wx += 10)
              if (rnd() > 0.6) box(wx, wy, 4, 5, neon[(rnd() * 3) | 0]);
          if (rnd() > 0.65) box(x + w * 0.3, h - ht + 8, w * 0.18, ht * 0.4, neon[(rnd() * 3) | 0], 14);
          x += w + 3;
        }
      }
      grad(h, H, ["#241040", "#120a24", "#07040f"]);
      road("#17112a");
      for (let i = 0; i < 40; i++) {
        const y = h + rnd() * (H - h) * 0.7;
        c.globalAlpha = 0.12;
        box(rnd() * W, y, 2 + rnd() * 5, 20 + rnd() * 70, neon[i % 3], 8);
      }
      c.globalAlpha = 1;
      for (let t = 0.04; t < 1; t += 0.09 + t * 0.12) box(cx - 1 - t * 3, h + (H - h) * t, 2 + t * 6, 6 + t * 40, "#ffe14d", 8);
      for (const side of [-1, 1]) {
        c.strokeStyle = side < 0 ? "#35f0ff" : "#ff4fd0"; c.lineWidth = 3; c.shadowColor = c.strokeStyle; c.shadowBlur = 12;
        c.beginPath(); c.moveTo(cx + side * half(0), h); c.lineTo(cx + side * half(1), H); c.stroke(); c.shadowBlur = 0;
      }
    },
  };

  function paint() {
    W = cv.width = window.innerWidth;
    H = cv.height = window.innerHeight;
    h = H * 0.28;
    U = Math.min(W, H * 0.65);
    cx = W / 2;
    seed = 2027;
    const stage = document.body.dataset.gameStage;
    (scenes[stage] || scenes.winter)(); // стартовая сцена в script.js называется "planet"
  }

  new MutationObserver(paint).observe(document.body, { attributes: true, attributeFilter: ["data-game-stage"] });
  window.addEventListener("resize", paint);
  paint();
})();

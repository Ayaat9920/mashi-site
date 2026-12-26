/*
 * The site's living map: north Basra's real rivers and roads (site/map.json, built by
 * scripts/site-map-data.mjs) drawn on a canvas. Two views share it:
 *   NightMap   the dark overview behind a hero, with rides running as lines of light
 *   RouteMap   the light map in the app's own colours, with a camera that follows a car
 * The rides are an illustration on real roads, not live trips: never label them as live.
 */
(() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (t) => t * t * (3 - 2 * t);

  let loading;
  /** Reads and decodes the map once per page. */
  function load() {
    loading ??= fetch('site/map.json').then((r) => {
      if (!r.ok) throw new Error('map ' + r.status);
      return r.json();
    }).then((raw) => ({
      towns: raw.towns,
      water: Object.entries(raw.water).flatMap(([name, lines]) =>
        lines.map((l) => ({ pts: decode(l), wide: name === 'شط العرب' ? 1 : 0.62 }))),
      major: raw.major.map(decode),
      minor: raw.minor.map(decode),
      routes: raw.routes.map((r) => new Route(r)),
    }));
    return loading;
  }

  function decode(deltas) {
    const pts = new Float32Array(deltas.length);
    let x = 0, y = 0;
    for (let i = 0; i < deltas.length; i += 2) {
      pts[i] = x += deltas[i];
      pts[i + 1] = y += deltas[i + 1];
    }
    return pts;
  }

  /** A route that can be asked for the point at any share of its length. */
  class Route {
    constructor({ from, to, km, p }) {
      Object.assign(this, { from, to, km, pts: decode(p) });
      this.at = new Float32Array(this.pts.length / 2);
      for (let i = 1; i < this.at.length; i++) {
        this.at[i] = this.at[i - 1] + Math.hypot(this.pts[i * 2] - this.pts[i * 2 - 2], this.pts[i * 2 + 1] - this.pts[i * 2 - 1]);
      }
      this.length = this.at[this.at.length - 1];
    }
    point(share) {
      const d = clamp(share) * this.length;
      let lo = 0, hi = this.at.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (this.at[mid] <= d) lo = mid; else hi = mid;
      }
      const t = (d - this.at[lo]) / (this.at[hi] - this.at[lo] || 1);
      const { pts } = this;
      const x = pts[lo * 2] + (pts[hi * 2] - pts[lo * 2]) * t;
      const y = pts[lo * 2 + 1] + (pts[hi * 2 + 1] - pts[lo * 2 + 1]) * t;
      return { x, y, index: lo };
    }
    /** Direction of travel around a point, over a stretch long enough not to twitch. */
    heading(share) {
      const step = 14 / this.length;
      const a = this.point(share - step), b = this.point(share + step);
      return Math.atan2(b.y - a.y, b.x - a.x);
    }
    trace(ctx, from, to) {
      const a = this.point(from), b = this.point(to);
      ctx.moveTo(a.x, a.y);
      for (let i = a.index + 1; i <= b.index; i++) ctx.lineTo(this.pts[i * 2], this.pts[i * 2 + 1]);
      ctx.lineTo(b.x, b.y);
    }
  }

  function tracePts(ctx, pts) {
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  }

  /** Canvas sizing and a frame loop that rests when the canvas is off screen. */
  class View {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.visible = false;
      this.resize = this.resize.bind(this);
      new ResizeObserver(this.resize).observe(canvas);
      new IntersectionObserver(([e]) => {
        this.visible = e.isIntersecting;
        if (this.visible) this.wake();
      }).observe(canvas);
    }
    resize() {
      const { clientWidth: w, clientHeight: h } = this.canvas;
      if (!w || !h) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = w;
      this.h = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.stale = true;
      this.onResize?.();
      this.draw();
    }
    wake() {}
    draw() {}
  }

  /* ---------------------------------------------------------------- the night map */

  class NightMap extends View {
    constructor(canvas, { frame, reveal = true, still = false }) {
      super(canvas);
      this.frame = frame;
      this.still = still;
      this.shown = reveal && !still ? 0 : 1;
      this.time = 0;
      this.rides = [];
      this.rings = [];
      this.paused = false;
      load().then((map) => {
        this.map = map;
        if (still) this.shown = 1;
        document.fonts.load('700 16px Tajawal', 'الهارثة').finally(() => this.resize());
        this.wake();
      }).catch((e) => console.warn('[map]', e));
    }

    onResize() {
      if (!this.map) return;
      // The frame says which part of the map to show and where it sits on the canvas.
      const f = this.frame(this.w, this.h);
      this.cam = { s: f.scale, x: f.at[0] * this.w - f.centre[0] * f.scale, y: f.at[1] * this.h - f.centre[1] * f.scale };
      this.labels = f.labels ?? 16;
      this.labelsFrom = f.labelsFrom ?? 0;
      this.base = document.createElement('canvas');
      this.base.width = this.canvas.width;
      this.base.height = this.canvas.height;
      const ctx = this.base.getContext('2d');
      this.place(ctx);
      ctx.lineCap = ctx.lineJoin = 'round';
      const px = 1 / this.cam.s;
      const stroke = (lines, style, width, get = (l) => l) => {
        ctx.beginPath();
        for (const l of lines) tracePts(ctx, get(l));
        ctx.strokeStyle = style;
        ctx.lineWidth = width * px;
        ctx.stroke();
      };
      const z = clamp(this.cam.s / 0.14, 0.6, 2.4);
      for (const river of this.map.water) {
        for (const [style, width] of [['rgba(122,146,240,.10)', 26], ['rgba(122,146,240,.20)', 13], ['#7E93E6', 5]]) {
          stroke([river.pts], style, width * river.wide * z);
        }
      }
      stroke(this.map.minor, 'rgba(196,182,250,.30)', 0.7 * Math.sqrt(z));
      stroke(this.map.major, 'rgba(222,213,255,.72)', 1.25 * Math.sqrt(z));
    }

    place(ctx) {
      const { s, x, y } = this.cam;
      ctx.setTransform(s * this.dpr, 0, 0, s * this.dpr, x * this.dpr, y * this.dpr);
    }

    wake() {
      if (this.running || this.still || this.paused || !this.map || !this.visible) return;
      this.running = true;
      let last = performance.now();
      const tick = (now) => {
        if (!this.visible || this.paused) { this.running = false; return; }
        this.step(Math.min(0.05, (now - last) / 1000));
        last = now;
        this.draw();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    setPaused(paused) {
      this.paused = paused;
      this.wake();
    }

    step(dt) {
      this.time += dt;
      this.shown = Math.min(1, this.shown + dt / 2.6);
      if (this.shown > 0.55 && this.rides.length < 4 && this.time > (this.next ?? 0)) {
        this.turn = ((this.turn ?? -1) + 1) % (this.map.routes.length * 2);
        const route = this.map.routes[(this.turn * 3) % this.map.routes.length];
        this.rides.push({ route, back: this.turn >= this.map.routes.length, t: 0, speed: 330 / route.length });
        this.next = this.time + 1.5;
      }
      for (const r of this.rides) {
        r.t += dt * r.speed;
        if (r.t >= 1 && !r.done) {
          r.done = true;
          this.rings.push({ ...r.route.point(r.back ? 0 : 1), age: 0 });
        }
      }
      this.rides = this.rides.filter((r) => r.t < 1.25);
      for (const ring of this.rings) ring.age += dt;
      this.rings = this.rings.filter((r) => r.age < 1.8);
    }

    draw() {
      if (!this.base || !this.cam) return;
      const { ctx, dpr } = this;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const heart = this.map.towns.qurna.p;
      const hx = heart[0] * this.cam.s + this.cam.x, hy = heart[1] * this.cam.s + this.cam.y;
      ctx.drawImage(this.base, 0, 0);
      if (this.shown < 1) {
        // The network lights up outward from al-Qurna, where the two rivers meet.
        const reach = Math.hypot(Math.max(hx, this.w - hx), Math.max(hy, this.h - hy)) * 1.15;
        const r = smooth(this.shown) * reach + 1;
        const g = ctx.createRadialGradient(hx * dpr, hy * dpr, r * 0.72 * dpr, hx * dpr, hy * dpr, r * dpr);
        g.addColorStop(0, '#000');
        g.addColorStop(1, 'transparent');
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.globalCompositeOperation = 'source-over';
      }
      this.place(ctx);
      ctx.lineCap = ctx.lineJoin = 'round';
      const px = 1 / this.cam.s;
      if (this.still) {
        ctx.beginPath();
        for (const r of this.map.routes) r.trace(ctx, 0, 1);
        ctx.strokeStyle = 'rgba(247,194,21,.75)';
        ctx.lineWidth = 2 * px;
        ctx.stroke();
      }
      for (const ride of this.rides) this.drawRide(ctx, ride, px);
      for (const ring of this.rings) {
        const t = ring.age / 1.8;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, (6 + 26 * (1 - (1 - t) ** 3)) * px, 0, TAU);
        ctx.strokeStyle = `rgba(247,194,21,${0.7 * (1 - t)})`;
        ctx.lineWidth = 2 * px;
        ctx.stroke();
      }
      this.drawTowns(ctx);
    }

    drawRide(ctx, { route, back, t }, px) {
      const at = (v) => (back ? 1 - v : v);
      const head = Math.min(t, 1);
      const span = (a, b) => (back ? [at(b), at(a)] : [a, b]);
      const fade = t > 1 ? 1 - (t - 1) / 0.25 : 1;
      // The ride's way so far stays faintly lit behind it, then goes out after arrival.
      ctx.beginPath();
      route.trace(ctx, ...span(0, head));
      ctx.strokeStyle = `rgba(247,194,21,${0.26 * fade})`;
      ctx.lineWidth = 2 * px;
      ctx.stroke();
      if (t >= 1) return;
      const TAIL = 0.16, N = 10;
      for (let i = 0; i < N; i++) {
        const a = head - TAIL * (1 - i / N), b = head - TAIL * (1 - (i + 1) / N);
        if (b <= 0) continue;
        ctx.beginPath();
        route.trace(ctx, ...span(Math.max(0, a), b));
        ctx.strokeStyle = `rgba(255,209,64,${((i + 1) / N) ** 1.6})`;
        ctx.lineWidth = (1.4 + (1.8 * i) / N) * px;
        ctx.stroke();
      }
      const p = route.point(at(head));
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 15 * px);
      glow.addColorStop(0, 'rgba(255,226,130,.75)');
      glow.addColorStop(1, 'rgba(247,194,21,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15 * px, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#FFF6D6';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2 * px, 0, TAU);
      ctx.fill();
    }

    drawTowns(ctx) {
      const alpha = clamp((this.shown - 0.45) / 0.35);
      if (!alpha || !this.labels) return;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${this.labels}px Tajawal, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      for (const [id, { name, p }] of Object.entries(this.map.towns)) {
        const x = p[0] * this.cam.s + this.cam.x, y = p[1] * this.cam.s + this.cam.y;
        if (y < this.labelsFrom) continue;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, TAU);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(28,21,56,.85)';
        ctx.lineJoin = 'round';
        const left = id === 'madina' || id === 'dayr' || id === 'sharish' || id === 'thughr';
        // A label that would run off its side of the canvas goes to the other side.
        const room = ctx.measureText(name).width + 18;
        const onLeft = left ? x > room : x + room > this.w;
        ctx.textAlign = onLeft ? 'right' : 'left';
        const tx = x + (onLeft ? -12 : 12), ty = y + (id === 'sharish' ? 5 : id === 'qurna' ? -3 : 0);
        ctx.strokeText(name, tx, ty);
        ctx.fillText(name, tx, ty);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ---------------------------------------------------------------- the ride's map */

  const CELL = 420;

  class RouteMap extends View {
    /** `state` is what to show; change it and call draw(): route, drawn, car, cam. */
    constructor(canvas, { route: [from, to], onReady }) {
      super(canvas);
      this.state = { drawn: 0, car: null, start: 1, end: 0, cam: null };
      load().then((map) => {
        this.map = map;
        this.route = map.routes.find((r) => r.from === from && r.to === to);
        this.index();
        onReady?.(this);
        this.resize();
      }).catch((e) => console.warn('[map]', e));
    }

    /** Roads filed by the squares they touch, so a frame draws only what is in view. */
    index() {
      this.cells = new Map();
      const file = (pts, kind) => {
        const seen = new Set();
        for (let i = 0; i < pts.length; i += 2) {
          const key = `${Math.floor(pts[i] / CELL)},${Math.floor(pts[i + 1] / CELL)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!this.cells.has(key)) this.cells.set(key, { major: [], minor: [] });
          this.cells.get(key)[kind].push(pts);
        }
      };
      this.map.major.forEach((p) => file(p, 'major'));
      this.map.minor.forEach((p) => file(p, 'minor'));
    }

    /**
     * The roads and rivers around the camera, painted once a little wider than the view
     * and reused while the camera moves: stroking thousands of roads on every frame is
     * far too slow for a phone.
     */
    paintBase({ x, y, s }) {
      const d = this.dpr;
      const w = this.w * 1.5, h = this.h * 1.5;
      const base = (this.base ??= { canvas: document.createElement('canvas') });
      base.canvas.width = Math.round(w * d);
      base.canvas.height = Math.round(h * d);
      Object.assign(base, { s, left: x - w / 2 / s, top: y - h / 2 / s, wide: w / s, high: h / s });
      const ctx = base.canvas.getContext('2d');
      ctx.fillStyle = '#F1F1EF';
      ctx.fillRect(0, 0, base.canvas.width, base.canvas.height);
      ctx.setTransform(s * d, 0, 0, s * d, -base.left * s * d, -base.top * s * d);
      ctx.lineCap = ctx.lineJoin = 'round';
      const major = new Set(), minor = new Set();
      for (let cx = Math.floor(base.left / CELL); cx <= Math.floor((base.left + base.wide) / CELL); cx++) {
        for (let cy = Math.floor(base.top / CELL); cy <= Math.floor((base.top + base.high) / CELL); cy++) {
          const cell = this.cells.get(`${cx},${cy}`);
          if (!cell) continue;
          cell.major.forEach((p) => major.add(p));
          cell.minor.forEach((p) => minor.add(p));
        }
      }
      const z = clamp(s / 0.6, 0.35, 2.2);
      const road = (path, style, width) => { ctx.strokeStyle = style; ctx.lineWidth = width / s; ctx.stroke(path); };
      for (const river of this.map.water) {
        const path = new Path2D();
        tracePts(path, river.pts);
        road(path, '#A9D3F2', 34 * river.wide * z);
      }
      const minorPath = new Path2D(), majorPath = new Path2D();
      minor.forEach((p) => tracePts(minorPath, p));
      major.forEach((p) => tracePts(majorPath, p));
      // From far away a lane is one thin line; its two edges only show up close.
      if (s < 0.42) {
        road(minorPath, '#DFE0E3', 1);
        road(majorPath, '#C2C6CC', 9.5 * z);
      } else {
        road(minorPath, '#DADCE0', 3.4 * z);
        road(majorPath, '#C2C6CC', 9.5 * z);
        road(minorPath, '#FFFFFF', 2 * z);
      }
      road(majorPath, '#FFFFFF', 7 * z);
    }

    draw() {
      const { ctx, state, route } = this;
      if (!route || !state.cam || !this.w) return;
      const { x, y, s } = state.cam;
      const [ax, ay] = state.cam.at ?? [0.5, 0.5];
      const d = this.dpr;
      const view = { left: x - (ax * this.w) / s, top: y - (ay * this.h) / s, wide: this.w / s, high: this.h / s };
      const b = this.base;
      const covers = b && !this.stale && s / b.s < 1.5 && s / b.s > 0.6 &&
        view.left >= b.left && view.top >= b.top &&
        view.left + view.wide <= b.left + b.wide && view.top + view.high <= b.top + b.high;
      if (!covers) {
        this.paintBase({ x: view.left + view.wide / 2, y: view.top + view.high / 2, s });
        this.stale = false;
      }
      const { base } = this;
      const px = 1 / s;
      const stroke = (style, width) => { ctx.strokeStyle = style; ctx.lineWidth = width * px; ctx.stroke(); };
      ctx.setTransform(s * d, 0, 0, s * d, -view.left * s * d, -view.top * s * d);
      ctx.drawImage(base.canvas, base.left, base.top, base.wide, base.high);
      ctx.lineCap = ctx.lineJoin = 'round';

      if (state.drawn > 0) {
        const from = state.car == null ? 0 : state.car;
        if (state.drawn > from) {
          ctx.beginPath();
          route.trace(ctx, from, state.drawn);
          stroke('#FFFFFF', 10);
          stroke('#1F1B2D', 6);
        }
        if (state.car) {
          ctx.beginPath();
          route.trace(ctx, 0, state.car);
          stroke('rgba(31,27,45,.28)', 6);
        }
      }
      if (state.start > 0) this.pin(ctx, route.point(0), state.start, px, 'start');
      if (state.end > 0) this.pin(ctx, route.point(1), state.end, px, 'end');
      if (state.car != null) this.car(ctx, px);
    }

    /** The app's own two marks: a ring where the ride starts, a yellow square where it ends. */
    pin(ctx, p, size, px, kind) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(size * px, size * px);
      ctx.beginPath();
      if (kind === 'start') ctx.arc(0, 0, 11, 0, TAU);
      else ctx.rect(-11, -11, 22, 22);
      ctx.fillStyle = kind === 'start' ? '#fff' : '#F7C215';
      ctx.shadowColor = 'rgba(31,27,45,.3)';
      ctx.shadowBlur = 12 * this.dpr;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = kind === 'start' ? 7 : 4;
      ctx.strokeStyle = kind === 'start' ? '#58499D' : '#fff';
      ctx.stroke();
      ctx.restore();
    }

    car(ctx, px) {
      const { route, state } = this;
      const p = route.point(state.car);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(px, px);
      ctx.rotate(route.heading(state.car));
      ctx.shadowColor = 'rgba(31,27,45,.35)';
      ctx.shadowBlur = 14 * this.dpr;
      ctx.shadowOffsetY = 3 * this.dpr;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(-24, -12, 48, 24, 9);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#58499D';
      ctx.beginPath();
      ctx.roundRect(-24, -12, 17, 24, [9, 0, 0, 9]);
      ctx.fill();
      ctx.fillStyle = '#2E2748';
      ctx.beginPath();
      ctx.roundRect(4, -9, 7, 18, 3);
      ctx.roundRect(-14, -8.5, 5, 17, 2);
      ctx.fill();
      ctx.fillStyle = '#F7C215';
      ctx.fillRect(21, -9, 3, 5);
      ctx.fillRect(21, 4, 3, 5);
      ctx.restore();
    }
  }

  window.MashiMap = { NightMap, RouteMap, clamp, smooth };
})();

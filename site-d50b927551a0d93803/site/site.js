/*
 * Motion for the two site pages. Everything is readable without it: the pages are laid
 * out in full by CSS, and `motion` on <html> (set only when motion is welcome) turns on
 * the pinned scenes. GSAP and ScrollTrigger are self-hosted in site/lib.
 */
(() => {
  const { NightMap, RouteMap, clamp, smooth } = window.MashiMap;
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = !calm && window.gsap && window.ScrollTrigger;
  root.classList.toggle('motion', Boolean(motion));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ---------- the header ---------- */
  const top = $('.top');
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY;
    top.classList.toggle('is-solid', y > innerHeight * 0.82);
    top.classList.toggle('is-away', y > lastY && y > innerHeight * 0.4);
    lastY = y;
  }, { passive: true });
  top.addEventListener('focusin', () => top.classList.remove('is-away'));

  /* ---------- the night map ---------- */
  // Map units are 10 m. The frame differs per page and per screen shape.
  const FRAMES = {
    home: (w, h) => w > 900
      ? { scale: Math.min((h * 0.98) / 5900, (w * 0.62) / 5300), centre: [4250, 4500], at: [0.31, 0.55], labels: 17 }
      : { scale: w / 5700, centre: [4080, 4350], at: [0.5, 0.745], labels: h < 780 ? 0 : 14 },
    about: (w, h) => w > 900
      ? { scale: h / 5600, centre: [4250, 4400], at: [0.27, 0.5], labels: 17 }
      : { scale: w / 5700, centre: [4080, 4350], at: [0.5, 0.8], labels: 14 },
    partners: (w, h) => w > 900
      ? { scale: h / 3500, centre: [3650, 3850], at: [0.3, 0.52], labels: 18 }
      : { scale: w / 3300, centre: [3500, 3700], at: [0.5, 0.78], labels: h < 780 ? 0 : 14, labelsFrom: h * 0.62 },
  };
  const night = $('canvas[data-night]');
  if (night) {
    const map = new NightMap(night, { frame: FRAMES[night.dataset.night], still: calm });
    const pause = $('.pause');
    if (pause) pause.hidden = calm;
    pause?.addEventListener('click', () => {
      const paused = !map.paused;
      map.setPaused(paused);
      pause.setAttribute('aria-pressed', String(paused));
      pause.setAttribute('aria-label', paused ? 'تشغيل حركة الخريطة' : 'إيقاف حركة الخريطة');
    });
  }

  /* ---------- small maps with a car on a real road ---------- */
  for (const canvas of $$('canvas[data-route]')) {
    const LAP = 90000, scale = Number(canvas.dataset.scale) || 0.62;
    const at = canvas.dataset.at && innerWidth > 900 ? canvas.dataset.at.split(',').map(Number) : [0.5, 0.5];
    let start = null;
    const place = (t) => {
      const p = map.route.point(t);
      map.state = { drawn: 1, start: 0, end: 0, car: t, cam: { x: p.x, y: p.y, s: scale, at } };
    };
    const run = () => {
      if (map.running) return;
      map.running = true;
      requestAnimationFrame(function tick(now) {
        if (!map.visible) { map.running = false; start = null; return; }
        start ??= now - ((map.state.car ?? 0.05) - 0.05) * LAP;
        place(0.05 + (((now - start) / LAP) % 0.9));
        map.draw();
        requestAnimationFrame(tick);
      });
    };
    const map = new RouteMap(canvas, {
      route: canvas.dataset.route.split(','),
      onReady: () => { place(0.42); if (!calm) run(); },
    });
    map.wake = () => { if (map.route && !calm) run(); };
  }

  /* ---------- the menu ---------- */
  const menu = $('.menu'), opener = $('.top .burger');
  opener.setAttribute('role', 'button');
  opener.setAttribute('aria-haspopup', 'dialog');
  const openMenu = (e) => { e.preventDefault(); menu.showModal(); };
  opener.addEventListener('click', openMenu);
  opener.addEventListener('keydown', (e) => { if (e.key === ' ') openMenu(e); });
  $('.burger', menu).addEventListener('click', () => menu.close());
  // A link to a place on this same page has to close the menu to show it.
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.close(); });

  /* ---------- the partner form: it writes the message, the sender sends it ---------- */
  const form = $('form.partner');
  if (form) {
    form.noValidate = true;
    const status = $('.hint', form);
    const complain = (field) => {
      const bad = !field.checkValidity() || (field.required && !field.value.trim());
      let note = field.parentElement.querySelector('.error');
      if (bad && !note) {
        note = Object.assign(document.createElement('p'), { className: 'error', id: field.id + '-error' });
        field.after(note);
      }
      if (note) note.textContent = !bad ? '' : field.type === 'email' ? 'اكتب البريد بصيغة صحيحة، مثل name@company.com' : field.tagName === 'SELECT' ? 'اختر نوع الشراكة' : 'هذا الحقل مطلوب';
      field.setAttribute('aria-invalid', String(bad));
      if (note) field.setAttribute('aria-describedby', note.id);
      return bad;
    };
    const fields = $$('input, select, textarea', form);
    fields.forEach((f) => f.addEventListener('input', () => { if (f.getAttribute('aria-invalid') === 'true') complain(f); }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = fields.filter(complain);
      if (bad.length) { bad[0].focus(); return; }
      const text = fields.filter((f) => f.value.trim())
        .map((f) => `${f.name}: ${f.tagName === 'SELECT' ? f.selectedOptions[0].text : f.value.trim()}`).join('\n');
      const mail = e.submitter?.value === 'mail';
      const body = encodeURIComponent(`طلب شراكة مع ماشي\n${text}`);
      if (mail) location.href = `mailto:mashiapp.iq@gmail.com?subject=${encodeURIComponent('شراكة مع ماشي')}&body=${body}`;
      else window.open(`https://wa.me/9647756747909?text=${body}`, '_blank', 'noopener');
      status.textContent = mail ? 'الرسالة جاهزة في تطبيق البريد. يبقى أن ترسلها.' : 'الرسالة جاهزة في واتساب. يبقى أن ترسلها.';
    });
    $$('[data-kind]').forEach((a) => a.addEventListener('click', () => { form.elements['f-kind'].value = a.dataset.kind; }));
  }

  if (!motion) return;
  const { gsap, ScrollTrigger, SplitText } = window;
  gsap.registerPlugin(ScrollTrigger, SplitText);
  gsap.defaults({ ease: 'power3.out', duration: 0.9 });

  /* ---------- headings rise line by line, once ---------- */
  // Lines only: splitting Arabic into letters would break the joins.
  document.fonts.ready.then(() => {
    for (const el of $$('[data-rise]')) {
      const hero = el.closest('.hero, .opener');
      SplitText.create(el, {
        type: 'lines', mask: 'lines', linesClass: 'line', autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, {
          yPercent: 115, duration: 1.15, ease: 'power4.out', stagger: 0.11, delay: hero ? 0.15 : 0,
          scrollTrigger: hero ? undefined : { trigger: el, start: 'top 86%', once: true },
          onStart: () => el.classList.add('is-on'),
        }),
      });
      el.classList.add('is-on');
    }
    ScrollTrigger.refresh();
  });
  gsap.from('[data-after]', { autoAlpha: 0, y: 18, stagger: 0.12, delay: 0.75 });
  if ($('.hero')) gsap.to('.hero .inner', { yPercent: -14, autoAlpha: 0.1, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom 25%', scrub: true } });
  if ($('.hero')) gsap.to('.hero canvas', { scale: 1.12, yPercent: 7, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });

  /* ---------- pictures open like a window; lists draw their rule ---------- */
  for (const el of $$('[data-open]')) {
    gsap.from(el, {
      clipPath: 'inset(12% 9% 12% 9% round 44px)', y: 50, duration: 1.3, clearProps: 'clipPath,transform',
      scrollTrigger: { trigger: el, start: 'top 82%', once: true },
    });
  }
  for (const list of $$('[data-rows]')) {
    gsap.from(list.children, {
      '--rule': 0, duration: 1.1, stagger: 0.12,
      scrollTrigger: { trigger: list, start: 'top 80%', once: true },
    });
  }

  /* ---------- the price statement lights up as it is read ---------- */
  for (const el of $$('[data-read]')) {
    const split = SplitText.create(el, { type: 'words' });
    gsap.fromTo(split.words, { opacity: 0.17 }, {
      opacity: 1, ease: 'none', stagger: 0.5, duration: 1,
      scrollTrigger: { trigger: el, start: 'top 74%', end: 'bottom 48%', scrub: 0.6 },
    });
  }

  $$('.talks .phone, .pair .phone').forEach((el, i) => gsap.fromTo(el, { y: i ? 130 : 60 }, {
    y: i ? -50 : -20, ease: 'none', scrollTrigger: { trigger: el.closest('section'), start: 'top bottom', end: 'bottom top', scrub: 0.8 },
  }));
  if ($('.bird')) gsap.from('.bird', { x: -120, y: 90, rotation: -7, autoAlpha: 0, duration: 1.8, ease: 'power3.out' });

  /* ---------- joining: the road is drawn from stop to stop ---------- */
  const stops = $('.stops');
  if (stops) {
    const items = [...stops.children];
    gsap.fromTo(stops, { '--way': 0 }, {
      '--way': 1, ease: 'none',
      scrollTrigger: {
        trigger: stops, start: 'top 72%', end: 'bottom 45%', scrub: 0.6,
        onUpdate: ({ progress }) => items.forEach((el, i) => el.classList.toggle('is-on', progress >= i / (items.length - 1) - 0.02)),
      },
    });
  }

  /* ---------- one ride, followed on the real road from ad-Dayr to al-Qurna ---------- */
  const journey = $('.journey');
  if (journey) {
    const steps = $$('.step', journey), screens = $$('.phone img', journey);
    const map = new RouteMap($('canvas', journey), { route: ['dayr', 'qurna'], onReady: () => show(progress) });
    const range = (p, a, b) => clamp((p - a) / (b - a));
    let progress = 0, active = -1;
    const mix = (a, b, t) => a + (b - a) * t;

    function show(p) {
      progress = p;
      const step = p < 0.24 ? 0 : p < 0.5 ? 1 : p < 0.86 ? 2 : 3;
      if (step !== active) {
        active = step;
        steps.forEach((el, i) => el.classList.toggle('is-now', i === step));
        screens.forEach((el, i) => el.classList.toggle('is-now', i === Math.min(step, screens.length - 1)));
      }
      const { route } = map;
      if (!route || !map.w) return;
      const wide = map.w > 900;
      const near = wide ? 1.15 : 0.8;
      const a = route.point(0), b = route.point(1);
      const far = Math.min((map.h * (wide ? 0.68 : 0.34)) / Math.abs(b.y - a.y), 0.6);
      const out = smooth(range(p, 0.2, 0.36)), back = smooth(range(p, 0.48, 0.6));
      // The whole route needs the middle of the screen, clear of the phone.
      const at = wide ? [mix(mix(0.4, 0.5, out), 0.4, back), 0.52] : [0.5, 0.46];
      const car = p < 0.5 ? null : smooth(range(p, 0.52, 0.88));
      const c = route.point(car ?? 0);
      const follow = { x: c.x, y: c.y };
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      map.state = {
        start: smooth(range(p, 0.01, 0.09)),
        drawn: smooth(range(p, 0.27, 0.44)),
        end: smooth(range(p, 0.4, 0.46)),
        car,
        cam: {
          at,
          s: Math.exp(mix(mix(Math.log(near), Math.log(far), out), Math.log(near * 0.8), back)),
          x: mix(mix(a.x, middle.x, out), follow.x, back),
          y: mix(mix(a.y, middle.y, out), follow.y, back),
        },
      };
      map.draw();
    }
    map.onResize = () => { if (map.route) requestAnimationFrame(() => show(progress)); };
    const cursor = { p: 0 };
    gsap.to(cursor, {
      p: 1, ease: 'none', onUpdate: () => show(cursor.p),
      scrollTrigger: { trigger: journey, start: 'top top', end: 'bottom bottom', scrub: 0.7 },
    });
    show(0);
  }

  /* ---------- partners: where the money goes ---------- */
  const flow = $('.flow');
  if (flow) {
    const stage = $('.stage', flow), token = $('.token', flow), steps = $$('.step', flow);
    const node = (name) => {
      const r = $(`.node[data-node="${name}"]`, stage).getBoundingClientRect(), s = stage.getBoundingClientRect();
      return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
    };
    const money = (n) => Math.round(n).toLocaleString('en-US');
    const purse = { rider: 0, captain: 0 };
    const write = () => {
      $('[data-purse=rider]', stage).textContent = money(purse.rider);
      $('[data-purse=captain]', stage).textContent = money(purse.captain);
    };
    const step = (i) => steps.forEach((el, n) => el.classList.toggle('is-now', n === i));
    let tl;
    const build = () => {
      tl?.scrollTrigger?.kill();
      tl?.kill();
      Object.assign(purse, { rider: 0, captain: 0 });
      // The amount rides the drawn curve: the same quadratic as its wire in the SVG.
      const go = (from, to, label, at) => {
        const a = node(from), b = node(to), side = [from, to].includes('rider') ? 0.84 : 0.16;
        const turn = { x: stage.clientWidth * side, y: stage.clientHeight * ([from, to].includes('partner') ? 0.14 : 0.86) };
        const ride = { t: 0 };
        const move = () => {
          const { t } = ride, u = 1 - t;
          token.textContent = label;
          gsap.set(token, { x: u * u * a.x + 2 * u * t * turn.x + t * t * b.x, y: u * u * a.y + 2 * u * t * turn.y + t * t * b.y });
        };
        tl.to(ride, { t: 1, duration: 0.6, ease: 'power1.inOut', onUpdate: move }, at + 0.06)
          .fromTo(token, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.05, immediateRender: false }, at + 0.06)
          .to(token, { autoAlpha: 0, duration: 0.05 }, at + 0.62);
      };
      gsap.set(token, { xPercent: -50, yPercent: -50, x: 0, y: 0, autoAlpha: 0 });
      tl = gsap.timeline({
        defaults: { ease: 'power1.inOut' },
        scrollTrigger: {
          trigger: flow, start: 'top top', end: 'bottom bottom', scrub: 0.6,
          onUpdate: (self) => step(Math.min(3, Math.floor(self.progress * 4))),
        },
      });
      const wire = (name, at) => tl.fromTo(`.wire[data-wire="${name}"]`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.35 }, at);
      const count = (vars, at) => tl.to(purse, { ...vars, duration: 0.3, onUpdate: write }, at);
      wire('partner-rider', 0);
      go('partner', 'rider', '20,000', 0.05);
      count({ rider: 20000 }, 0.65);
      wire('rider-mashi', 1);
      go('rider', 'mashi', '5,000', 1.05);
      wire('mashi-captain', 2);
      go('mashi', 'captain', '5,000', 2.05);
      count({ rider: 15000 }, 2.1);
      count({ captain: 5000 }, 2.65);
      wire('captain-partner', 3);
      go('captain', 'partner', '5,000', 3.05);
      count({ captain: 0 }, 3.1);
      tl.to({}, { duration: 0.1 }, 3.9);
      write();
      step(0);
    };
    document.fonts.ready.then(build);
    let width = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; build(); } });
  }
})();

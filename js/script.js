/* ===== WHAT'S THE PLAN? — Hero scripts ===== */

/* --- 1) Paint-splash generator + CTA smooth scroll --- */
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const COLORS = {
    cyan: "#12c2f0", turq: "#19d3c5", yellow: "#ffc21a",
    orange: "#ff8a1f", pink: "#ff2e93", purple: "#8a4dff"
  };
  const PALETTE = Object.values(COLORS);

  /* deterministic RNG so the splash is identical on every load */
  const mulberry = (a) => () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rand = mulberry(11);
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;

  const C = 500, R = 352, TAU = Math.PI * 2;
  /* organic, irregular radius around the photo */
  const radius = (t) =>
    R * (1 + 0.05 * Math.sin(3 * t + 0.6) + 0.032 * Math.sin(5 * t + 2.1) + 0.018 * Math.sin(8 * t + 1.2));
  const pt = (t, r) => [C + Math.cos(t) * r, C + Math.sin(t) * r];
  const f = (n) => n.toFixed(1);

  const el = (name, attrs = {}, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  /* 1) photo mask — irregular blob */
  const blob = [];
  const N = 160;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * TAU;
    const [x, y] = pt(t, radius(t) * 0.985);
    blob.push((i ? "L" : "M") + f(x) + " " + f(y));
  }
  document.getElementById("blobPath").setAttribute("d", blob.join(" ") + "Z");

  /* 2) brush rings wrapped around the photo */
  const gRings = document.getElementById("g-rings");
  const rings = [
    { c: COLORS.cyan,   s: 1.035, a: -0.4, l: 5.3, w: 26 },
    { c: COLORS.pink,   s: 1.065, a: 1.2,  l: 3.7, w: 22 },
    { c: COLORS.yellow, s: 1.05,  a: 3.0,  l: 3.5, w: 24 },
    { c: COLORS.turq,   s: 1.0,   a: 0.2,  l: 4.8, w: 14 },
    { c: COLORS.orange, s: 1.085, a: 4.4,  l: 1.9, w: 16 },
    { c: COLORS.purple, s: 1.02,  a: 2.2,  l: 2.7, w: 10 },
    { c: COLORS.cyan,   s: 1.11,  a: 5.0,  l: 2.3, w: 8  },
    { c: COLORS.pink,   s: 0.995, a: 3.9,  l: 1.9, w: 9  },
  ];
  rings.forEach((ring, idx) => {
    /* each ring = main stroke + two thinner companions, so it reads as a dragged brush, not a clean line */
    [[0, 1, 1], [0.38, 0.55, 0.9], [-0.34, 0.4, 0.78]].forEach(([off, wScale, lScale], k) => {
      const steps = Math.max(24, Math.round(ring.l * 22 * lScale));
      const phase = rand() * 6;
      let d = "";
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const t = ring.a + ring.l * lScale * u + (k ? 0.1 * k : 0);
        const wob = 9 * Math.sin(4 * t + phase) + 5 * Math.sin(9 * t + phase * 2);
        const [x, y] = pt(t, radius(t) * ring.s + wob + off * ring.w);
        d += (i ? "L" : "M") + f(x) + " " + f(y);
      }
      el("path", {
        d, pathLength: 1, fill: "none", stroke: ring.c,
        "stroke-width": f(ring.w * wScale), "stroke-linecap": "round", "stroke-linejoin": "round",
        style: `--d:${(0.05 + idx * 0.05 + k * 0.03).toFixed(2)}s`,
        opacity: k ? 0.9 : 1
      }, gRings);
    });
  });

  /* 3) radiating streaks (tapered, branching like a spider web) */
  const gStreaks = document.getElementById("g-streaks");
  const gDots = document.getElementById("g-dots");
  const bursts = [];
  const STREAKS = 40;
  for (let i = 0; i < STREAKS; i++) {
    const t = (i / STREAKS) * TAU + (rand() - 0.5) * 0.12;
    bursts.push(t);
    const r0 = radius(t) * (1.05 + rand() * 0.06);
    const len = R * (0.1 + Math.pow(rand(), 1.4) * 0.3);
    const w = 3 + rand() * 8;
    const bend = (rand() - 0.5) * 0.12;
    const [bx, by] = pt(t - w / 600, r0), [cx, cy] = pt(t + w / 600, r0);
    const [tx, ty] = pt(t + bend, Math.min(r0 + len, 498));
    const [mx, my] = pt(t + bend * 0.4, r0 + len * 0.55);
    const color = PALETTE[Math.floor(rand() * PALETTE.length)];
    const delay = (0.25 + rand() * 0.45).toFixed(2) + "s";

    el("path", {
      d: `M${f(bx)} ${f(by)} Q${f(mx)} ${f(my)} ${f(tx)} ${f(ty)} Q${f(mx + 1.5)} ${f(my + 1.5)} ${f(cx)} ${f(cy)}Z`,
      fill: color, class: "pop", style: `--d:${delay}`
    }, gStreaks);

    /* end drop */
    const [ex, ey] = pt(t + bend, Math.min(r0 + len + 6 + rand() * 10, 500));
    el("circle", { cx: f(ex), cy: f(ey), r: f(2.5 + rand() * 4.5), fill: color, class: "pop", style: `--d:${delay}` }, gStreaks);

    /* thin branches */
    if (len > R * 0.2) {
      const branches = 1 + Math.floor(rand() * 2);
      for (let b = 0; b < branches; b++) {
        const side = rand() < 0.5 ? -1 : 1;
        const [sx, sy] = pt(t + bend * 0.5, r0 + len * (0.4 + rand() * 0.2));
        const ang = t + side * (0.28 + rand() * 0.3);
        const bl = len * (0.35 + rand() * 0.25);
        el("path", {
          d: `M${f(sx)} ${f(sy)} L${f(sx + Math.cos(ang) * bl)} ${f(sy + Math.sin(ang) * bl)}`,
          stroke: color, "stroke-width": f(1.6 + rand() * 2.2), "stroke-linecap": "round", fill: "none",
          class: "pop", style: `--d:${delay}`
        }, gStreaks);
      }
    }
  }

  /* 4) droplets, clustered around the bursts */
  for (let i = 0; i < 190; i++) {
    const clustered = rand() < 0.72;
    const t = clustered ? bursts[Math.floor(rand() * bursts.length)] + gauss() * 0.12 : rand() * TAU;
    const dist = Math.min(radius(t) * (1.1 + Math.pow(rand(), 1.7) * 0.38), 500);
    const [x, y] = pt(t, dist);
    const r = 1.8 + Math.pow(rand(), 2.4) * 11;
    el("circle", {
      cx: f(x), cy: f(y), r: f(r),
      fill: PALETTE[Math.floor(rand() * PALETTE.length)],
      class: "pop", style: `--d:${(0.3 + rand() * 0.6).toFixed(2)}s`
    }, gDots);
  }
})();

/* ---------- CTA: smooth scroll to the target section ---------- */
document.querySelectorAll("[data-scroll]").forEach((a) => {
  a.addEventListener("click", (e) => {
    const id = a.getAttribute("href");
    const target = id && id.startsWith("#") ? document.querySelector(id) : null;
    if (!target) return;                                   // real URLs (e.g. "/outings") behave normally
    e.preventDefault();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", id);
  });
});

/* --- 2) Hero motion: hand-drawn underlines + paper plane --- */
(() => {
  /* timings in ms — tweak here */
  const CFG = {
    underlineDuration: 900,
    underlineStart: 350,      // first underline starts this long after the hero appears
    underlineStagger: 250,    // second underline starts this long after the first starts
    planeDuration: 2000
  };

  const hero = document.getElementById("hero");
  if (!hero) return;
  const lines = [...hero.querySelectorAll(".draw-line")];
  const plane = hero.querySelector(".doodle--plane");
  const trail = plane && plane.querySelector(".plane-trail");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const mobile = matchMedia("(max-width: 900px)").matches;
  if (reduce || mobile) {              /* show the final state without a frame loop */
    lines.forEach((l) => (l.style.strokeDashoffset = "0"));
    if (plane) plane.style.opacity = "1";
    if (trail) trail.style.opacity = "1";
    return;
  }

  /* ---------- 1) hand-drawn underlines, left -> right ---------- */
  function drawUnderlines() {
    lines.forEach((path, i) => {
      const anim = path.animate(
        [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        {
          duration: CFG.underlineDuration,
          delay: CFG.underlineStart + i * CFG.underlineStagger,
          easing: "cubic-bezier(.55,.05,.25,1)",   // soft start, confident sweep, gentle lift-off
          fill: "both"
        }
      );
      anim.finished.then(() => { path.style.strokeDashoffset = "0"; anim.cancel(); }).catch(() => {});
    });
  }

  /* ---------- 2) paper plane: curved flight, banking, then idle float ---------- */
  const bez  = (a, b, c, d, t) => { const u = 1 - t; return u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*d; };
  const dbez = (a, b, c, d, t) => { const u = 1 - t; return 3*u*u*(b-a) + 6*u*t*(c-b) + 3*t*t*(d-c); };
  const deg  = (r) => (r * 180) / Math.PI;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);

  let visible = true;
  function flyPlane() {
    if (!plane) return;
    plane.style.transform = "none";
    const hr = hero.getBoundingClientRect(), pr = plane.getBoundingClientRect();
    const L = pr.left - hr.left, w = pr.width;

    /* path is relative to the plane's final spot (0,0): enters from beyond the left edge,
       slightly lower, dips a little, then climbs into place */
    const X = [-(L + w + 80), -L * 0.55, -L * 0.14, 0];
    const Y = [w * 0.8, w * 1.25, w * 0.45, 0];
    const heading = (t) => deg(Math.atan2(dbez(...Y, t), dbez(...X, t)));
    const hEnd = heading(1);

    plane.style.opacity = "1";
    const t0 = performance.now();
    let landedAt = null;

    function frame(now) {
      const p = clamp((now - t0) / CFG.planeDuration, 0, 1);
      const t = easeOut(p);
      let x = bez(...X, t), y = bez(...Y, t);
      let rot = (heading(t) - hEnd) * 0.9;

      /* banking: roll into the turn, level out on arrival */
      const dh = (heading(clamp(t + 0.02, 0, 1)) - heading(clamp(t - 0.02, 0, 1))) / 0.04;
      const env = Math.min(1, (1 - p) * 3) * Math.min(1, p * 6);
      let bank = clamp(-dh * 0.9, -32, 32) * env;
      let scale = 0.82 + 0.18 * t;

      if (p >= 1) {                                   /* idle float */
        if (landedAt === null) {
          landedAt = now;
          if (trail) trail.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, fill: "forwards" });
        }
        const s = now - landedAt;
        x = 1.4 * Math.sin(s / 1700);
        y = 3.2 * Math.sin(s / 950);
        rot = 1.8 * Math.sin(s / 1350 + 1);
        bank = 5 * Math.sin(s / 1350);
        scale = 1;
      }
      plane.style.transform =
        `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${rot.toFixed(2)}deg) ` +
        `perspective(500px) rotateX(${bank.toFixed(2)}deg) scale(${scale.toFixed(3)})`;

      if (p < 1 || visible) requestAnimationFrame(frame);
      else document.addEventListener("visibilitychange", resume, { once: true });
    }
    function resume() { requestAnimationFrame(frame); }
    requestAnimationFrame(frame);
  }

  /* ---------- trigger once, when the hero first appears ---------- */
  let started = false;
  function start() {
    if (started) return;
    started = true;
    drawUnderlines();
    flyPlane();
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries, io) => {
      entries.forEach((e) => { visible = e.isIntersecting; });
      if (visible) { start(); }
    }, { threshold: 0.2 }).observe(hero);
  } else start();
})();

/* --- 3) Footer copyright year + lightweight section reveal --- */
(() => {
  const yearEl = document.getElementById("footer-year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  const reveals = [...document.querySelectorAll(".reveal")];
  if (!reveals.length) return;

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mobile = matchMedia("(max-width: 900px)").matches;
  if (reduce || mobile || !("IntersectionObserver" in window)) {
    reveals.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries, io) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      });
    },
    { threshold: 0.14, rootMargin: "0px 0px -40px 0px" }
  );

  reveals.forEach((el) => observer.observe(el));
})();

/* --- 4) Mobile-only auto-advancing categories carousel (<= 560px) --- */
(() => {
  const carousel = document.getElementById("categories-carousel");
  const track = document.getElementById("categories-track");
  const dotsWrap = document.getElementById("categories-dots");
  if (!carousel || !track || !dotsWrap) return;

  const cards = [...track.querySelectorAll(".category-card")];
  if (cards.length < 2) return;

  const prevBtn = carousel.querySelector("[data-carousel-prev]");
  const nextBtn = carousel.querySelector("[data-carousel-next]");
  const mobileMQ = matchMedia("(max-width: 560px)");
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");

  /* build indicator dots matching each category card */
  const dots = cards.map((card, i) => {
    const label = card.querySelector(".category-card__title")?.textContent?.trim() || `التصنيف ${i + 1}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "carousel-dot" + (i === 0 ? " is-active" : "");
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-selected", i === 0 ? "true" : "false");
    btn.addEventListener("click", () => {
      goTo(i, true);
      pauseTemporarily();
    });
    dotsWrap.appendChild(btn);
    return btn;
  });

  let activeIndex = 0;
  let timerId = null;
  let resumeId = null;
  let inView = false;
  let isPaused = false;
  let rafId = null;

  const setActiveDot = (idx) => {
    activeIndex = idx;
    dots.forEach((dot, i) => {
      const active = i === idx;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-selected", active ? "true" : "false");
    });
  };

  /* RTL-safe horizontal scroll using bounding rects (never scrolls vertically) */
  const goTo = (idx, smooth = true) => {
    const targetIdx = (idx + cards.length) % cards.length;
    const card = cards[targetIdx];
    const trackRect = track.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const delta = cardRect.left + cardRect.width / 2 - (trackRect.left + trackRect.width / 2);
    track.scrollTo({
      left: track.scrollLeft + delta,
      behavior: smooth && !reduceMQ.matches ? "smooth" : "auto",
    });
    setActiveDot(targetIdx);
  };

  const detectClosest = () => {
    const trackRect = track.getBoundingClientRect();
    const trackCenter = trackRect.left + trackRect.width / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    cards.forEach((card, i) => {
      const rect = card.getBoundingClientRect();
      const dist = Math.abs(rect.left + rect.width / 2 - trackCenter);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    });
    if (bestIdx !== activeIndex) setActiveDot(bestIdx);
  };

  const stopAuto = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const startAuto = () => {
    stopAuto();
    if (!mobileMQ.matches || reduceMQ.matches || !inView || isPaused || document.hidden) return;
    timerId = setInterval(() => {
      goTo(activeIndex + 1, true);
    }, 3500);
  };

  const pauseTemporarily = () => {
    isPaused = true;
    stopAuto();
    if (resumeId !== null) clearTimeout(resumeId);
    resumeId = setTimeout(() => {
      isPaused = false;
      startAuto();
    }, 4500);
  };

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      goTo(activeIndex - 1, true);
      pauseTemporarily();
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      goTo(activeIndex + 1, true);
      pauseTemporarily();
    });
  }

  track.addEventListener(
    "scroll",
    () => {
      if (!mobileMQ.matches || rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        detectClosest();
      });
    },
    { passive: true }
  );

  ["touchstart", "pointerdown", "focusin"].forEach((evt) => {
    carousel.addEventListener(evt, pauseTemporarily, { passive: true });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAuto();
    else startAuto();
  });

  const handleViewportChange = () => {
    if (mobileMQ.matches) {
      startAuto();
    } else {
      stopAuto();
      track.scrollLeft = 0;
      setActiveDot(0);
    }
  };

  if (mobileMQ.addEventListener) mobileMQ.addEventListener("change", handleViewportChange);
  else if (mobileMQ.addListener) mobileMQ.addListener(handleViewportChange);

  if (reduceMQ.addEventListener) reduceMQ.addEventListener("change", handleViewportChange);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        if (inView) startAuto();
        else stopAuto();
      },
      { threshold: 0.25 }
    ).observe(carousel);
  } else {
    inView = true;
    startAuto();
  }
})();

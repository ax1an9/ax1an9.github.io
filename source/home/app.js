(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

  // Update shortcut hint for non-macOS
  const cmdKbd = document.getElementById('cmdKbd');
  if (cmdKbd && !isMac) {
    cmdKbd.textContent = 'Ctrl K';
  }

  // ---------- 0.0. Ultra-subtle Web Audio Micro-Sound Synthesizer (zero external files) ----------
  const soundFX = (() => {
    let ctx = null;

    function getCtx() {
      if (prefersReducedMotion) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }

    function tone({ fromFreq, toFreq, duration, gainPeak, type = 'sine', delay = 0 }) {
      const ac = getCtx();
      if (!ac) return;
      const now = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fromFreq, now);
      if (toFreq && toFreq !== fromFreq) {
        osc.frequency.exponentialRampToValueAtTime(toFreq, now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.008, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    }

    return {
      // Soft tactile switch click for dark/light theme
      themeSwitch(toDark) {
        tone({
          fromFreq: toDark ? 480 : 320,
          toFreq: toDark ? 210 : 580,
          duration: 0.045,
          gainPeak: 0.038,
          type: 'triangle'
        });
      },
      // Airy harmonic fifth for Scenic <-> Prism toggle
      heroSwitch(toPrism) {
        const base = toPrism ? 523.25 : 440;
        tone({ fromFreq: base, toFreq: base, duration: 0.09, gainPeak: 0.026, type: 'sine' });
        tone({
          fromFreq: base * 1.5,
          toFreq: base * 1.5,
          duration: 0.12,
          gainPeak: 0.02,
          type: 'sine',
          delay: 0.035
        });
      },
      // Crystalline glass chime mapped to optical beam angle on prism click
      prismChime(angleNorm) {
        const clamped = Math.max(-1, Math.min(1, angleNorm || 0));
        const base = 740 - clamped * 180; // ~560Hz..920Hz
        tone({ fromFreq: base, toFreq: base * 1.015, duration: 0.18, gainPeak: 0.032, type: 'sine' });
        tone({
          fromFreq: base * 2.01,
          toFreq: base * 2.0,
          duration: 0.13,
          gainPeak: 0.014,
          type: 'sine',
          delay: 0.012
        });
      }
    };
  })();

  // ---------- 0. Theme Toggle (synced with Icarus `icarus:appearance`) ----------
  const THEME_KEY = 'icarus:appearance';
  const themeToggle = document.getElementById('themeToggle');
  const themeColorMeta = document.getElementById('themeColorMeta');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function applyTheme(theme, persist) {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', theme === 'dark' ? '#060a12' : '#f8fafc');
    }
    if (themeToggle) {
      themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch (_) {}
    }
  }

  function toggleTheme() {
    const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    soundFX.themeSwitch(next === 'dark');
  }

  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(getCurrentTheme() === 'dark'));
    themeToggle.addEventListener('click', toggleTheme);
  }

  systemDark.addEventListener('change', (e) => {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch (_) {}
    if (saved !== 'light' && saved !== 'dark') {
      applyTheme(e.matches ? 'dark' : 'light', false);
    }
  });

  // ---------- 0.5. Dual Hero Version Switcher (Scenic <-> Interactive Optical Prism) ----------
  const HERO_KEY = 'home:hero';
  const heroToggle = document.getElementById('heroToggle');
  const heroEl = document.getElementById('top');
  const prismCanvas = document.getElementById('prismCanvas');

  function getCurrentHero() {
    return document.documentElement.getAttribute('data-hero') === 'prism' ? 'prism' : 'scenic';
  }

  // Real-time 2D Optical Prism Renderer (Snell dispersion + 3D crystal bevel + sparkles)
  const prismEngine = (() => {
    if (!prismCanvas) return { start() {}, stop() {}, pulse() {} };
    const ctx = prismCanvas.getContext('2d');
    if (!ctx) return { start() {}, stop() {}, pulse() {} };

    let w = 0;
    let h = 0;
    let dpr = 1;
    let rafId = null;
    let running = false;
    let pointerActive = false;
    let pulseProgress = 1; // 0..1 photon pulse wave
    let time = 0;
    let lastTs = 0;

    // Second-order spring integrator (F = -k*(x - target) - c*v)
    function createSpring(initial, stiffness, damping) {
      return {
        value: initial,
        target: initial,
        velocity: 0,
        stiffness,
        damping,
        step(dt) {
          if (prefersReducedMotion) {
            this.value = this.target;
            this.velocity = 0;
            return this.value;
          }
          const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
          this.velocity += force * dt;
          this.value += this.velocity * dt;
          return this.value;
        },
        impulse(dv) {
          if (!prefersReducedMotion) this.velocity += dv;
        }
      };
    }

    const angleSpring = createSpring(-0.22, 135, 15.5);
    const shiftXSpring = createSpring(0, 105, 14.5);
    const shiftYSpring = createSpring(0, 105, 14.5);
    const flareSpring = createSpring(0, 170, 13);

    // Floating dust motes caught in the light beam
    const motes = Array.from({ length: 34 }, (_, i) => ({
      u: ((i * 37) % 100) / 100,
      v: (((i * 61) % 100) / 100) * 2 - 1,
      size: 0.9 + ((i * 19) % 10) * 0.16,
      speed: 0.00055 + ((i * 13) % 7) * 0.00018,
      phase: i * 1.13
    }));

    function resize() {
      const rect = prismCanvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      prismCanvas.width = Math.round(w * dpr);
      prismCanvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Ray-segment intersection: ray(ox, oy, dx, dy) with segment(ax, ay -> bx, by)
    function intersectSegment(ox, oy, dx, dy, ax, ay, bx, by) {
      const sx = bx - ax;
      const sy = by - ay;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-6) return null;
      const t = ((ax - ox) * sy - (ay - oy) * sx) / denom;
      const u = ((ax - ox) * dy - (ay - oy) * dx) / denom;
      if (t > 0.001 && u >= 0 && u <= 1) {
        return { x: ox + dx * t, y: oy + dy * t, t, u };
      }
      return null;
    }

    // 2D Snell's law refraction: unit incident (ix, iy), unit normal (nx, ny) pointing against incident
    function refract(ix, iy, nx, ny, eta) {
      let cosi = -(ix * nx + iy * ny);
      let nnx = nx;
      let nny = ny;
      if (cosi < 0) {
        cosi = -cosi;
        nnx = -nx;
        nny = -ny;
      }
      const k = 1 - eta * eta * (1 - cosi * cosi);
      if (k < 0) {
        // Total internal reflection fallback: gentle bend
        return { x: ix + 2 * cosi * nnx, y: iy + 2 * cosi * nny };
      }
      const root = Math.sqrt(k);
      return {
        x: eta * ix + (eta * cosi - root) * nnx,
        y: eta * iy + (eta * cosi - root) * nny
      };
    }

    function drawFrame(ts) {
      if (!running) return;
      const dt = lastTs ? Math.min(0.032, Math.max(0.004, (ts - lastTs) / 1000)) : 0.016;
      lastTs = ts || 0;
      time += dt * 0.9;

      if (!pointerActive && !prefersReducedMotion) {
        angleSpring.target = -0.22 + Math.sin(time * 0.55) * 0.28;
        shiftXSpring.target = Math.cos(time * 0.4) * 0.22;
        shiftYSpring.target = Math.sin(time * 0.35) * 0.16;
      }

      const currentAngle = angleSpring.step(dt);
      const currentShiftX = shiftXSpring.step(dt);
      const currentShiftY = shiftYSpring.step(dt);
      const flare = Math.max(0, flareSpring.step(dt));
      if (pulseProgress < 1) {
        pulseProgress = Math.min(1, pulseProgress + dt * 1.35);
      }

      const isDark = getCurrentTheme() === 'dark';
      ctx.clearRect(0, 0, w, h);

      // Responsive prism placement (right-center on desktop, lower-right on mobile)
      const isNarrow = w < 680;
      const cx = (isNarrow ? w * 0.68 : w * 0.69) + currentShiftX * 14;
      const cy = (isNarrow ? h * 0.62 : h * 0.56) + currentShiftY * 10;
      const size = Math.min(w * (isNarrow ? 0.28 : 0.165), h * 0.43, 178);

      // Equilateral prism vertices: Top (A), Bottom-Right (B), Bottom-Left (C)
      const ax = cx;
      const ay = cy - size * 0.92;
      const bx = cx + size * 0.88;
      const by = cy + size * 0.62;
      const cxp = cx - size * 0.88;
      const cyp = cy + size * 0.62;

      // 3D depth bevel offset (shifts gently with pointer parallax)
      const dx3 = 16 + currentShiftX * 7;
      const dy3 = -9 + currentShiftY * 5;

      // Incoming beam aimed at the right face of the prism from far right
      const entryFrac = Math.max(0.24, Math.min(0.82, 0.52 + currentAngle * 0.32));
      const hitX = ax + (bx - ax) * entryFrac;
      const hitY = ay + (by - ay) * entryFrac;

      // Direction vector pointing FROM right edge INTO hit point
      const inDirX = -Math.cos(currentAngle);
      const inDirY = Math.sin(currentAngle);
      const srcDist = Math.max(w, h) * 0.9;
      const srcX = hitX - inDirX * srcDist;
      const srcY = hitY - inDirY * srcDist;

      // Outward normal of right face (A -> B)
      const rEdgeX = bx - ax;
      const rEdgeY = by - ay;
      const rLen = Math.hypot(rEdgeX, rEdgeY);
      const rNormX = rEdgeY / rLen;
      const rNormY = -rEdgeX / rLen;

      // Outward normal of left face (C -> A)
      const lEdgeX = ax - cxp;
      const lEdgeY = ay - cyp;
      const lLen = Math.hypot(lEdgeX, lEdgeY);
      const lNormX = lEdgeY / lLen;
      const lNormY = -lEdgeX / lLen;

      // 1. Compute real Snell's law outer bounds (red/amber top ray -> violet bottom ray)
      const pulseBoost = (pulseProgress < 1 ? Math.sin(pulseProgress * Math.PI) : 0) + flare * 0.25;
      const hueDrift = Math.sin(time * 0.35) * 10;

      const iorMin = 1.38; // warm amber/red
      const iorMax = 1.66; // cool indigo/violet
      const intRed = refract(inDirX, inDirY, rNormX, rNormY, 1 / iorMin);
      const intViolet = refract(inDirX, inDirY, rNormX, rNormY, 1 / iorMax);
      const exitRed = intersectSegment(hitX, hitY, intRed.x, intRed.y, cxp, cyp, ax, ay);
      const exitViolet = intersectSegment(hitX, hitY, intViolet.x, intViolet.y, cxp, cyp, ax, ay);

      if (exitRed && exitViolet) {
        const outRed = refract(intRed.x, intRed.y, lNormX, lNormY, iorMin);
        const outViolet = refract(intViolet.x, intViolet.y, lNormX, lNormY, iorMax);

        const fanLen = Math.max(w, h) * 0.88;
        const rEndX = exitRed.x + outRed.x * fanLen;
        const rEndY = exitRed.y + outRed.y * fanLen;
        const vEndX = exitViolet.x + outViolet.x * fanLen;
        const vEndY = exitViolet.y + outViolet.y * fanLen;

        // Perpendicular spectral gradient across the fan (soft feathered edges -> rich spectrum -> soft feathered edges)
        const midDist = fanLen * 0.42;
        const gx1 = exitRed.x + outRed.x * midDist;
        const gy1 = exitRed.y + outRed.y * midDist;
        const gx2 = exitViolet.x + outViolet.x * midDist;
        const gy2 = exitViolet.y + outViolet.y * midDist;

        const sat = isDark ? 86 : 78;
        const light = isDark ? 58 : 48;
        const peakA = (isDark ? 0.56 : 0.44) + pulseBoost * 0.14;
        const hShift = (deg) => (deg + hueDrift + 360) % 360;

        const specGrad = ctx.createLinearGradient(gx1, gy1, gx2, gy2);
        specGrad.addColorStop(0.0, `hsla(${hShift(16)}, ${sat}%, ${light}%, 0)`);
        specGrad.addColorStop(0.12, `hsla(${hShift(24)}, ${sat}%, ${light}%, ${(peakA * 0.85).toFixed(3)})`);
        specGrad.addColorStop(0.28, `hsla(${hShift(44)}, ${sat}%, ${light + 4}%, ${peakA.toFixed(3)})`);
        specGrad.addColorStop(0.46, `hsla(${hShift(152)}, ${sat - 6}%, ${light}%, ${(peakA * 0.88).toFixed(3)})`);
        specGrad.addColorStop(0.64, `hsla(${hShift(202)}, ${sat}%, ${light + 2}%, ${(peakA * 0.92).toFixed(3)})`);
        specGrad.addColorStop(0.82, `hsla(${hShift(262)}, ${sat - 4}%, ${light + 4}%, ${(peakA * 0.78).toFixed(3)})`);
        specGrad.addColorStop(1.0, `hsla(${hShift(282)}, ${sat}%, ${light}%, 0)`);

        // Longitudinal fade mask so the spectrum dissolves gracefully into the background
        const midEx = (exitRed.x + exitViolet.x) * 0.5;
        const midEy = (exitRed.y + exitViolet.y) * 0.5;
        const midOutX = (outRed.x + outViolet.x) * 0.5;
        const midOutY = (outRed.y + outViolet.y) * 0.5;

        const drawFanPoly = (expandPx) => {
          // Slightly expand top/bottom for atmospheric bloom pass
          const px = -(gy2 - gy1);
          const py = gx2 - gx1;
          const plen = Math.hypot(px, py) || 1;
          const ux = (gx2 - gx1) / plen;
          const uy = (gy2 - gy1) / plen;
          ctx.beginPath();
          ctx.moveTo(exitRed.x - ux * expandPx * 0.25, exitRed.y - uy * expandPx * 0.25);
          ctx.lineTo(rEndX - ux * expandPx, rEndY - uy * expandPx);
          ctx.lineTo(vEndX + ux * expandPx, vEndY + uy * expandPx);
          ctx.lineTo(exitViolet.x + ux * expandPx * 0.25, exitViolet.y + uy * expandPx * 0.25);
          ctx.closePath();
        };

        // Pass A: Restrained wide atmospheric bloom
        ctx.save();
        ctx.filter = 'blur(22px)';
        ctx.globalAlpha = isDark ? 0.36 : 0.26;
        ctx.fillStyle = specGrad;
        drawFanPoly(22);
        ctx.fill();
        ctx.restore();

        // Pass B: Crisp, tight main spectral band (razor-clean with micro-feather)
        ctx.save();
        ctx.filter = 'blur(1.8px)';
        ctx.fillStyle = specGrad;
        drawFanPoly(1.5);
        ctx.fill();
        ctx.restore();

        // Pass B2: 4 razor-sharp unblurred optical caustic filaments for crystalline precision
        ctx.save();
        const filamentSpecs = [
          { f: 0.14, hue: hShift(26) },
          { f: 0.36, hue: hShift(48) },
          { f: 0.62, hue: hShift(196) },
          { f: 0.84, hue: hShift(264) }
        ];
        filamentSpecs.forEach(({ f, hue }) => {
          const sx = exitRed.x + (exitViolet.x - exitRed.x) * f;
          const sy = exitRed.y + (exitViolet.y - exitRed.y) * f;
          const dx = outRed.x + (outViolet.x - outRed.x) * f;
          const dy = outRed.y + (outViolet.y - outRed.y) * f;
          const dlen = Math.hypot(dx, dy) || 1;
          const ex = sx + (dx / dlen) * (fanLen * 0.72);
          const ey = sy + (dy / dlen) * (fanLen * 0.72);
          const fg = ctx.createLinearGradient(sx, sy, ex, ey);
          const fa = (isDark ? 0.55 : 0.42) + pulseBoost * 0.18;
          fg.addColorStop(0, `hsla(${hue}, 94%, ${isDark ? 72 : 48}%, ${fa.toFixed(3)})`);
          fg.addColorStop(0.55, `hsla(${hue}, 92%, ${isDark ? 68 : 48}%, ${(fa * 0.45).toFixed(3)})`);
          fg.addColorStop(1, `hsla(${hue}, 90%, ${isDark ? 65 : 48}%, 0)`);
          ctx.strokeStyle = fg;
          ctx.lineWidth = 0.95;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        });
        ctx.restore();

        // Pass C: Gentle longitudinal distance vignette so far tail fades smoothly into canvas
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const tailFade = ctx.createLinearGradient(
          midEx + midOutX * (fanLen * 0.22),
          midEy + midOutY * (fanLen * 0.22),
          midEx + midOutX * (fanLen * 0.82),
          midEy + midOutY * (fanLen * 0.82)
        );
        tailFade.addColorStop(0, 'rgba(0,0,0,0)');
        tailFade.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = tailFade;
        drawFanPoly(48);
        ctx.fill();
        ctx.restore();

        // 2. Delicate internal refracted light wedge inside the crystal
        ctx.save();
        const intGrad = ctx.createLinearGradient(hitX, hitY, midEx, midEy);
        intGrad.addColorStop(0, isDark ? 'rgba(255, 248, 232, 0.32)' : 'rgba(59, 130, 246, 0.18)');
        intGrad.addColorStop(1, isDark ? 'rgba(245, 194, 107, 0.12)' : 'rgba(244, 114, 182, 0.1)');
        ctx.filter = 'blur(3px)';
        ctx.fillStyle = intGrad;
        ctx.beginPath();
        ctx.moveTo(hitX, hitY - 1);
        ctx.lineTo(hitX, hitY + 1);
        ctx.lineTo(exitViolet.x, exitViolet.y);
        ctx.lineTo(exitRed.x, exitRed.y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // 3. Subtle floating dust motes caught inside the rainbow fan
        ctx.save();
        const baseAng = Math.atan2(midOutY, midOutX);
        const fanAngSpan = Math.abs(Math.atan2(outViolet.y, outViolet.x) - Math.atan2(outRed.y, outRed.x));
        for (const m of motes) {
          if (!prefersReducedMotion) m.u = (m.u + m.speed) % 1;
          const dist = 28 + m.u * (fanLen * 0.56);
          const ang = baseAng + m.v * fanAngSpan * 0.42;
          const mx = midEx + Math.cos(ang) * dist;
          const my = midEy + Math.sin(ang) * dist;
          const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(time * 1.8 + m.phase));
          const fade = Math.sin(m.u * Math.PI);
          const alpha = twinkle * fade * (isDark ? 0.52 : 0.34);
          const mHue = hShift(24 + ((m.v + 1) * 0.5) * 240);

          ctx.fillStyle = `hsla(${mHue}, 90%, ${isDark ? 76 : 48}%, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, m.size * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Refined Incoming White Light Beam (feathered tapered cone + razor-thin optical core)
      const perpX = -inDirY;
      const perpY = inDirX;
      const beamReach = Math.max(w, h) * 0.72;
      const bSrcX = hitX - inDirX * beamReach;
      const bSrcY = hitY - inDirY * beamReach;

      const inGrad = ctx.createLinearGradient(bSrcX, bSrcY, hitX, hitY);
      if (isDark) {
        inGrad.addColorStop(0, 'rgba(255, 247, 232, 0)');
        inGrad.addColorStop(0.55, 'rgba(255, 248, 236, 0.22)');
        inGrad.addColorStop(1, 'rgba(255, 252, 244, 0.72)');
      } else {
        inGrad.addColorStop(0, 'rgba(30, 64, 175, 0)');
        inGrad.addColorStop(0.55, 'rgba(59, 130, 246, 0.16)');
        inGrad.addColorStop(1, 'rgba(30, 58, 138, 0.56)');
      }

      // Tight, taut atmospheric halo around incoming beam
      ctx.save();
      ctx.filter = 'blur(4px)';
      ctx.fillStyle = inGrad;
      ctx.beginPath();
      ctx.moveTo(bSrcX - perpX * 3.6, bSrcY - perpY * 3.6);
      ctx.lineTo(bSrcX + perpX * 3.6, bSrcY + perpY * 3.6);
      ctx.lineTo(hitX + perpX * 1.1, hitY + perpY * 1.1);
      ctx.lineTo(hitX - perpX * 1.1, hitY - perpY * 1.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Razor-sharp optical core hairline
      ctx.save();
      const coreGrad = ctx.createLinearGradient(bSrcX, bSrcY, hitX, hitY);
      if (isDark) {
        coreGrad.addColorStop(0, 'rgba(255, 252, 244, 0)');
        coreGrad.addColorStop(0.35, 'rgba(255, 252, 244, 0.52)');
        coreGrad.addColorStop(1, 'rgba(255, 254, 250, 0.96)');
      } else {
        coreGrad.addColorStop(0, 'rgba(30, 58, 138, 0)');
        coreGrad.addColorStop(0.35, 'rgba(30, 58, 138, 0.38)');
        coreGrad.addColorStop(1, 'rgba(15, 38, 110, 0.85)');
      }
      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = 1.5 + pulseBoost * 0.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bSrcX, bSrcY);
      ctx.lineTo(hitX, hitY);
      ctx.stroke();

      // Subtle photon wave on click
      if (pulseProgress < 1) {
        const tWave = Math.min(1, pulseProgress * 1.35);
        const px = bSrcX + (hitX - bSrcX) * tWave;
        const py = bSrcY + (hitY - bSrcY) * tWave;
        const pGlow = ctx.createRadialGradient(px, py, 0, px, py, 16);
        pGlow.addColorStop(0, isDark ? 'rgba(255, 252, 244, 0.72)' : 'rgba(59, 130, 246, 0.52)');
        pGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = pGlow;
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Refined Crystal Glass Prism (clean, translucent, razor-thin specular edges)
      ctx.save();
      // Subtle 3D side facet
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + dx3 * 0.75, ay + dy3 * 0.75);
      ctx.lineTo(bx + dx3 * 0.75, by + dy3 * 0.75);
      ctx.lineTo(bx, by);
      ctx.closePath();
      const sideGrad = ctx.createLinearGradient(ax, ay, bx + dx3, by + dy3);
      sideGrad.addColorStop(0, isDark ? 'rgba(200, 224, 255, 0.11)' : 'rgba(255, 255, 255, 0.65)');
      sideGrad.addColorStop(1, isDark ? 'rgba(96, 165, 250, 0.03)' : 'rgba(148, 163, 184, 0.14)');
      ctx.fillStyle = sideGrad;
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(220, 236, 255, 0.16)' : 'rgba(30, 58, 138, 0.16)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Front glass face
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cxp, cyp);
      ctx.closePath();
      const glassGrad = ctx.createLinearGradient(ax, ay, bx, by);
      if (isDark) {
        glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
        glassGrad.addColorStop(0.5, 'rgba(148, 197, 255, 0.03)');
        glassGrad.addColorStop(1, 'rgba(6, 12, 26, 0.22)');
      } else {
        glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
        glassGrad.addColorStop(0.5, 'rgba(219, 234, 254, 0.18)');
        glassGrad.addColorStop(1, 'rgba(148, 163, 184, 0.1)');
      }
      ctx.fillStyle = glassGrad;
      ctx.fill();

      // Subtle sliding specular sheen across crystal
      ctx.save();
      ctx.clip();
      const sheenX = cx + currentAngle * size * 0.85;
      const sheenGrad = ctx.createLinearGradient(sheenX - 34, ay, sheenX + 34, by);
      sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sheenGrad.addColorStop(0.5, isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.42)');
      sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(cxp - 20, ay - 20, size * 2.2, size * 2);
      ctx.restore();

      // Crisp razor-cut luminous edges
      const edgeGrad = ctx.createLinearGradient(ax, ay, cxp, cyp);
      edgeGrad.addColorStop(0, isDark ? 'rgba(255, 255, 255, 0.92)' : 'rgba(15, 38, 110, 0.62)');
      edgeGrad.addColorStop(0.5, isDark ? 'rgba(196, 226, 255, 0.42)' : 'rgba(59, 130, 246, 0.32)');
      edgeGrad.addColorStop(1, isDark ? 'rgba(245, 194, 107, 0.55)' : 'rgba(217, 119, 6, 0.42)');
      ctx.strokeStyle = edgeGrad;
      ctx.lineWidth = 1.35;
      ctx.lineJoin = 'miter';
      ctx.stroke();

      // Fine internal crystal ridge line from apex
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(30, 58, 138, 0.16)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(cx - size * 0.12, cyp);
      ctx.stroke();

      // Pinpoint glint + crisp 4-point star flare at beam entry
      const sparkR = 9 + pulseBoost * 5;
      const sparkGrad = ctx.createRadialGradient(hitX, hitY, 0, hitX, hitY, sparkR);
      sparkGrad.addColorStop(0, isDark ? 'rgba(255, 254, 248, 0.96)' : 'rgba(30, 64, 175, 0.72)');
      sparkGrad.addColorStop(0.4, isDark ? 'rgba(245, 194, 107, 0.28)' : 'rgba(245, 194, 107, 0.2)');
      sparkGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sparkGrad;
      ctx.beginPath();
      ctx.arc(hitX, hitY, sparkR, 0, Math.PI * 2);
      ctx.fill();

      const starLen = 8 + pulseBoost * 6;
      ctx.strokeStyle = isDark ? 'rgba(255, 254, 248, 0.78)' : 'rgba(30, 58, 138, 0.52)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(hitX - starLen, hitY);
      ctx.lineTo(hitX + starLen, hitY);
      ctx.moveTo(hitX, hitY - starLen);
      ctx.lineTo(hitX, hitY + starLen);
      ctx.stroke();
      ctx.restore();

      rafId = window.requestAnimationFrame(drawFrame);
    }

    window.addEventListener('resize', () => {
      if (running) resize();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (running && !rafId) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    });

    return {
      start() {
        if (running) return;
        running = true;
        lastTs = 0;
        resize();
        rafId = window.requestAnimationFrame(drawFrame);
      },
      stop() {
        running = false;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      aim(nx, ny) {
        pointerActive = true;
        // Wide, responsive 2D sweep: vertical controls main angle (-0.78..+0.58 rad), horizontal adds 3D parallax
        angleSpring.target = Math.max(-0.78, Math.min(0.58, ny * 0.68 - 0.12));
        shiftXSpring.target = Math.max(-1, Math.min(1, nx));
        shiftYSpring.target = Math.max(-1, Math.min(1, ny));
      },
      release() {
        pointerActive = false;
      },
      pulse() {
        pulseProgress = 0;
        flareSpring.impulse(7.5);
        angleSpring.impulse((Math.random() > 0.5 ? 1 : -1) * 0.9);
        return angleSpring.value / 0.78;
      }
    };
  })();

  function applyHero(mode, persist) {
    document.documentElement.setAttribute('data-hero', mode);
    if (heroToggle) {
      heroToggle.setAttribute('aria-pressed', String(mode === 'prism'));
    }
    if (mode === 'prism') {
      prismEngine.start();
    } else {
      prismEngine.stop();
    }
    if (persist) {
      try {
        localStorage.setItem(HERO_KEY, mode);
      } catch (_) {}
    }
  }

  function toggleHero() {
    const next = getCurrentHero() === 'prism' ? 'scenic' : 'prism';
    applyHero(next, true);
    soundFX.heroSwitch(next === 'prism');
  }

  if (heroToggle) {
    heroToggle.setAttribute('aria-pressed', String(getCurrentHero() === 'prism'));
    heroToggle.addEventListener('click', toggleHero);
  }

  if (getCurrentHero() === 'prism') {
    prismEngine.start();
  }

  if (heroEl) {
    const updateAimFromEvent = (e) => {
      if (getCurrentHero() !== 'prism') return;
      const rect = heroEl.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      prismEngine.aim(nx, ny);
    };

    heroEl.addEventListener('pointermove', updateAimFromEvent);
    heroEl.addEventListener('pointerleave', () => prismEngine.release());
    heroEl.addEventListener('click', (e) => {
      if (getCurrentHero() !== 'prism') return;
      if (e.target.closest('a, button')) return;
      updateAimFromEvent(e);
      const angleNorm = prismEngine.pulse();
      soundFX.prismChime(angleNorm);
    });
  }

  // ---------- 1. Subtle GPU Hero Parallax & Scroll Cue Fade ----------
  const heroImg = document.getElementById('heroImg');
  const scrollCue = document.getElementById('scrollCue');

  if (!prefersReducedMotion && heroImg) {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;
        const vh = window.innerHeight || 900;
        if (y <= vh * 1.1) {
          const offset = Math.min(y * 0.14, 120);
          const scale = 1.02 + Math.min(y / vh, 1) * 0.03;
          heroImg.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
        }
        if (scrollCue) {
          const alpha = Math.max(0, 1 - y / 140);
          scrollCue.style.opacity = alpha.toFixed(2);
          scrollCue.style.pointerEvents = alpha < 0.05 ? 'none' : 'auto';
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ---------- 2. Pointer Prism Glow on Focus Cards (mouse/trackpad only) ----------
  if (hasFinePointer) {
    const focusCards = document.querySelectorAll('.focus-card');
    focusCards.forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
      });
    });
  }

  // ---------- 3. Load Posts & Rauno-style Sliding Hover Pill ----------
  const postList = document.getElementById('postList');
  const postListWrap = document.getElementById('postListWrap');
  const hoverPill = document.getElementById('hoverPill');
  const postCount = document.getElementById('postCount');

  let allPosts = [];

  const STATIC_ROUTES = [
    { title: '切换首页视觉：写实云海 / 交互棱镜', action: 'toggleHero', meta: 'Hero' },
    { title: '切换日间 / 夜间模式', action: 'toggleTheme', meta: 'Theme' },
    { title: 'Blog — 文章列表', path: '/blog/', meta: 'Page' },
    { title: 'Archives — 归档', path: '/archives/', meta: 'Page' },
    { title: 'Categories — 分类', path: '/categories/', meta: 'Page' },
    { title: 'Tags — 标签', path: '/tags/', meta: 'Page' },
    { title: 'About Me — 关于', path: '/about/', meta: 'Page' },
    { title: 'llms.txt — Site Index', path: '/llms.txt', meta: 'Meta' },
    { title: 'GitHub — ax1an9', path: 'https://github.com/ax1an9', meta: 'External', external: true }
  ];

  function formatDate(iso) {
    return (iso || '').replace(/-/g, '.');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bindListHover() {
    if (!hasFinePointer || !postList || !postListWrap || !hoverPill) return;
    const items = postList.querySelectorAll('.post-item');

    const activate = (item) => {
      const wrapRect = postListWrap.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const top = itemRect.top - wrapRect.top;

      hoverPill.style.height = `${itemRect.height}px`;
      hoverPill.style.transform = `translate3d(0, ${top}px, 0)`;
      hoverPill.style.opacity = '1';

      postList.classList.add('is-hovering');
      items.forEach((el) => el.classList.toggle('is-active', el === item));
    };

    const deactivate = () => {
      hoverPill.style.opacity = '0';
      postList.classList.remove('is-hovering');
      items.forEach((el) => el.classList.remove('is-active'));
    };

    items.forEach((item) => {
      item.addEventListener('pointerenter', () => activate(item));
      item.addEventListener('focusin', () => activate(item));
    });

    postListWrap.addEventListener('pointerleave', deactivate);
    postListWrap.addEventListener('focusout', (e) => {
      if (!postListWrap.contains(e.relatedTarget)) deactivate();
    });
  }

  async function loadPosts() {
    try {
      const res = await fetch('/home/posts.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      allPosts = Array.isArray(data.posts) ? data.posts : [];

      if (postCount) {
        const n = allPosts.length;
        postCount.textContent = `${String(n).padStart(2, '0')} notes`;
      }

      if (!postList) return;
      if (allPosts.length === 0) {
        postList.innerHTML = '<li class="post-skeleton">No posts yet.</li>';
        return;
      }

      const recent = allPosts.slice(0, 8);
      postList.innerHTML = recent
        .map((post) => {
          const cat = post.categories && post.categories[0]
            ? `<span class="post-cat">${escapeHtml(post.categories[0])}</span>`
            : '';
          return `
            <li class="post-item">
              <a class="post-link" href="${escapeHtml(post.path)}">
                <span class="post-title-col">
                  <span class="post-title">${escapeHtml(post.title)}</span>
                  ${cat}
                </span>
                <span class="post-meta-col">
                  <time class="post-date" datetime="${escapeHtml(post.date)}">${escapeHtml(formatDate(post.date))}</time>
                  <span class="post-arrow" aria-hidden="true">↗</span>
                </span>
              </a>
            </li>
          `;
        })
        .join('');

      bindListHover();
    } catch (_) {
      if (postList) {
        postList.innerHTML =
          '<li class="post-skeleton"><a href="/blog/">前往博客查看全部文章 →</a></li>';
      }
    }
  }

  loadPosts();

  // ---------- 4. Minimalist Command Palette (Cmd+K / Ctrl+K / /) ----------
  const cmdBackdrop = document.getElementById('cmdBackdrop');
  const cmdInput = document.getElementById('cmdInput');
  const cmdResults = document.getElementById('cmdResults');
  const cmdTrigger = document.getElementById('cmdTrigger');
  const heroCmdBtn = document.getElementById('heroCmdBtn');
  const cmdClose = document.getElementById('cmdClose');

  let cmdOpen = false;
  let selectedIndex = 0;
  let filteredItems = [];

  function getSearchItems(query) {
    const q = query.trim().toLowerCase();
    const postItems = allPosts.map((p) => ({
      title: p.title,
      path: p.path,
      meta: formatDate(p.date) || 'Post',
      haystack: [p.title, ...(p.categories || []), ...(p.tags || [])].join(' ').toLowerCase()
    }));

    const routeItems = STATIC_ROUTES.map((r) => ({
      ...r,
      haystack: `${r.title} ${r.path} ${r.meta}`.toLowerCase()
    }));

    const combined = [...postItems, ...routeItems];
    if (!q) return combined.slice(0, 9);
    return combined.filter((item) => item.haystack.includes(q)).slice(0, 10);
  }

  function renderCmdResults() {
    if (!cmdResults) return;
    filteredItems = getSearchItems(cmdInput ? cmdInput.value : '');
    if (selectedIndex >= filteredItems.length) selectedIndex = 0;

    if (filteredItems.length === 0) {
      cmdResults.innerHTML = '<li class="cmd-empty">未找到匹配结果</li>';
      return;
    }

    cmdResults.innerHTML = filteredItems
      .map(
        (item, idx) => `
          <li
            class="cmd-item ${idx === selectedIndex ? 'is-selected' : ''}"
            role="option"
            aria-selected="${idx === selectedIndex}"
            data-idx="${idx}"
          >
            <span class="cmd-item-title">${escapeHtml(item.title)}</span>
            <span class="cmd-item-meta">${escapeHtml(item.meta)}</span>
          </li>
        `
      )
      .join('');
  }

  function openSelected() {
    const item = filteredItems[selectedIndex];
    if (!item) return;
    closeCmd();
    if (item.action === 'toggleHero') {
      toggleHero();
      return;
    }
    if (item.action === 'toggleTheme') {
      toggleTheme();
      return;
    }
    if (item.external) {
      window.open(item.path, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = item.path;
    }
  }

  function openCmd() {
    if (!cmdBackdrop || cmdOpen) return;
    cmdOpen = true;
    selectedIndex = 0;
    cmdBackdrop.hidden = false;
    window.requestAnimationFrame(() => cmdBackdrop.classList.add('is-open'));
    if (cmdInput) {
      cmdInput.value = '';
      cmdInput.focus();
    }
    renderCmdResults();
  }

  function closeCmd() {
    if (!cmdBackdrop || !cmdOpen) return;
    cmdOpen = false;
    cmdBackdrop.classList.remove('is-open');
    window.setTimeout(() => {
      if (!cmdOpen) cmdBackdrop.hidden = true;
    }, 180);
  }

  if (cmdTrigger) cmdTrigger.addEventListener('click', openCmd);
  if (heroCmdBtn) heroCmdBtn.addEventListener('click', openCmd);
  if (cmdClose) cmdClose.addEventListener('click', closeCmd);

  if (cmdBackdrop) {
    cmdBackdrop.addEventListener('click', (e) => {
      if (e.target === cmdBackdrop) closeCmd();
    });
  }

  if (cmdInput) {
    cmdInput.addEventListener('input', () => {
      selectedIndex = 0;
      renderCmdResults();
    });
  }

  if (cmdResults) {
    cmdResults.addEventListener('pointermove', (e) => {
      const li = e.target.closest('.cmd-item');
      if (!li) return;
      const idx = Number(li.dataset.idx);
      if (!Number.isNaN(idx) && idx !== selectedIndex) {
        selectedIndex = idx;
        renderCmdResults();
      }
    });
    cmdResults.addEventListener('click', (e) => {
      const li = e.target.closest('.cmd-item');
      if (!li) return;
      selectedIndex = Number(li.dataset.idx) || 0;
      openSelected();
    });
  }

  document.addEventListener('keydown', (e) => {
    const targetTag = e.target && e.target.tagName;
    const isTyping = targetTag === 'INPUT' || targetTag === 'TEXTAREA' || e.target?.isContentEditable;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      cmdOpen ? closeCmd() : openCmd();
      return;
    }

    if (!cmdOpen && !isTyping && e.key === '/') {
      e.preventDefault();
      openCmd();
      return;
    }

    if (!cmdOpen) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeCmd();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        selectedIndex = (selectedIndex + 1) % filteredItems.length;
        renderCmdResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        selectedIndex = (selectedIndex - 1 + filteredItems.length) % filteredItems.length;
        renderCmdResults();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openSelected();
    }
  });
})();

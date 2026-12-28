// Drum-style date picker that unfolds under a date field. It replaces the
// system calendar: each <input type="hidden" data-wheel> keeps the yyyy-mm-dd value.
(function () {
  const H = 36;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n) => String(n).padStart(2, '0');

  // A soft tick for each row that passes. Browsers only allow sound after a tap,
  // so the audio is started from the first touch, click or key press.
  let audio;
  const wake = () => {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
    } catch (e) { /* sound is optional */ }
  };
  const tick = () => {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 1700;
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.035);
  };

  document.querySelectorAll('input[data-wheel]').forEach((input) => {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'text-input date-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<span></span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
    const drop = document.createElement('div');
    drop.className = 'drop date-drop';
    drop.innerHTML = '<div><div class="wheels">' + ['Day', 'Month', 'Year'].map((n) => `<div class="wheel" tabindex="0" role="listbox" aria-label="${n}"></div>`).join('') + '</div></div>';
    input.after(toggle, drop);
    const [dayW, monthW, yearW] = drop.querySelectorAll('.wheel');
    let y, m, d, firstYear, own = false;
    let touched = false; // only the person's own scrolling may change the date

    const read = () => {
      const p = (input.value || '').split('-').map(Number);
      const now = new Date();
      [y, m, d] = p.length === 3 ? p : [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    };
    const label = () => {
      read();
      toggle.firstChild.textContent = new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    };
    const fill = (w, texts) => {
      if (w.children.length === texts.length) return;
      w.innerHTML = texts.map((t) => `<div class="wheel-item" role="option"><span>${t}</span></div>`).join('');
    };
    // Rows away from the middle tilt back and fade, like a drum.
    const paint = (w) => {
      const mid = w.scrollTop / H;
      [...w.children].forEach((el, i) => {
        const off = Math.max(-3, Math.min(3, i - mid));
        el.firstChild.style.transform = `perspective(300px) rotateX(${off * -22}deg)`;
        el.style.opacity = Math.max(0.12, 1 - Math.abs(off) * 0.36);
        el.setAttribute('aria-selected', Math.round(mid) === i);
      });
    };
    const days = () => fill(dayW, Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => i + 1));
    const show = () => {
      touched = false;
      read();
      const thisYear = new Date().getFullYear();
      firstYear = Math.min(y, thisYear - 10);
      fill(yearW, Array.from({ length: Math.max(y, thisYear + 5) - firstYear + 1 }, (_, i) => firstYear + i));
      fill(monthW, MONTHS);
      days();
      [[dayW, d - 1], [monthW, m - 1], [yearW, y - firstYear]].forEach(([w, i]) => { w.scrollTop = i * H; paint(w); });
    };
    const setOpen = (on) => {
      drop.classList.toggle('open', on);
      toggle.setAttribute('aria-expanded', on);
      if (on) {
        show();
        setTimeout(() => drop.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 260);
      }
    };
    const commit = () => {
      const at = (w) => Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / H)));
      y = firstYear + at(yearW);
      m = at(monthW) + 1;
      const wanted = at(dayW) + 1;
      days();
      d = Math.min(wanted, dayW.children.length);
      paint(dayW);
      const value = `${y}-${pad(m)}-${pad(d)}`;
      if (value !== input.value) {
        own = true;
        input.value = value;
      }
    };

    [dayW, monthW, yearW].forEach((w) => {
      let frame = 0, idle = 0, row = -1, held = false, turn = 0;
      const index = () => Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / H)));
      const go = (i) => w.scrollTo({ top: Math.max(0, Math.min(w.children.length - 1, i)) * H, behavior: 'smooth' });
      const settle = () => { if (!held && drop.classList.contains('open') && Math.abs(w.scrollTop - index() * H) > 0.5) go(index()); };
      const rest = () => { clearTimeout(idle); idle = setTimeout(settle, 140); };
      const use = () => { touched = true; wake(); };

      w.addEventListener('scroll', () => {
        rest();
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!drop.classList.contains('open')) return;
          paint(w);
          if (!touched) return;
          if (row !== -1 && index() !== row) tick();
          row = index();
          commit();
        });
      }, { passive: true });
      w.addEventListener('pointerdown', () => { row = index(); use(); });
      w.addEventListener('touchstart', () => { held = true; row = index(); use(); }, { passive: true });
      ['touchend', 'touchcancel'].forEach((t) => w.addEventListener(t, () => { held = false; wake(); rest(); }, { passive: true }));
      // Mouse wheel and trackpad: one row at a time.
      w.addEventListener('wheel', (e) => {
        e.preventDefault();
        row = index();
        use();
        turn += e.deltaMode === 1 ? e.deltaY * H : e.deltaY;
        if (Math.abs(turn) < H) return;
        go(index() + Math.sign(turn));
        turn = 0;
      }, { passive: false });
      w.addEventListener('click', (e) => {
        const i = [...w.children].indexOf(e.target.closest('.wheel-item'));
        if (i < 0) return;
        row = index();
        use();
        go(i);
      });
      w.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        row = index();
        use();
        go(index() + (e.key === 'ArrowUp' ? -1 : 1));
      });
      // Keep a spin from dragging the sheet behind it.
      w.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    });
    toggle.addEventListener('click', () => { wake(); setOpen(!drop.classList.contains('open')); });
    // The app sets the date when a form opens: refresh the label and fold the wheel.
    new MutationObserver(() => {
      label();
      if (!own) setOpen(false);
      own = false;
    }).observe(input, { attributes: true, attributeFilter: ['value'] });
    label();
  });
})();

// Eased mouse-wheel scrolling. Touch and trackpads keep their native momentum.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let target = 0, pos = 0, last = 0, raf = 0, padUntil = 0;
  const max = () => document.documentElement.scrollHeight - innerHeight;
  const inner = (el) => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    }
    return false;
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  function step(now) {
    // Based on elapsed time, so the speed is the same at 60 and 120 Hz and after a slow frame.
    const dt = Math.min(50, Math.max(0, now - last));
    last = now;
    pos += (target - pos) * (1 - Math.exp(-dt / 90));
    // Stop 1px short: creeping through the last fraction shows as ticking.
    const done = Math.abs(target - pos) < 1;
    scrollTo({ top: done ? target : pos, behavior: 'instant' });
    raf = done ? 0 : requestAnimationFrame(step);
  }
  addEventListener('wheel', (e) => {
    const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    // A trackpad mixes small and large steps. Stay native for the whole swipe,
    // because switching between the two is what jerks.
    if (Math.abs(d) < 50 || e.timeStamp < padUntil) { padUntil = e.timeStamp + 400; return stop(); }
    if (e.ctrlKey || e.shiftKey || e.target.closest('.modal-backdrop') || inner(e.target)) return stop();
    e.preventDefault();
    if (!raf) { pos = target = scrollY; last = performance.now(); raf = requestAnimationFrame(step); }
    target = Math.max(0, Math.min(max(), target + d));
  }, { passive: false });
  ['mousedown', 'keydown', 'touchstart'].forEach((t) => addEventListener(t, stop, { passive: true }));
})();

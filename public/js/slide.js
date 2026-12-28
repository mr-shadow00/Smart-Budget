// "Slide to save": replaces a button marked data-slide, so an entry cannot be
// added by an accidental tap. Sliding to the end clicks the hidden button.
(function () {
  document.querySelectorAll('button[data-slide]').forEach((button) => {
    const track = document.createElement('div');
    track.className = 'slide';
    track.innerHTML = '<span class="slide-fill"></span><span class="slide-label"></span><button type="button" class="slide-thumb"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="s-arrow" d="m9 5 7 7-7 7"/><path class="s-check" pathLength="1" d="m5 12.5 4.5 4.5L19 7.5"/></svg></button>';
    button.after(track);
    button.hidden = true;
    const [fill, label, thumb] = track.children;
    let x = 0, grab = null, done = false, timer;

    const max = () => track.clientWidth - thumb.offsetWidth - 8;
    const move = (to) => {
      x = Math.max(0, Math.min(max(), to));
      thumb.style.translate = `${x}px 0`;
      fill.style.width = `${x + thumb.offsetWidth}px`; // the trail ends exactly where the handle does
      label.style.opacity = 1 - Math.min(1, x / (max() * 0.6 || 1));
    };
    const reset = () => {
      clearTimeout(timer);
      done = false;
      grab = null;
      track.classList.remove('dragging', 'done', 'failed');
      move(0);
    };
    const confirm = () => {
      if (done) return;
      done = true;
      track.classList.add('done');
      move(max());
      navigator.vibrate?.(15);
      button.click();
      // If the form refused (say, no amount), slide back so it can be tried again.
      timer = setTimeout(reset, 1200);
    };
    // The form refused the entry: no tick, give a shake and slide back.
    const error = button.closest('.modal-backdrop')?.querySelector('.auth-error');
    if (error) {
      new MutationObserver(() => {
        if (!done || !error.textContent.trim()) return;
        clearTimeout(timer);
        track.classList.remove('done');
        track.classList.add('failed');
        move(0);
        timer = setTimeout(reset, 600);
      }).observe(error, { childList: true, characterData: true, subtree: true });
    }
    const name = () => {
      const text = `Slide to ${button.textContent.trim().toLowerCase()}`;
      label.textContent = text;
      thumb.setAttribute('aria-label', `${text}, or press Enter`);
      reset();
    };

    thumb.addEventListener('pointerdown', (e) => {
      if (done) return;
      grab = e.clientX - x;
      track.classList.add('dragging');
      thumb.setPointerCapture(e.pointerId);
    });
    thumb.addEventListener('pointermove', (e) => { if (grab !== null) move(e.clientX - grab); });
    const release = () => {
      if (grab === null) return;
      grab = null;
      track.classList.remove('dragging');
      if (x >= max() * 0.88) confirm(); else move(0);
    };
    thumb.addEventListener('pointerup', release);
    thumb.addEventListener('pointercancel', () => { grab = null; track.classList.remove('dragging'); move(0); });
    thumb.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!e.repeat) confirm();
    });
    thumb.addEventListener('click', (e) => e.preventDefault());
    track.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    // The app renames the button when the entry type changes or a form opens.
    new MutationObserver(name).observe(button, { childList: true });
    name();
    button.closest('.modal-backdrop')?.addEventListener('transitionend', (e) => { if (!e.currentTarget.classList.contains('open')) reset(); });
  });
})();

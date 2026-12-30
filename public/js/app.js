// public/js/app.js
// Vanilla JS SPA — no build step needed, so it runs straight off the
// filesystem inside the Docker image.

(() => {
  'use strict';

  /* ============== tiny helpers ============== */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const CURRENCIES = [
    ['USD', 'US Dollar'], ['EUR', 'Euro'], ['GBP', 'British Pound'],
    ['JPY', 'Japanese Yen'], ['CAD', 'Canadian Dollar'], ['AUD', 'Australian Dollar'],
    ['INR', 'Indian Rupee'], ['BDT', 'Bangladeshi Taka'], ['CNY', 'Chinese Yuan'],
    ['CHF', 'Swiss Franc'], ['SEK', 'Swedish Krona'], ['NZD', 'New Zealand Dollar'],
    ['SGD', 'Singapore Dollar'], ['AED', 'UAE Dirham']
  ];
  const CURRENCY_SYMBOLS = {
    USD: '$', EUR: '€', GBP: '£', JPY: '¥', CAD: '$', AUD: '$', INR: '₹',
    BDT: '৳', CNY: '¥', CHF: 'CHF', SEK: 'kr', NZD: '$', SGD: '$', AED: 'د.إ'
  };

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function monthKey(year, month) { return `${year}-${pad2(month + 1)}`; }
  function monthLabel(year, month) {
    return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
      .format(new Date(year, month, 1));
  }
  // The built-in Savings category is stored with an emoji; show our line icon instead.
  const uiIcon = (i) => (i === '\u{1F3E6}' ? '<svg class="ic" aria-hidden="true"><use href="#i-bank"/></svg>' : i);
  const amountsHidden = () => document.documentElement.classList.contains('hide-amounts');
  function fmtMoney(amount, currency) {
    if (amountsHidden()) return `${CURRENCY_SYMBOLS[currency] || currency} ****`;
    try {
      const parts = new Intl.NumberFormat(undefined, { style: 'currency', currency }).formatToParts(amount || 0);
      // For code-style currencies (e.g. BDT) put the minus right before the
      // digits ("BDT -1,446.31") instead of before the code ("-BDT 1,446.31").
      const cur = parts.find((p) => p.type === 'currency');
      const minus = parts.findIndex((p) => p.type === 'minusSign');
      if (minus !== -1 && cur && /^[A-Za-z]{2,}/.test(cur.value)) {
        const sign = parts.splice(minus, 1)[0];
        const firstDigit = parts.findIndex((p) => p.type === 'integer');
        parts.splice(firstDigit, 0, sign);
      }
      return parts.map((p) => p.value).join('');
    } catch (e) {
      return `${CURRENCY_SYMBOLS[currency] || currency} ${(amount || 0).toFixed(2)}`;
    }
  }
  // Sign + amount for ledger rows; for code-style currencies the sign sits
  // right before the digits ("BDT −1,800.00") rather than before the code.
  function fmtSigned(sign, amount, currency) {
    const s = fmtMoney(Math.abs(amount), currency);
    return /^[A-Za-z]{2,}/.test(s) ? s.replace(/^([A-Za-z]{2,}[\s\u00a0]*)/, `$1${sign}`) : sign + s;
  }
  function escapeHtml(s) {
    return (s || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // ---- text-fitting helper, used by the chart-page category donuts
  // so a long total (e.g. a big BDT figure) can never spill outside
  // the ring it's supposed to sit inside. ----
  function estimateTextWidth(text, fontPx, charWidthFactor) {
    return String(text).length * fontPx * (charWidthFactor || 0.62);
  }

  // Tries the label at the ideal font size, shrinks it down to a floor
  // if needed, and if it still won't fit even then, grows the circle
  // itself rather than let the text spill past its edge.
  function fitCenterLabel(text, size, padding, maxFont, minFont) {
    const available = size - padding;
    let font = maxFont;
    if (estimateTextWidth(text, font) > available) {
      font = available / (String(text).length * 0.62);
    }
    if (font < minFont) {
      font = minFont;
      size = Math.ceil(estimateTextWidth(text, font) + padding);
    }
    return { font: Math.max(minFont, Math.min(maxFont, font)), size };
  }


  /* ============== API wrapper ============== */
  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Local-Date': todayStr(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.message) || (data && data.error) || 'Request failed');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ============== global state ============== */
  const state = {
    settings: { currency: 'USD', theme: 'dark', displayName: 'My Budget' },
    categories: [],
    savings: [],
    loans: [],
    activeTab: 'home',
    month: (() => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() }; })(),
    allTime: false,
    typeFilter: '',
    methodFilter: '',
    search: '',
    editingCatId: null,
    calendarSelectedDate: null
  };

  /* ============== toast ============== */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  /* ============== theme ============== */
  // "auto" follows the phone's own light/dark setting.
  const phoneLight = window.matchMedia('(prefers-color-scheme: light)');
  function applyTheme(theme) {
    const mode = theme === 'light' || theme === 'dark' ? theme : 'auto';
    const shown = mode === 'auto' ? (phoneLight.matches ? 'light' : 'dark') : mode;
    document.documentElement.setAttribute('data-theme', shown);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', shown === 'light' ? '#efeae0' : '#14181c');
    const label = { auto: 'Theme: follows phone', dark: 'Theme: dark', light: 'Theme: light' }[mode];
    $('#theme-toggle').title = label;
    $('#theme-toggle').setAttribute('aria-label', label + '. Tap to change.');
    $('#theme-toggle').dataset.mode = mode;
    try { localStorage.setItem('sbTheme', mode); } catch (e) { /* optional */ }
  }
  // The new theme spreads out from the toggle button in a growing circle.
  function revealTheme(mode) {
    const root = document.documentElement;
    const shown = mode === 'auto' ? (phoneLight.matches ? 'light' : 'dark') : mode;
    if (!document.startViewTransition || shown === root.getAttribute('data-theme') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) { applyTheme(mode); return; }
    const box = $('#theme-toggle').getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('theme-reveal');
    const vt = document.startViewTransition(() => applyTheme(mode));
    vt.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
    )).catch(() => {});
    vt.finished.finally(() => root.classList.remove('theme-reveal'));
  }
  phoneLight.addEventListener('change', () => { if (!['light', 'dark'].includes((state.settings || {}).theme)) applyTheme('auto'); });

  /* ============== hide amounts, quick lock, Face ID ============== */
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* optional */ } }
  };
  function applyPrivacy(on) {
    document.documentElement.classList.toggle('hide-amounts', on);
    const b = $('#privacy-toggle');
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', on ? 'Show amounts' : 'Hide amounts');
    store.set('sbHide', on ? '1' : '0');
  }

  const AMOUNTS = '.hm-balance, .hm-sub, .hm-wallet-val, .hm-tile-val, .hm-pill, .hm-bank-list b, .bank-box b, .tx-amount, #hm-donut-val, .hm-leg-amt, .hm-cal-stat, .hm-cal-list, .owed-amount, .owed-summary-value, .goal-amount-line';
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  // Resolves once the screen has stopped redrawing.
  const settled = () => new Promise((done) => {
    let timer;
    const finish = () => { watcher.disconnect(); clearTimeout(limit); done(); };
    const bump = () => { clearTimeout(timer); timer = setTimeout(finish, 120); };
    const watcher = new MutationObserver(bump);
    watcher.observe($('#screen-app'), { childList: true, subtree: true, characterData: true });
    const limit = setTimeout(finish, 1500);
    bump();
  });
  // Digits and stars spin, then lock into place from left to right.
  function scramble() {
    const parts = [];
    $$('#screen-app :is(' + AMOUNTS + ')').forEach((el) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        if (/[0-9*]/.test(node.nodeValue) && !parts.some((p) => p.node === node)) parts.push({ node, text: node.nodeValue });
      }
    });
    const start = performance.now();
    const spin = '0123456789*';
    const frame = (now) => {
      const t = Math.min(1, (now - start) / 550);
      parts.forEach(({ node, text }) => {
        node.nodeValue = [...text].map((ch, i) => (!/[0-9*]/.test(ch) || t >= (i + 1) / text.length ? ch : spin[Math.floor(Math.random() * spin.length)])).join('');
      });
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  let swapping = false;
  async function togglePrivacy() {
    if (swapping) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyPrivacy(!amountsHidden());
      setActiveTab(state.activeTab);
      return;
    }
    swapping = true;
    const root = document.documentElement;
    root.classList.add('amounts-out');
    await wait(170);
    applyPrivacy(!amountsHidden());
    const redrawn = settled();
    setActiveTab(state.activeTab);
    await redrawn;
    scramble();
    root.classList.remove('amounts-out');
    await wait(600);
    swapping = false;
  }

  async function unlockWithFace() {
    try {
      const options = await api('/auth/passkey/login/options', { method: 'POST' });
      await api('/auth/passkey/login/verify', { method: 'POST', body: await Passkey.get(options) });
      await bootApp();
    } catch (err) {
      $('#login-error').textContent = err.name === 'NotAllowedError' ? 'Face ID cancelled. Try again or use your PIN.' : err.message;
    }
  }
  const passkeyCount = async () => (await api(`/auth/passkey/status?host=${encodeURIComponent(location.hostname)}`)).count;
  async function showFaceSettings() {
    const ok = Passkey.supported();
    const count = ok ? await passkeyCount().catch(() => 0) : 0;
    $('#face-add').disabled = !ok;
    $('#face-remove').hidden = !count;
    $('#face-note').textContent = !ok ? 'Face ID needs a trusted https:// address.'
      : count ? 'Face ID unlock is on. Your PIN still works.' : 'Unlock with Face ID instead of typing your PIN.';
  }
  async function addFace() {
    try {
      const options = await api('/auth/passkey/register/options', { method: 'POST' });
      await api('/auth/passkey/register/verify', { method: 'POST', body: await Passkey.create(options) });
      toast('Face ID unlock is ready');
    } catch (err) {
      toast(err.name === 'InvalidStateError' ? 'This phone is already set up' : err.name === 'NotAllowedError' ? 'Face ID setup cancelled' : err.message);
    }
    showFaceSettings();
  }

  /* ============== screens ============== */
  function showScreen(id) {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    $(id).classList.add('active');
  }

  /* ============== PIN pad (shared by setup + login) ============== */
  function buildPinPad(container, dotsEl, opts) {
    const { onSubmit, minLen = 4, maxLen = 8 } = opts;
    let buffer = '';

    function renderDots() {
      dotsEl.innerHTML = '';
      const count = Math.max(buffer.length, minLen);
      for (let i = 0; i < count; i++) {
        const d = document.createElement('div');
        d.className = 'pin-dot' + (i < buffer.length ? ' filled' : '');
        dotsEl.appendChild(d);
      }
    }

    function addDigit(d) {
      if (buffer.length >= maxLen) return;
      buffer += d;
      renderDots();
    }
    function backspace() {
      buffer = buffer.slice(0, -1);
      renderDots();
    }
    function reset() {
      buffer = '';
      renderDots();
    }
    function submit() {
      if (buffer.length < minLen) return;
      onSubmit(buffer);
    }

    container.innerHTML = '';
    const layout = ['1','2','3','4','5','6','7','8','9','clear','0','enter'];
    layout.forEach((key) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      if (key === 'clear') {
        btn.className = 'key-btn key-action';
        btn.textContent = 'Clear';
        btn.addEventListener('click', reset);
      } else if (key === 'enter') {
        btn.className = 'key-btn key-enter';
        btn.textContent = '✓';
        btn.addEventListener('click', submit);
      } else {
        btn.className = 'key-btn';
        btn.textContent = key;
        btn.addEventListener('click', () => addDigit(key));
      }
      container.appendChild(btn);
    });

    renderDots();
    return { reset, backspace, submit, getValue: () => buffer };
  }

  /* ============== setup screen ============== */
  let setupStage = 'create'; // 'create' | 'confirm'
  let firstPin = '';
  let setupPad = null;

  function initSetupScreen() {
    setupStage = 'create';
    firstPin = '';
    $('#setup-step-label').textContent = 'Choose a 4-8 digit PIN to lock this budget.';
    $('#setup-error').textContent = '';
    setupPad = buildPinPad($('#setup-keypad'), $('#setup-dots'), {
      onSubmit: handleSetupSubmit
    });
  }

  function handleSetupSubmit(value) {
    if (setupStage === 'create') {
      firstPin = value;
      setupStage = 'confirm';
      $('#setup-step-label').textContent = 'Enter the same PIN again to confirm.';
      $('#setup-error').textContent = '';
      setupPad.reset();
    } else {
      if (value !== firstPin) {
        $('#setup-error').textContent = "PINs didn't match — try again from the start.";
        setupStage = 'create';
        firstPin = '';
        $('#setup-step-label').textContent = 'Choose a 4-8 digit PIN to lock this budget.';
        setupPad.reset();
        return;
      }
      api('/auth/setup', { method: 'POST', body: { pin: value } })
        .then(() => bootApp())
        .catch((err) => {
          $('#setup-error').textContent = err.message || 'Could not set up PIN.';
          setupPad.reset();
        });
    }
  }

  /* ============== login screen ============== */
  function initLoginScreen() {
    $('#login-error').textContent = '';
    const input = $('#login-pin-input');
    input.value = '';

    function submitLogin() {
      const pin = input.value.trim();
      if (!pin) return;
      api('/auth/login', { method: 'POST', body: { pin } })
        .then(() => bootApp())
        .catch((err) => {
          $('#login-error').textContent = err.message || 'Incorrect PIN.';
          input.value = '';
          input.focus();
        });
    }

    $('#login-submit-btn').onclick = submitLogin;
    $('#face-unlock').hidden = true;
    $('#face-unlock').onclick = unlockWithFace;
    if (Passkey.supported()) passkeyCount().then((n) => { $('#face-unlock').hidden = !n; }).catch(() => {});
    input.onkeydown = (e) => { if (e.key === 'Enter') submitLogin(); };
    input.focus();
  }

  /* ============== tabs ============== */
  // One highlight per bar slides under whichever tab is active.
  function glideNav() {
    [$('.bn-btn.active .bn-pill'), $('.tab-btn.active')].forEach((el) => {
      if (!el || !el.offsetWidth) return;
      const bar = el.closest('.bottom-nav') || el.parentElement;
      const a = el.getBoundingClientRect(), b = bar.getBoundingClientRect();
      bar.classList.add('glide');
      bar.style.setProperty('--gx', `${a.left - b.left - bar.clientLeft}px`);
      bar.style.setProperty('--gy', `${a.top - b.top - bar.clientTop}px`);
      bar.style.setProperty('--gw', `${a.width}px`);
      bar.style.setProperty('--gh', `${a.height}px`);
    });
  }
  window.addEventListener('resize', glideNav);

  function setActiveTab(tab) {
    // Pages slide in from the side you are heading towards.
    const order = $$('.tab-btn').map((b) => b.dataset.tab);
    $('#pane-' + tab).style.setProperty('--from', order.indexOf(tab) < order.indexOf(state.activeTab) ? '-18px' : '18px');
    state.activeTab = tab;
    $$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.bn-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.tab-pane').forEach((p) => p.classList.remove('active'));
    $('#pane-' + tab).classList.add('active');
    glideNav();
    $('#fab-add').classList.add('hidden'); // replaced by the New entry card on Home
    $('.app-shell').classList.toggle('wide', tab === 'home');

    if (tab === 'home') loadHome();
    if (tab === 'charts') loadCharts();
    if (tab === 'calendar') loadCalendar();
    if (tab === 'categories') renderCategoryList();
    if (tab === 'saving') loadSaving();
    if (tab === 'owed') loadOwed();
    if (tab === 'settings') {
      populateSettingsForm();
      const banks = $('#settings-bank');
      banks.dataset.edit = banks.dataset.mode = '';
      showWalletHint('#pane-settings');
      showAutoBackup();
      showFaceSettings();
    }
  }

  function renderAutoBackup({ intervalDays, backups }) {
    $('#auto-days').value = intervalDays;
    $('#auto-note').textContent = intervalDays ? `Backing up every ${intervalDays} day${intervalDays === 1 ? '' : 's'}.` : 'Automatic backup is off.';
    $('#auto-list').innerHTML = backups.map((b) =>
      `<li><span>${escapeHtml(new Date(b.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}<small>${Math.max(1, Math.round(b.size / 1024))} KB</small></span><a href="/api/backup/auto/file/${encodeURIComponent(b.name)}" download>Download</a></li>`).join('') || '<li>No backups yet.</li>';
  }
  async function autoBackup(path, options, done) {
    try {
      renderAutoBackup(await api('/backup/auto' + path, options));
      if (done) toast(done);
    } catch (e) { toast(e.message || 'Could not reach the server'); }
  }
  const showAutoBackup = () => autoBackup('');

  /* ============== home tab: hero + breakdown + ledger ============== */
  function findCategory(name, type) {
    return state.categories.find((c) => c.name === name && (!type || c.type === type))
      || state.categories.find((c) => c.name === name);
  }

  async function loadHome() {
    const month = state.allTime ? '' : monthKey(state.month.year, state.month.month);
    $('#month-label').textContent = state.allTime ? 'All time' : monthLabel(state.month.year, state.month.month);

    const [summary, txRes, trRes, loanRes, allTxRes] = await Promise.all([
      api('/transactions/summary' + (month ? `?month=${month}` : '')),
      api('/transactions' + buildTxQuery(month)),
      api('/transfers' + (month ? `?month=${month}` : '')),
      api('/loans'),
      api('/transactions')
    ]);

    renderHero(summary);
    renderHomeExtras(summary, allTxRes.transactions || []);

    // Bank<->cash changes show in the ledger only when no filter would hide them.
    let items = txRes.transactions;
    if (!state.typeFilter && !state.methodFilter && !state.search) {
      const changes = trRes.transfers.map((t) => ({ ...t, kind: 'change' }));
      items = items.concat(changes);
    }

    // Loans: one row when the money goes out/in, and another when it comes
    // back / is repaid. They show in the ledger only; they are not income or
    // expense, so the income and expense totals above are not affected.
    items = items.concat(loanLedgerEvents(loanRes.loans, month));
    if (state.methodFilter === 'bank' && state.bankFilter) {
      const banks = state.banks || [];
      const owner = (id) => (banks.some((b) => b.id === id) ? id : (banks[0] || {}).id);
      const mine = (method, id) => method === 'bank' && owner(id) === state.bankFilter;
      items = items.filter((t) => t.kind !== 'change' && owner(t.bankId) === state.bankFilter);
      // An account's history includes money moved in or out of it.
      if (!state.typeFilter && !state.search) {
        items = items.concat(trRes.transfers
          .filter((t) => mine(t.from, t.fromBank) || mine(t.to, t.toBank))
          .map((t) => ({ ...t, kind: 'change' })));
      }
    }
    items.sort((a, b) =>
      a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0));
    renderTxList(items);
    requestAnimationFrame(fitLedger);
  }

  function loanLedgerEvents(loans, month) {
    if (state.typeFilter) return []; // loans are neither income nor expense
    const needle = (state.search || '').toLowerCase();
    const events = [];
    const add = (loan, phase, date, method, createdAt) => {
      if (!date) return;
      if (month && !date.startsWith(month)) return;
      if (state.methodFilter && method !== state.methodFilter) return;
      if (needle && !((loan.name || '').toLowerCase().includes(needle)
        || (loan.description || '').toLowerCase().includes(needle))) return;
      const borrowed = loan.direction === 'borrowed';
      // money flows: lent -> out then in; borrowed -> in then out
      const moneyIn = phase === 'given' ? borrowed : !borrowed;
      let desc;
      if (!borrowed) desc = phase === 'given' ? `Lent to ${loan.name}` : `${loan.name} paid back`;
      else desc = phase === 'given' ? `Borrowed from ${loan.name}` : `Repaid ${loan.name}`;
      events.push({
        id: `loan-${loan.id}-${phase}`,
        kind: 'loan',
        desc,
        note: loan.description || '',
        amount: loan.amount,
        moneyIn,
        method,
        bankId: phase === 'settled' && loan.settleMethod ? loan.settleBankId : loan.bankId,
        date,
        createdAt
      });
    };
    for (const l of loans) {
      add(l, 'given', l.date, l.method, l.createdAt || 0);
      if (l.paidBack && l.paidBackDate) {
        add(l, 'settled', l.paidBackDate, l.settleMethod || l.method, (l.createdAt || 0) + 1);
      }
    }
    return events;
  }

  function buildTxQuery(month) {
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    if (state.typeFilter) params.set('type', state.typeFilter);
    if (state.methodFilter) params.set('method', state.methodFilter);
    if (state.search) params.set('q', state.search);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }


  function goalHistory(goal) {
    const added = goal.contributions || [];
    if (goal.type === 'dps') {
      if (added.length >= goal.months) return `All ${goal.months} paid · ready to collect`;
      const paid = added.some((c) => c.date.slice(0, 7) === todayStr().slice(0, 7));
      return `${added.length} of ${goal.months} paid · ${paid ? 'this month done' : 'due this month'}`;
    }
    if (!added.length) return 'Nothing added yet';
    const last = Math.max(...added.map((c) => c.createdAt || Date.parse(c.date)));
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(last).setHours(0, 0, 0, 0)) / 86400000);
    const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
    return `Added ${added.length === 1 ? 'once' : `${added.length} times`} · last ${when}`;
  }

  /* ============== home dashboard cards ============== */
  const DONUT_FALLBACK = ['#d98e4a', '#6fae82', '#5b7fa8', '#c0708f', '#b7a14e', '#8b6fb5', '#4fb3b3', '#e0645c'];

  // Shrinks a single-line element's font until it fits its box, so long
  // amounts never wrap or get cut off (phone layout).
  function fitHomeText() {
    document.querySelectorAll('#pane-home .hm-balance, #pane-home .hm-wallet-val, #pane-home .hm-tile-val').forEach((el) => {
      el.style.fontSize = '';
      if (!el.clientWidth) return;
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && size > 10) {
        size -= 0.5;
        el.style.fontSize = size + 'px';
      }
    });
  }
  let fitTimer = null;
  window.addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitHomeText, 120); });

  // Like fmtMoney, but a code-style currency (e.g. BDT) is wrapped in a small
  // span so the phone layout can put it on its own line above the number.
  function moneyHtml(amount, currency) {
    const s = fmtMoney(amount, currency);
    const m = s.match(/^([A-Za-z]{2,})[\s\u00a0]*(.*)$/);
    return m ? `<span class="hm-code">${escapeHtml(m[1])}</span><span class="hm-num">${escapeHtml(m[2])}</span>` : `<span class="hm-num">${escapeHtml(s)}</span>`;
  }

  function homeGreeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  function setPill(id, cur, prev, goodWhenUp) {
    const el = $(id);
    el.className = 'hm-pill';
    el.textContent = '';
    if (state.allTime || !prev) return;
    const pct = Math.round(((cur - prev) / prev) * 100);
    const up = pct >= 0;
    el.textContent = `${up ? '▲' : '▼'} ${Math.abs(pct)}%`;
    el.classList.add('show', up === goodWhenUp ? 'up' : 'down');
  }

  function sumMonth(allTx, key, type) {
    let n = 0;
    for (const t of allTx) if (t.type === type && t.date.startsWith(key)) n += t.amount;
    return n;
  }

  function renderHomeExtras(summary, allTx) {
    state.homeTx = allTx;
    const cur = state.settings.currency;
    const label = state.allTime ? 'All time' : monthLabel(state.month.year, state.month.month);

    $('#hm-greeting').textContent = homeGreeting();
    $('#hm-sub').textContent = `${label}: ${fmtMoney(summary.expense, cur)} spent, ${fmtMoney(summary.income, cur)} earned.`;
    $('#hm-lent').textContent = fmtMoney(summary.outstandingLoans, cur);
    $('#hm-borrowed').textContent = fmtMoney(summary.owedByMe, cur);

    // % change against the month before (only when a single month is shown)
    let prevKey = null;
    if (!state.allTime) {
      const pd = new Date(state.month.year, state.month.month - 1, 1);
      prevKey = monthKey(pd.getFullYear(), pd.getMonth());
    }
    const prevIn = prevKey ? sumMonth(allTx, prevKey, 'income') : 0;
    const prevOut = prevKey ? sumMonth(allTx, prevKey, 'expense') : 0;
    setPill('#hm-income-pill', summary.income, prevIn, true);
    setPill('#hm-expense-pill', summary.expense, prevOut, false);
    $('#hm-income-foot').textContent = prevIn ? `vs ${fmtMoney(prevIn, cur)} last month` : 'this period';
    $('#hm-expense-foot').textContent = prevOut ? `vs ${fmtMoney(prevOut, cur)} last month` : 'this period';

    const months = last12MonthKeys().map((m) => ({
      ...m,
      income: sumMonth(allTx, m.key, 'income'),
      expense: sumMonth(allTx, m.key, 'expense')
    }));
    renderHomeBars(months);
    renderHomeDonut(summary, label);
    renderHomeCalendar();
    fitHomeText();
  }

  /* Shared Home-style income vs expenses chart, used on Home and Charts. */
  let barTipTimer = null;
  function renderHomeBars(months, targetSelector = '#hm-bars') {
    const wrap = $(targetSelector);
    if (!wrap) return;
    const cur = state.settings.currency;
    const W = 600, top = 6, base = 200, H = base + 28;
    const gw = W / months.length;
    const max = Math.max(1, ...months.map((m) => Math.max(m.income, m.expense)));
    const selKey = state.allTime ? null : monthKey(state.month.year, state.month.month);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Income versus expenses, last 12 months">`;
    months.forEach((m, i) => {
      const cx = gw * i + gw / 2;
      const isSel = m.key === selKey;
      const dim = selKey && !isSel ? ' dim' : '';
      svg += `<g class="hm-bar-col" data-i="${i}"><rect x="${gw * i}" y="0" width="${gw}" height="${H}" fill="transparent"/>`;
      [[m.income, cx - 17, 'in'], [m.expense, cx + 2, 'out']].forEach(([v, x, kind]) => {
        const h = v > 0 ? Math.max(4, (v / max) * (base - top)) : 0;
        svg += `<rect class="bar ${kind}${dim}" x="${x}" y="${base - h}" width="15" height="${h}" rx="4"/>`;
      });
      svg += `<text class="hm-bar-label${isSel ? ' cur' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${escapeHtml(m.label)}</text></g>`;
    });
    svg += '</svg><div class="hm-tip"></div>';
    wrap.innerHTML = svg;

    const tip = wrap.querySelector('.hm-tip');
    const show = (g) => {
      const m = months[+g.dataset.i];
      const wr = wrap.getBoundingClientRect();
      const gr = g.getBoundingClientRect();
      tip.innerHTML = `<b>${escapeHtml(m.label)}</b>
        <div><span>Income</span><span>${fmtMoney(m.income, cur)}</span></div>
        <div><span>Expenses</span><span>${fmtMoney(m.expense, cur)}</span></div>`;
      const half = 70;
      const x = Math.min(Math.max(gr.left - wr.left + gr.width / 2, half), wr.width - half);
      tip.style.left = x + 'px';
      tip.style.top = (gr.top - wr.top + 4) + 'px';
      tip.classList.add('show');
      wrap.classList.add('has-hover');
      wrap.querySelectorAll('.hm-bar-col').forEach((c) => c.classList.toggle('hover', c === g));
    };
    const hide = () => {
      tip.classList.remove('show');
      wrap.classList.remove('has-hover');
      wrap.querySelectorAll('.hm-bar-col').forEach((c) => c.classList.remove('hover'));
    };
    // Mouse: the pop-up follows the pointer and goes away when it leaves.
    // Touch: there is no "leaving", so a tap shows the pop-up for 3 seconds.
    clearTimeout(barTipTimer);
    let lastPointer = 'mouse';
    wrap.onpointerdown = (e) => { lastPointer = e.pointerType || 'mouse'; };
    wrap.onpointerleave = (e) => { if ((e.pointerType || lastPointer) !== 'touch') hide(); };
    wrap.querySelectorAll('.hm-bar-col').forEach((g) => {
      g.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') show(g); });
      g.addEventListener('click', () => {
        show(g);
        if (lastPointer === 'touch') {
          clearTimeout(barTipTimer);
          barTipTimer = setTimeout(hide, 3000);
        }
      });
    });
  }

  /* Category donut: rounded, gapped segments that grow on hover. */
  function renderHomeDonut(summary, label) {
    $('#hm-donut-sub').textContent = label;
    const cur = state.settings.currency;
    const rows = Object.entries(summary.byCategory || {})
      .map(([name, v]) => ({ name, amount: v.expense || 0 }))
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    const total = rows.reduce((n, r) => n + r.amount, 0);

    // Categories can share near-identical colours; keep every segment distinguishable.
    const rgb = (hex) => { const h = String(hex).replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16) || 0); };
    const close = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 70; };
    const used = ['#7b8088']; // the grey "Other" colour is always taken
    const pickColor = (preferred) => {
      if (preferred && !used.some((u) => close(u, preferred))) return preferred;
      return DONUT_FALLBACK.find((f) => !used.some((u) => close(u, f))) || preferred || DONUT_FALLBACK[0];
    };
    const shown = [];
    let rest = 0;
    // Name the top four; a lone fifth is named too rather than shown as "Other".
    const named = rows.length <= 5 ? 5 : 4;
    rows.forEach((r) => {
      if (shown.length < named) {
        const cat = findCategory(r.name, 'expense');
        const color = pickColor(cat && cat.color);
        used.push(color);
        shown.push({ ...r, color });
      } else rest += r.amount;
    });
    if (rest > 0) shown.push({ name: 'Other', amount: rest, color: '#7b8088' });

    const SW = 18, GAP = 6, R = 58, C = 2 * Math.PI * R;
    const single = shown.length === 1;
    let svg = `<svg viewBox="0 0 160 160" aria-label="Spending by category">`;
    if (!shown.length) svg += `<circle cx="80" cy="80" r="${R}" fill="none" stroke="var(--hm-dim)" stroke-width="2" stroke-dasharray="2 8" stroke-linecap="round"/>`;
    let offset = 0;
    const finals = [];
    // Tiny slices get a minimum length so their dots never pile on each other.
    const MIN = SW + GAP;
    const tiny = shown.filter((r) => (r.amount / total) * C < MIN);
    const bigSum = total - tiny.reduce((n, r) => n + r.amount, 0);
    const bigC = C - tiny.length * MIN;
    shown.forEach((r, i) => {
      const len = tiny.includes(r) ? MIN : (r.amount / bigSum) * bigC;
      const L = single ? C : Math.max(0.01, len - SW - GAP);
      const start = single ? 0 : offset + SW / 2 + GAP / 2;
      finals.push(`${L} ${C - L}`);
      svg += `<circle class="hm-seg" data-i="${i}" cx="80" cy="80" r="${R}" fill="none" stroke="${r.color}"
        stroke-width="${SW}" stroke-linecap="${single ? 'butt' : 'round'}"
        stroke-dasharray="0 ${C}" stroke-dashoffset="${-start}"/>`;
      offset += len;
    });
    svg += '</svg>';
    const box = $('#hm-donut');
    box.innerHTML = svg;
    $('#hm-donut-val').textContent = fmtMoney(total, cur);
    $('#hm-donut-lbl').textContent = 'spent';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      box.querySelectorAll('.hm-seg').forEach((c, i) => { c.setAttribute('stroke-dasharray', finals[i]); });
    }));

    const legend = $('#hm-donut-legend');
    legend.innerHTML = shown.length ? shown.map((r, i) => `
      <div class="hm-leg-row" data-i="${i}">
        <i class="hm-leg-dot" style="background:${r.color}"></i>
        <span class="hm-leg-name">${escapeHtml(r.name)}</span>
        <span class="hm-leg-amt">${fmtMoney(r.amount, cur)}</span>
        <span class="hm-leg-pct">${Math.round((r.amount / total) * 100)}%</span>
      </div>`).join('') : '<div class="hm-empty-note">No spending in this period yet.</div>';

    const val = $('#hm-donut-val'), lbl = $('#hm-donut-lbl');
    const focus = (i) => {
      box.classList.add('has-hover');
      box.querySelectorAll('.hm-seg').forEach((c) => c.classList.toggle('hover', +c.dataset.i === i));
      legend.querySelectorAll('.hm-leg-row').forEach((c) => c.classList.toggle('hover', +c.dataset.i === i));
      const r = shown[i];
      val.textContent = fmtMoney(r.amount, cur);
      lbl.textContent = `${r.name} · ${Math.round((r.amount / total) * 100)}%`;
    };
    const blur = () => {
      box.classList.remove('has-hover');
      box.querySelectorAll('.hm-seg').forEach((c) => c.classList.remove('hover'));
      legend.querySelectorAll('.hm-leg-row').forEach((c) => c.classList.remove('hover'));
      val.textContent = fmtMoney(total, cur);
      lbl.textContent = 'spent';
    };
    [...box.querySelectorAll('.hm-seg'), ...legend.querySelectorAll('.hm-leg-row')].forEach((el) => {
      el.addEventListener('pointerenter', () => focus(+el.dataset.i));
      el.addEventListener('click', () => focus(+el.dataset.i));
      el.addEventListener('pointerleave', blur);
    });
  }

  /* ---- Home calendar card: pick a day, see its transactions ---- */
  function shiftHomeCalMonth(delta) {
    const c = state.homeCal;
    const d = new Date(c.year, c.month + delta, 1);
    c.year = d.getFullYear();
    c.month = d.getMonth();
    renderHomeCalendar();
  }

  function renderHomeCalendar() {
    if (!state.homeCal) {
      const t = new Date();
      state.homeCal = { sel: todayStr(), year: t.getFullYear(), month: t.getMonth() };
    }
    const c = state.homeCal;
    const cur = state.settings.currency;
    const today = todayStr();

    // right: the month grid (always 6 weeks so the card never changes height)
    $('#hm-cal-month').textContent = monthLabel(c.year, c.month);
    const ym = c.year * 12 + c.month;
    const slide = c.shown === undefined ? 0 : Math.sign(ym - c.shown);
    c.shown = ym;
    if (slide && !calm()) requestAnimationFrame(() => {
      const el = document.querySelector('.hm-cal-day');
      if (el) el.parentElement.animate([{ transform: `translateX(${slide * 32}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'ease-out' });
    });
    const lead = new Date(c.year, c.month, 1).getDay();
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(c.year, c.month, 1 - lead + i);
      const ds = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      const cls = ['hm-cal-day'];
      if (d.getMonth() !== c.month) cls.push('out');
      if (ds === today) cls.push('today');
      if (ds === c.sel) cls.push('sel');
      cells += `<button type="button" class="${cls.join(' ')}" data-date="${ds}" aria-label="${ds}"${ds === c.sel ? ' aria-pressed="true"' : ''}>${d.getDate()}</button>`;
    }
    $('#hm-cal-days').innerHTML = cells;

    // left: the selected day
    const [y, m, dd] = c.sel.split('-').map(Number);
    const dt = new Date(y, m - 1, dd);
    $('#hm-cal-dd').textContent = `${new Intl.DateTimeFormat(undefined, { month: 'short' }).format(dt).toUpperCase()} ${dd}`;
    const wd = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(dt);
    $('#hm-cal-wd').textContent = y === new Date().getFullYear() ? wd : `${wd} · ${y}`;
    $('#hm-cal-chip').hidden = c.sel !== today;
    $('#hm-cal-today').hidden = c.sel === today && c.year === new Date().getFullYear() && c.month === new Date().getMonth();

    const items = (state.homeTx || []).filter((t) => t.date === c.sel)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const inc = items.filter((t) => t.type === 'income').reduce((n, t) => n + t.amount, 0);
    const exp = items.filter((t) => t.type === 'expense').reduce((n, t) => n + t.amount, 0);
    $('#hm-cal-count').textContent = `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`;
    $('#hm-cal-in').textContent = inc ? fmtSigned('+', inc, cur) : 'No income';
    $('#hm-cal-out').textContent = exp ? fmtSigned('−', exp, cur) : 'No spending';
    $('#hm-cal-in').parentElement.classList.toggle('zero', !inc);
    $('#hm-cal-out').parentElement.classList.toggle('zero', !exp);

    $('#hm-cal-list').innerHTML = items.length ? items.map((t) => {
      const cat = findCategory(t.category, t.type);
      const icon = uiIcon(cat ? cat.icon : (t.type === 'income' ? '💰' : '🧾'));
      const color = cat ? cat.color : (t.type === 'income' ? '#4f7a5c' : '#a24b3f');
      return `<div class="hm-cal-row" title="${escapeHtml(t.category || '')}">
        <div class="hm-cal-rowico" style="background:${hexToRgba(color, 0.2)}">${icon}</div>
        <div class="hm-cal-rowmain">
          <div class="hm-cal-rowname">${escapeHtml(t.description || t.category || 'Untitled')}</div>
          <div class="hm-cal-rowmeta"><span class="hm-cal-rowcat">${escapeHtml(t.category || '')}</span><span class="hm-cal-rowamt ${t.type}">${fmtSigned(t.type === 'income' ? '+' : '−', t.amount, cur)}</span></div>
        </div>
      </div>`;
    }).join('') : '<div class="hm-cal-empty">Nothing logged on this day.</div>';
  }

  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let shownBalance = null, countRun = 0;
  function countTo(el, to, cur) {
    const from = shownBalance, run = ++countRun, start = performance.now();
    shownBalance = to;
    if (from === null || from === to || calm()) { el.textContent = fmtMoney(to, cur); return; }
    const step = (now) => {
      if (run !== countRun) return;
      const k = Math.min(1, (now - start) / 700);
      el.textContent = fmtMoney(from + (to - from) * (1 - Math.pow(1 - k, 3)), cur);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderHero(summary) {
    const cur = state.settings.currency;
    $('#hero-balance').innerHTML = moneyHtml(summary.balance, cur);
    $('#hero-income').textContent = fmtMoney(summary.income, cur);
    $('#hero-expense').textContent = fmtMoney(summary.expense, cur);
    state.wallets = { bank: summary.bankBalance, cash: summary.cashBalance };
    state.bankUnassigned = summary.bankUnassigned;
    setBanks(summary.banks);
    $('#hero-bank').innerHTML = moneyHtml(summary.bankBalance, cur);
    $('#hero-cash').innerHTML = moneyHtml(summary.cashBalance, cur);
    countTo($('#hero-alltime'), summary.allTimeBalance, cur);
  }

  /* ============== charts tab: trend line + category donut + list ============== */
  function changeMonth(delta) {
    if (state.allTime) return;
    state.month.month += delta;
    if (state.month.month < 0) { state.month.month = 11; state.month.year -= 1; }
    if (state.month.month > 11) { state.month.month = 0; state.month.year += 1; }
    loadHome();
    if (state.activeTab === 'charts') loadCharts();
  }
  function toggleAllTime() {
    state.allTime = !state.allTime;
    loadHome();
    if (state.activeTab === 'charts') loadCharts();
  }

  function last12MonthKeys() {
    const out = [];
    const d = new Date();
    d.setDate(1);
    for (let i = 11; i >= 0; i--) {
      const y = d.getFullYear();
      const m = d.getMonth() - i;
      const real = new Date(y, m, 1);
      out.push({
        key: monthKey(real.getFullYear(), real.getMonth()),
        label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(real)
      });
    }
    return out;
  }

  async function loadCharts() {
    const month = state.allTime ? '' : monthKey(state.month.year, state.month.month);
    const label = state.allTime ? 'All time' : monthLabel(state.month.year, state.month.month);
    $('#charts-month-label').textContent = label;
    $('#charts-income-month-label').textContent = label;
    $('#trend-range-label').textContent = 'Last 12 months';

    const [summary, allTx] = await Promise.all([
      api('/transactions/summary' + (month ? `?month=${month}` : '')),
      api('/transactions')
    ]);

    const trendMonths = last12MonthKeys().map((m) => ({
      ...m,
      income: sumMonth(allTx.transactions, m.key, 'income'),
      expense: sumMonth(allTx.transactions, m.key, 'expense')
    }));
    renderHomeBars(trendMonths, '#trend-chart');
    renderRingChart(summary.byCategory, { type: 'expense', wrapSelector: '#category-chart', emptySelector: '#category-chart-empty', centerSub: 'Spent' });
    renderRingChart(summary.byCategory, { type: 'income', wrapSelector: '#income-chart', emptySelector: '#income-chart-empty', centerSub: 'Received' });
    renderBreakdownList(summary.byCategory, 'expense', '#expense-breakdown-list', '#expense-breakdown-empty');
    renderBreakdownList(summary.byCategory, 'income', '#income-breakdown-list', '#income-breakdown-empty');
  }

  function roundedTopBarPath(x, yTop, width, yBase, radius) {
    const r = Math.max(0, Math.min(radius, width / 2, yBase - yTop));
    if (yBase - yTop <= 0) return '';
    return `M${x},${yBase} L${x},${(yTop + r).toFixed(1)} Q${x},${yTop.toFixed(1)} ${(x + r).toFixed(1)},${yTop.toFixed(1)} L${(x + width - r).toFixed(1)},${yTop.toFixed(1)} Q${(x + width).toFixed(1)},${yTop.toFixed(1)} ${(x + width).toFixed(1)},${(yTop + r).toFixed(1)} L${(x + width).toFixed(1)},${yBase} Z`;
  }

  /* ============== category chart helpers ============== */
  function categoryEntries(byCategory, type) {
    type = type || 'expense';
    return Object.entries(byCategory || {})
      .map(([name, v]) => ({ name, amount: v[type] }))
      .filter((e) => e.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  }

  function renderRingChart(byCategory, opts) {
    const { type, wrapSelector, emptySelector, centerSub } = opts;
    const allEntries = categoryEntries(byCategory, type);
    const wrapEl = $(wrapSelector);
    const emptyEl = $(emptySelector);

    if (!allEntries.length) {
      wrapEl.innerHTML = '';
      emptyEl.style.display = 'block';
      return;
    }
    emptyEl.style.display = 'none';

    const total = allEntries.reduce((s, e) => s + e.amount, 0);
    const entries = allEntries.slice(0, 5);

    const strokeWidth = 15, ringGap = 7, baseInnerRadius = 32;
    const n = entries.length;
    const outerRadius = baseInnerRadius + (n - 1) * (strokeWidth + ringGap) + strokeWidth / 2;
    let size = Math.ceil((outerRadius + strokeWidth / 2 + 3) * 2);

    // Bug fix: with only one or two rings, `size` above can come out
    // smaller than the center label needs (e.g. a long BDT total),
    // and since an SVG clips anything past its own edge, the label's
    // outer letters were getting cut off left and right. Grow the
    // canvas — never the font past a sane minimum — so the total
    // always sits fully inside the ring.
    const totalLabel = fmtMoney(total, state.settings.currency);
    const labelFit = fitCenterLabel(totalLabel, size, 24, 15, 11);
    size = labelFit.size;
    const cx = size / 2, cy = size / 2;

    let rings = '';
    const ringDashTargets = [];
    entries.forEach((e, i) => {
      const cat = findCategory(e.name, type);
      const color = cat ? cat.color : '#a24b3f';
      // index 0 (largest) is the outermost ring
      const r = baseInnerRadius + (n - 1 - i) * (strokeWidth + ringGap) + strokeWidth / 2;
      const circumference = 2 * Math.PI * r;
      const frac = Math.max(0, Math.min(1, e.amount / total));
      const dash = frac * circumference;
      ringDashTargets.push(`${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}`);
      rings += `<circle class="ring-track" cx="${cx}" cy="${cy}" r="${r}" stroke-width="${strokeWidth}"/>`;
      // Start empty; the target dash lengths are applied after paint so the
      // rings animate in exactly like the spending donut on the Home screen.
      rings += `<circle class="ring-arc" cx="${cx}" cy="${cy}" r="${r}" stroke="${color}" stroke-width="${strokeWidth}"
        stroke-linecap="round" stroke-dasharray="0 ${circumference.toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})">
        <title>${escapeHtml(e.name)}: ${fmtMoney(e.amount, state.settings.currency)}</title>
      </circle>`;
    });

    const svg = `
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
        ${rings}
        <text class="donut-center-label" style="font-size:${labelFit.font.toFixed(1)}px" x="${cx}" y="${cy - 2}" text-anchor="middle">${totalLabel}</text>
        <text class="donut-center-sub" x="${cx}" y="${cy + 16}" text-anchor="middle">${centerSub}</text>
      </svg>
    `;
    wrapEl.innerHTML = svg;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      wrapEl.querySelectorAll('.ring-arc').forEach((arc, i) => {
        arc.setAttribute('stroke-dasharray', ringDashTargets[i]);
      });
    }));
  }

  function renderBreakdownList(byCategory, type, listSelector, emptySelector) {
    const entries = categoryEntries(byCategory, type);
    const listEl = $(listSelector);
    const emptyEl = $(emptySelector);
    listEl.innerHTML = '';

    if (!entries.length) {
      emptyEl.style.display = 'block';
      return;
    }
    emptyEl.style.display = 'none';

    const fallback = type === 'income' ? '#4f7a5c' : '#a24b3f';
    const max = entries[0].amount;
    entries.forEach((e, i) => {
      const cat = findCategory(e.name, type);
      const color = cat ? cat.color : fallback;
      const icon = uiIcon(cat ? cat.icon : '🏷️');
      const barWidth = (e.amount / max) * 100;
      const row = document.createElement('div');
      row.className = 'breakdown-item';
      row.innerHTML = `
        <span>${icon}</span>
        <span>${escapeHtml(e.name)}</span>
        <span class="breakdown-amount">${fmtMoney(e.amount, state.settings.currency)}</span>
        <div class="breakdown-bar-track"><div class="breakdown-bar-fill" data-target-width="${barWidth}" style="width:0%;background:${color};transition-delay:${i * 55}ms"></div></div>
      `;
      listEl.appendChild(row);
    });
    // Reveal every category bar from empty to its proportional width, with
    // a small stagger so both income and expense breakdowns animate cleanly.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      listEl.querySelectorAll('.breakdown-bar-fill').forEach((bar) => {
        bar.style.width = `${bar.dataset.targetWidth}%`;
      });
    }));
  }

  function fmtCompact(amount, currency) {
    const symbol = CURRENCY_SYMBOLS[currency] || '';
    const n = amount || 0;
    let str;
    if (amountsHidden()) return '****';
    if (n >= 1000000) str = (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1) + 'M';
    else if (n >= 1000) str = (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k';
    else str = n < 10 && n % 1 !== 0 ? n.toFixed(2) : Math.round(n).toString();
    return symbol + str;
  }

  /* ============== calendar tab: month grid + per-day detail ============== */
  function changeCalendarMonth(delta) {
    state.month.month += delta;
    if (state.month.month < 0) { state.month.month = 11; state.month.year -= 1; }
    if (state.month.month > 11) { state.month.month = 0; state.month.year += 1; }
    state.calendarSelectedDate = null;
    $('#calendar-day-detail').hidden = true;
    loadCalendar();
  }

  async function loadCalendar() {
    const { year, month } = state.month;
    $('#calendar-month-label').textContent = monthLabel(year, month);

    const key = monthKey(year, month);
    const res = await api('/transactions?month=' + key);
    const byDay = {};
    res.transactions.forEach((t) => {
      if (!byDay[t.date]) byDay[t.date] = { income: 0, expense: 0, items: [] };
      byDay[t.date][t.type] += t.amount;
      byDay[t.date].items.push(t);
    });

    renderCalendarGrid(year, month, byDay);

    // Keep the detail panel in sync if a day from this month is selected;
    // otherwise make sure it's hidden.
    if (state.calendarSelectedDate && state.calendarSelectedDate.startsWith(key)) {
      renderCalendarDayDetail(state.calendarSelectedDate, byDay[state.calendarSelectedDate]);
    } else {
      state.calendarSelectedDate = null;
      $('#calendar-day-detail').hidden = true;
    }
  }

  function renderCalendarGrid(year, month, byDay) {
    const grid = $('#calendar-grid');
    grid.innerHTML = '';

    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = todayStr();

    for (let i = 0; i < firstWeekday; i++) {
      const filler = document.createElement('div');
      filler.className = 'calendar-cell empty';
      grid.appendChild(filler);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${pad2(month + 1)}-${pad2(day)}`;
      const info = byDay[dateStr];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'calendar-cell';
      if (dateStr === today) cell.classList.add('is-today');
      if (dateStr === state.calendarSelectedDate) cell.classList.add('selected');

      let rows = '';
      if (info && info.income > 0) {
        rows += `<span class="calendar-cell-income">+${fmtCompact(info.income, state.settings.currency)}</span>`;
      }
      if (info && info.expense > 0) {
        rows += `<span class="calendar-cell-expense">−${fmtCompact(info.expense, state.settings.currency)}</span>`;
      }
      const amountsBlock = rows ? `<span class="calendar-cell-amounts">${rows}</span>` : '';

      cell.dataset.date = dateStr;
      cell.innerHTML = `<span class="calendar-cell-day">${day}</span>${amountsBlock}`;
      cell.addEventListener('click', () => selectCalendarDay(dateStr, byDay[dateStr]));
      grid.appendChild(cell);
    }
  }

  function selectCalendarDay(dateStr, info) {
    state.calendarSelectedDate = state.calendarSelectedDate === dateStr ? null : dateStr;
    $$('#calendar-grid .calendar-cell').forEach((c) => {
      c.classList.toggle('selected', c.dataset.date === state.calendarSelectedDate);
    });
    if (!state.calendarSelectedDate) {
      $('#calendar-day-detail').hidden = true;
      return;
    }
    renderCalendarDayDetail(dateStr, info);
  }

  function renderCalendarDayDetail(dateStr, info) {
    const cur = state.settings.currency;
    const data = info || { income: 0, expense: 0, items: [] };

    $('#calendar-day-detail').hidden = false;
    const [y, m, d] = dateStr.split('-').map(Number);
    $('#calendar-day-title').textContent = new Intl.DateTimeFormat(undefined, {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    }).format(new Date(y, m - 1, d));

    $('#calendar-day-expense').textContent = fmtMoney(data.expense, cur);
    $('#calendar-day-income').textContent = fmtMoney(data.income, cur);

    const listEl = $('#calendar-day-tx-list');
    const emptyEl = $('#calendar-day-empty');
    listEl.innerHTML = '';

    if (!data.items.length) {
      emptyEl.style.display = 'block';
      return;
    }
    emptyEl.style.display = 'none';

    const items = data.items.slice().sort((a, b) => b.createdAt - a.createdAt);
    items.forEach((t) => {
      const cat = findCategory(t.category, t.type);
      const isTransfer = t.source === 'savings';
      const icon = uiIcon(cat ? cat.icon : (t.type === 'income' ? '💰' : '🧾'));
      const color = cat ? cat.color : (t.type === 'income' ? '#4f7a5c' : '#a24b3f');
      const row = document.createElement('div');
      row.className = 'tx-row' + (isTransfer ? ' is-transfer' : '');
      row.innerHTML = `
        <div class="tx-icon" style="background:${color}22">${icon}</div>
        <div class="tx-main">
          <div class="tx-desc">${escapeHtml(t.description || t.category || 'Untitled')}</div>
          <div class="tx-cat">${t.category && t.description && t.description !== t.category ? `<span>${escapeHtml(t.category)}</span>` : ''}${methodTag(t.method, t.bankId)}${isTransfer ? '<span class="tx-transfer-tag"><svg class="ic" aria-hidden="true"><use href="#i-swap"/></svg> Savings transfer</span>' : ''}</div>
        </div>
        <div class="tx-amount ${t.type}">${fmtSigned(t.type === 'income' ? '+' : '−', t.amount, cur)}</div>
      `;
      listEl.appendChild(row);
    });
  }

  // Small tag showing where the money sits. Older entries have no method,
  // so they get no tag at all.
  function methodTag(method, bankId) {
    if (method === 'bank') return '<span class="tx-method-tag bank"><svg class="ic" aria-hidden="true"><use href="#i-bank"/></svg> ' + escapeHtml(bankName(bankId)) + '</span>';
    if (method === 'cash') return '<span class="tx-method-tag cash"><svg class="ic" aria-hidden="true"><use href="#i-cash"/></svg> Cash</span>';
    return '';
  }

  function groupDateLabel(dateStr) {
    const today = todayStr();
    const yest = (() => {
      const d = new Date(); d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    })();
    if (dateStr === today) return 'Today';
    if (dateStr === yest) return 'Yesterday';
    const [y, m, day] = dateStr.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
      .format(new Date(y, m - 1, day));
  }

  let lastRenderedIds = new Set();
  // Wide screens cap the ledger's height. Stretch it just enough that the
  // last visible row is shown whole instead of being cut in half.
  function fitLedger() {
    const card = $('.hm-ledger'), list = $('#tx-list');
    card.style.maxHeight = '';
    if (getComputedStyle(list).overflowY !== 'auto' || !list.clientHeight) return;
    list.scrollTop = 0;
    const pad = parseFloat(getComputedStyle(list).paddingBottom) || 0;
    const edge = list.getBoundingClientRect().bottom - pad;
    const cut = [...list.querySelectorAll('.tx-row')].find((r) => r.getBoundingClientRect().bottom > edge + 0.5);
    if (cut) card.style.maxHeight = `${card.getBoundingClientRect().height + cut.getBoundingClientRect().bottom - edge}px`;
  }
  window.addEventListener('resize', () => requestAnimationFrame(fitLedger));

  function renderTxList(transactions) {
    const listEl = $('#tx-list');
    const emptyEl = $('#tx-empty');
    listEl.innerHTML = '';

    if (!transactions.length) {
      emptyEl.classList.add('show');
      lastRenderedIds = new Set();
      return;
    }
    emptyEl.classList.remove('show');

    const groups = [];
    let currentGroup = null;
    for (const t of transactions) {
      if (!currentGroup || currentGroup.date !== t.date) {
        currentGroup = { date: t.date, items: [] };
        groups.push(currentGroup);
      }
      currentGroup.items.push(t);
    }

    const newIds = new Set();
    groups.forEach((g) => {
      const groupEl = document.createElement('div');
      const header = document.createElement('div');
      header.className = 'tx-group-date';
      header.textContent = groupDateLabel(g.date);
      groupEl.appendChild(header);

      g.items.forEach((t) => {
        newIds.add(t.id);
        if (t.kind === 'loan') {
          const row = document.createElement('div');
          row.className = 'tx-row is-loan';
          row.style.cursor = 'pointer';
          row.setAttribute('role', 'button');
          row.title = 'Open Owed to Me';
          row.innerHTML = `
            <div class="tx-icon" style="background:#d98e4a22"><svg class="ic" aria-hidden="true"><use href="#i-loan"/></svg></div>
            <div class="tx-main">
              <div class="tx-desc">${escapeHtml(t.desc)}</div>
              <div class="tx-cat"><span class="tx-loan-tag"><svg class="ic" aria-hidden="true"><use href="#i-loan"/></svg> Loan</span>${methodTag(t.method, t.bankId)}${t.note ? `<span>${escapeHtml(t.note)}</span>` : ''}</div>
            </div>
            <div class="tx-amount ${t.moneyIn ? 'income' : 'expense'}">${fmtSigned(t.moneyIn ? '+' : '−', t.amount, state.settings.currency)}</div>
            <span class="tx-loan-go" aria-hidden="true">›</span>
          `;
          row.addEventListener('click', () => setActiveTab('owed'));
          groupEl.appendChild(row);
          return;
        }
        if (t.kind === 'change') {
          const row = document.createElement('div');
          row.className = 'tx-row is-transfer';
          row.innerHTML = `
            <div class="tx-icon" style="background:#6b7a8f22"><svg class="ic" aria-hidden="true"><use href="#i-swap"/></svg></div>
            <div class="tx-main">
              <div class="tx-desc">${escapeHtml(t.from === 'bank' ? bankName(t.fromBank) : 'Cash')} → ${escapeHtml(t.to === 'bank' ? bankName(t.toBank) : 'Cash')}</div>
              <div class="tx-cat"><span class="tx-transfer-tag"><svg class="ic" aria-hidden="true"><use href="#i-swap"/></svg> Change</span>${t.note ? `<span>${escapeHtml(t.note)}</span>` : ''}</div>
            </div>
            <div class="tx-amount change">${fmtMoney(t.amount, state.settings.currency).replace(/^-/, '')}</div>
            <button class="tx-delete-btn" aria-label="Delete change" title="Delete change">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m2 0v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V7h10Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          `;
          row.querySelector('.tx-delete-btn').addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!confirm('Delete this change? Your bank and cash balances will go back to how they were.')) return;
            try {
              await api(`/transfers/${t.id}`, { method: 'DELETE' });
              toast('Change deleted');
              loadHome();
            } catch (err) {
              toast(err.message || 'Could not delete.');
            }
          });
          groupEl.appendChild(row);
          return;
        }
        const cat = findCategory(t.category, t.type);
        const isTransfer = t.source === 'savings';
        const icon = uiIcon(cat ? cat.icon : (t.type === 'income' ? '💰' : '🧾'));
        const color = cat ? cat.color : (t.type === 'income' ? '#4f7a5c' : '#a24b3f');
        const hasNote = !!(t.note && t.note.trim());
        const row = document.createElement('div');
        row.className = 'tx-row' + (hasNote ? ' has-note' : '') + (isTransfer ? ' is-transfer' : '');
        if (!lastRenderedIds.has(t.id) && lastRenderedIds.size > 0) {
          row.classList.add('flash-in');
          if (t.type === 'expense') row.classList.add('expense');
        }
        row.innerHTML = `
          <div class="tx-icon" style="background:${color}22">${icon}</div>
          <div class="tx-main">
            <div class="tx-desc">${escapeHtml(t.description || t.category || 'Untitled')}</div>
            <div class="tx-cat">${t.dpsId ? '<span class="tx-change-tag">Change</span>' : t.category && t.description && t.description !== t.category ? `<span class="tx-catname">${escapeHtml(t.category)}</span>` : ''}${methodTag(t.method, t.bankId)}${isTransfer ? '<span class="tx-transfer-tag"><svg class="ic" aria-hidden="true"><use href="#i-swap"/></svg> Savings transfer</span>' : ''}${hasNote ? '<span class="tx-note-dot">🗒️ Note</span>' : ''}</div>
          </div>
          <div class="tx-amount ${t.type}">${fmtSigned(t.type === 'income' ? '+' : '−', t.amount, state.settings.currency)}</div>
          <button class="tx-delete-btn" aria-label="Delete entry" title="Delete entry">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m2 0v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V7h10Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        `;
        row.querySelector('.tx-delete-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          deleteTxById(t, row);
        });

        let noteEl = null;
        if (hasNote) {
          noteEl = document.createElement('div');
          noteEl.className = 'tx-note-full';
          noteEl.textContent = t.note;
          row.style.cursor = 'pointer';
          row.setAttribute('role', 'button');
          row.setAttribute('aria-expanded', 'false');
          row.addEventListener('click', () => {
            const open = noteEl.classList.toggle('open');
            row.setAttribute('aria-expanded', open ? 'true' : 'false');
          });
        }

        groupEl.appendChild(row);
        if (noteEl) groupEl.appendChild(noteEl);
      });

      listEl.appendChild(groupEl);
    });

    lastRenderedIds = newIds;
  }

  /* ============== categories tab ============== */
  function renderCategoryList() {
    const listEl = $('#category-list');
    listEl.innerHTML = '';

    ['expense', 'income'].forEach((type) => {
      const items = state.categories.filter((c) => c.type === type);
      if (!items.length) return;
      const header = document.createElement('div');
      header.className = 'section-title';
      header.style.marginTop = '14px';
      header.textContent = type === 'expense' ? 'Expense categories' : 'Income categories';
      listEl.appendChild(header);

      items.forEach((c) => {
        const row = document.createElement('div');
        row.className = 'category-item';
        row.innerHTML = `
          <div class="cat-swatch" style="background:${c.color}22">${uiIcon(c.icon)}</div>
          <div class="cat-name">${escapeHtml(c.name)}</div>
          <div class="cat-type-tag">${c.type}</div>
        `;
        row.addEventListener('click', () => openCatModal(c));
        listEl.appendChild(row);
      });
    });
  }

  /* ============== savings goals tab ==============
     Fifth pass — exact spec: a ring at the top (bigger this time),
     the goal's name under it, the current/target amount under that,
     and a real rectangular "Add" button under that — instead of a
     tiny badge stuck on the ring. Tiles are narrower (three per row)
     so the overall footprint is smaller even though the ring itself
     is bigger relative to the tile. */

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#d98e4a').replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16) || 0;
    const g = parseInt(clean.substring(2, 4), 16) || 0;
    const b = parseInt(clean.substring(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function goalPct(goal) {
    if (!goal.targetAmount) return 0;
    return Math.max(0, Math.min(1, goal.currentAmount / goal.targetAmount));
  }

  const GOAL_RING_SIZE = 68;
  const GOAL_RING_STROKE = 6;
  const GOAL_RING_R = (GOAL_RING_SIZE - GOAL_RING_STROKE) / 2;
  const GOAL_RING_CIRC = 2 * Math.PI * GOAL_RING_R;

  // The ring only ever frames a short icon glyph, so — unlike the
  // chart-page donuts, which show a long amount — it never needs
  // text-fitting logic to avoid overflowing.
  function buildGoalRing(goal, prevPct) {
    const c = GOAL_RING_SIZE / 2;
    const startOffset = GOAL_RING_CIRC * (1 - prevPct);
    return `
      <svg viewBox="0 0 ${GOAL_RING_SIZE} ${GOAL_RING_SIZE}" class="goal-ring-svg">
        <circle class="goal-ring-track" cx="${c}" cy="${c}" r="${GOAL_RING_R}" stroke-width="${GOAL_RING_STROKE}" fill="none"/>
        <circle class="goal-ring-arc" cx="${c}" cy="${c}" r="${GOAL_RING_R}" stroke-width="${GOAL_RING_STROKE}" fill="none"
          stroke="${goal.color}" stroke-linecap="round"
          stroke-dasharray="${GOAL_RING_CIRC.toFixed(2)}"
          stroke-dashoffset="${startOffset.toFixed(2)}"
          transform="rotate(-90 ${c} ${c})"/>
      </svg>
    `;
  }

  // Remembers each goal's last-rendered percentage so the ring can
  // animate in smoothly, and so brand-new tiles (never seen before)
  // get an entrance animation instead of the whole grid replaying
  // every time.
  let lastGoalPct = {};

  function renderSavingList() {
    const listEl = $('#saving-list');
    const emptyEl = $('#saving-empty');
    listEl.innerHTML = '';

    if (!state.savings.length) {
      emptyEl.classList.add('show');
      return;
    }
    emptyEl.classList.remove('show');

    state.savings.forEach((goal, index) => {
      const pct = goalPct(goal);
      const complete = goal.targetAmount > 0 && goal.currentAmount >= goal.targetAmount;
      const hasPrev = Object.prototype.hasOwnProperty.call(lastGoalPct, goal.id);
      const prevPct = hasPrev ? lastGoalPct[goal.id] : 0;
      const wasComplete = hasPrev && prevPct >= 1;
      const isNewCard = !hasPrev;
      const amountLine = `${fmtMoney(goal.currentAmount, state.settings.currency)} of ${fmtMoney(goal.targetAmount, state.settings.currency)}`;

      const card = document.createElement('div');
      card.className = 'goal-card' + (complete ? ' goal-complete' : '') + (isNewCard ? ' goal-enter' : '') + (goal.type === 'dps' ? ' goal-dps' : '');
      if (isNewCard) card.style.animationDelay = `${Math.min(index, 8) * 45}ms`;
      const dps = goal.type === 'dps';
      const actionsHtml = complete && !dps
        ? `<button type="button" class="goal-complete-btn">Complete</button>`
        : `<div class="goal-action-row">
             <button type="button" class="goal-action-btn goal-btn-fill goal-add-btn" style="background:${goal.color}">${dps ? 'Pay' : 'Add'}</button>
             <button type="button" class="goal-action-btn goal-withdraw-btn" style="border-color:${goal.color}; color:${goal.color}">${dps ? (complete ? 'Collect' : 'Close') : 'Withdraw'}</button>
           </div>`;
      card.innerHTML = `
        ${complete ? '<span class="goal-done-badge">✓</span>' : ''}
        <div class="goal-ring-wrap">
          ${buildGoalRing(goal, prevPct)}
          <div class="goal-icon-center" style="background:${hexToRgba(goal.color, 0.18)}">${dps ? '🗓️' : (goal.icon || '🎯')}</div>
        </div>
        ${dps ? '<span class="goal-dps-tag">DPS</span>' : ''}
        <div class="goal-name">${escapeHtml(goal.name)}</div>
        <div class="goal-amount-line" title="${escapeHtml(amountLine)}">${escapeHtml(amountLine)}</div>
        <div class="goal-history">${escapeHtml(goalHistory(goal))}</div>
        ${actionsHtml}
      `;

      card.addEventListener('click', () => openGoalModal(goal));
      card.querySelector('.goal-complete-btn')?.addEventListener('click', (e) => { e.stopPropagation(); completeGoal(goal); });
      const add = card.querySelector('.goal-add-btn');
      if (add && complete) add.remove();
      else add?.addEventListener('click', (e) => { e.stopPropagation(); openDepositModal(goal, 'deposit'); });
      card.querySelector('.goal-withdraw-btn')?.addEventListener('click', (e) => { e.stopPropagation(); openDepositModal(goal, 'withdraw'); });
      listEl.appendChild(card);

      // Animate the ring from its previous value to the new one (a
      // plain style change on append won't transition, so nudge it
      // across two frames).
      const arc = card.querySelector('.goal-ring-arc');
      if (arc) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            arc.style.strokeDashoffset = (GOAL_RING_CIRC * (1 - pct)).toFixed(2);
          });
        });
      }

      if (hasPrev && pct > prevPct) {
        setTimeout(() => card.classList.add('goal-pulse'), 300);
        setTimeout(() => card.classList.remove('goal-pulse'), 1300);
      }
      if (complete && !wasComplete && hasPrev) {
        setTimeout(() => burstGoalConfetti(card, goal.color), 300);
      }

      lastGoalPct[goal.id] = pct;
    });

    // Dashed "add a goal" tile, always last in the grid, matching the
    // real tiles' shape.
    const addTile = document.createElement('button');
    addTile.type = 'button';
    addTile.className = 'goal-add-tile';
    addTile.innerHTML = '<span class="goal-add-plus">+</span><span>New</span>';
    addTile.addEventListener('click', () => openGoalModal(null));
    listEl.appendChild(addTile);
  }

  // Fires a small handful of confetti pieces out from the ring's
  // center the moment a goal is reached.
  function burstGoalConfetti(card, color) {
    const layer = document.createElement('div');
    layer.className = 'goal-confetti';
    card.appendChild(layer);
    const palette = [color, 'var(--accent)', 'var(--green)'];
    const count = 10;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('span');
      piece.className = 'goal-confetti-piece';
      const angle = (i / count) * 360 + (Math.random() * 24 - 12);
      const dist = 20 + Math.random() * 16;
      piece.style.setProperty('--rot', `${Math.round(angle)}deg`);
      piece.style.setProperty('--dist', `${dist.toFixed(0)}px`);
      piece.style.background = palette[i % palette.length];
      piece.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
      layer.appendChild(piece);
    }
    requestAnimationFrame(() => {
      layer.querySelectorAll('.goal-confetti-piece').forEach((p) => p.classList.add('play'));
    });
    setTimeout(() => layer.remove(), 1000);
  }

  async function loadSaving() {
    const res = await api('/savings');
    state.savings = res.goals;
    renderSavingList();
  }

  /* ---- add-to-goal / withdraw-from-goal modal (shared) ---- */
  let depositingGoalId = null;
  let depositMode = 'deposit';
  function openDepositModal(goal, mode) {
    depositingGoalId = goal.id;
    depositMode = mode === 'withdraw' ? 'withdraw' : 'deposit';
    const isWithdraw = depositMode === 'withdraw';
    $('#goal-deposit-modal-title').textContent = isWithdraw ? `Withdraw from “${goal.name}”` : `Add to “${goal.name}”`;
    $('#goal-deposit-amount').value = '';
    $('#goal-deposit-modal-error').textContent = '';
    $('#goal-deposit-currency-symbol').textContent = CURRENCY_SYMBOLS[state.settings.currency] || state.settings.currency;
    $('#goal-deposit-save-btn').textContent = isWithdraw ? 'Withdraw' : 'Add money';
    $('#goal-deposit-method-label').textContent = isWithdraw ? 'Put it into' : 'Take it from';
    $('#goal-deposit-amount-label').textContent = isWithdraw ? 'Amount to withdraw' : 'Amount to add';
    const dps = goal.type === 'dps';
    $('#goal-deposit-amount').readOnly = dps;
    if (dps) {
      $('#goal-deposit-amount').value = isWithdraw ? goal.currentAmount : goal.monthly;
      $('#goal-deposit-modal-title').textContent = isWithdraw ? `Close “${goal.name}”` : `Pay “${goal.name}”`;
      $('#goal-deposit-save-btn').textContent = isWithdraw ? 'Close DPS' : 'Pay installment';
      $('#goal-deposit-amount-label').textContent = isWithdraw ? 'Money you get back' : 'Installment';
    }
    setSegMethod('#goal-deposit-method-seg', 'cash');
    showWalletHint('#goal-deposit-modal-backdrop');
    $('#goal-deposit-modal-backdrop').classList.add('open');
    setTimeout(() => $('#goal-deposit-amount').focus(), 60);
  }
  function closeDepositModal() { $('#goal-deposit-modal-backdrop').classList.remove('open'); }

  async function saveDeposit() {
    const amount = parseFloat($('#goal-deposit-amount').value);
    const goal = state.savings.find((g) => g.id === depositingGoalId);
    const closing = depositMode === 'withdraw' && goal && goal.type === 'dps';
    // A DPS nobody has paid into is simply removed.
    if (closing && !goal.currentAmount) {
      await api(`/savings/${goal.id}`, { method: 'DELETE' });
      closeDepositModal();
      return loadSaving();
    }
    if (!amount || amount <= 0) {
      $('#goal-deposit-modal-error').textContent = 'Enter an amount greater than zero.';
      return;
    }
    const isWithdraw = depositMode === 'withdraw';
    try {
      const endpoint = isWithdraw ? `/savings/${depositingGoalId}/withdraw` : `/savings/${depositingGoalId}/deposit`;
      const res = await api(endpoint, { method: 'POST', body: { amount, method: getSegMethod('#goal-deposit-method-seg'), bankId: $('#goal-deposit-bank').dataset.bank } });
      if (closing) {
        await api(`/savings/${goal.id}`, { method: 'DELETE' }); // history stays in the ledger
        closeDepositModal();
        toast('DPS closed. The money is back in your balance');
        return loadSaving();
      }
      const idx = state.savings.findIndex((g) => g.id === depositingGoalId);
      if (idx !== -1) state.savings[idx] = res.goal;
      closeDepositModal();
      toast(isWithdraw
        ? `${fmtMoney(amount, state.settings.currency)} withdrawn — added back to your balance`
        : `${fmtMoney(amount, state.settings.currency)} added — logged as an expense`);
      renderSavingList();
      const updatedCard = $('#saving-list').children[idx];
      if (updatedCard) {
        updatedCard.classList.add('goal-flash');
        setTimeout(() => updatedCard.classList.remove('goal-flash'), 1200);
      }
    } catch (err) {
      $('#goal-deposit-modal-error').textContent = err.message || (isWithdraw ? 'Could not withdraw from this goal.' : 'Could not add to this goal.');
    }
  }

  // A completed goal's two buttons collapse into one — confirm, then
  // remove the goal entirely. No transaction is created here: every
  // deposit already hit the balance as an expense when it happened, so
  // closing the goal out doesn't move money a second time.
  async function completeGoal(goal) {
    const confirmed = confirm(`Mark "${goal.name}" as complete and remove it from your savings goals? The money you already added has already been counted in your balance, so nothing else changes.`);
    if (!confirmed) return;
    try {
      await api(`/savings/${goal.id}`, { method: 'DELETE' });
      delete lastGoalPct[goal.id];
      toast('Goal complete 🎉');
      await loadSaving();
    } catch (err) {
      toast(err.message || 'Could not complete this goal.');
    }
  }


  /* ---- create/edit savings goal modal ---- */
  let editingGoalId = null;
  let goalType = 'goal';
  function setGoalType(type) {
    goalType = type;
    $$('#goal-type-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    $('#dps-fields').hidden = type !== 'dps';
    $('#goal-target-wrap').hidden = type === 'dps';
    showDpsTotal();
  }
  function showDpsTotal() {
    const monthly = Number($('#dps-monthly').value), months = Number($('#dps-months').value);
    $('#dps-total').textContent = monthly > 0 && months > 0 ? `You will deposit ${fmtMoney(monthly * months, state.settings.currency)} in total.` : '';
  }
  function openGoalModal(goal) {
    editingGoalId = goal ? goal.id : null;
    $('#goal-modal-title').textContent = goal ? 'Edit savings goal' : 'New savings goal';
    $('#goal-modal-error').textContent = '';
    $('#goal-delete-btn').hidden = !goal;
    $('#goal-name').value = goal ? goal.name : '';
    $('#goal-purpose').value = goal ? (goal.purpose || '') : '';
    $('#goal-target').value = goal ? goal.targetAmount : '';
    $('#goal-icon').value = goal ? goal.icon : '';
    $('#goal-color').value = goal ? goal.color : '#d98e4a';
    $('#goal-currency-symbol').textContent = CURRENCY_SYMBOLS[state.settings.currency] || state.settings.currency;
    const dps = !!goal && goal.type === 'dps';
    $('#goal-type-seg').hidden = !!goal;
    $('#dps-monthly').value = dps ? goal.monthly : '';
    $('#dps-months').value = dps ? goal.months : 12;
    const fixed = dps && (goal.contributions || []).length > 0;
    $('#dps-monthly').disabled = $('#dps-months').disabled = fixed;
    setGoalType(dps ? 'dps' : 'goal');
    if (dps) $('#goal-modal-title').textContent = 'Edit DPS';
    $('#goal-modal-backdrop').classList.add('open');
  }
  function closeGoalModal() { $('#goal-modal-backdrop').classList.remove('open'); }

  async function saveGoal() {
    const targetAmount = parseFloat($('#goal-target').value);
    const body = {
      name: $('#goal-name').value.trim(),
      purpose: $('#goal-purpose').value.trim(),
      targetAmount,
      icon: $('#goal-icon').value.trim() || '🎯',
      color: $('#goal-color').value
    };
    if (goalType === 'dps') {
      Object.assign(body, { type: 'dps', monthly: Number($('#dps-monthly').value), months: Number($('#dps-months').value) });
      body.targetAmount = body.monthly * body.months;
    }
    if (!body.name) {
      $('#goal-modal-error').textContent = 'Give the goal a name.';
      return;
    }
    if (goalType === 'dps' && !(body.monthly > 0 && Number.isInteger(body.months) && body.months >= 1 && body.months <= 360)) {
      $('#goal-modal-error').textContent = 'Set the monthly amount and 1 to 360 months.';
      return;
    }
    if (goalType !== 'dps' && !(targetAmount > 0)) {
      $('#goal-modal-error').textContent = 'Set a target amount to start this goal.';
      return;
    }
    try {
      if (editingGoalId) {
        await api(`/savings/${editingGoalId}`, { method: 'PUT', body });
      } else {
        await api('/savings', { method: 'POST', body });
      }
      closeGoalModal();
      toast(goalType === 'dps' ? 'DPS saved' : 'Savings goal saved');
      await loadSaving();
    } catch (err) {
      $('#goal-modal-error').textContent = err.message || 'Could not save goal.';
    }
  }

  async function deleteGoal() {
    if (!editingGoalId) return;
    if (!confirm("Delete this savings goal? Every deposit and withdrawal you made to it will be removed from your ledger too, and that money will be given back to your balance.")) return;
    try {
      await api(`/savings/${editingGoalId}`, { method: 'DELETE', body: { refund: true } });
      delete lastGoalPct[editingGoalId];
      closeGoalModal();
      toast('Savings goal deleted — its money is back in your balance');
      await loadSaving();
    } catch (err) {
      $('#goal-modal-error').textContent = err.message || 'Could not delete goal.';
    }
  }

  /* ============== loan tab (money lent to / borrowed from people) ============== */
  async function loadOwed() {
    const res = await api('/loans');
    state.loans = res.loans;
    renderOwed(res.outstanding, res.owedByMe);
  }

  function fmtLoanDate(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      .format(new Date(y, m - 1, d));
  }

  function renderOwed(outstanding, owedByMe) {
    const cur = state.settings.currency;
    $('#owed-total').textContent = fmtMoney(outstanding, cur);
    $('#owe-total').textContent = fmtMoney(owedByMe || 0, cur);

    const listEl = $('#owed-list');
    const emptyEl = $('#owed-empty');
    listEl.innerHTML = '';

    if (!state.loans.length) {
      emptyEl.classList.add('show');
      $('#owed-summary').style.display = 'none';
      $('#owe-summary').style.display = 'none';
      return;
    }
    emptyEl.classList.remove('show');
    $('#owed-summary').style.display = '';
    $('#owe-summary').style.display = '';

    state.loans.forEach((loan) => {
      const borrowed = loan.direction === 'borrowed';
      const row = document.createElement('div');
      row.className = 'owed-card' + (loan.paidBack ? ' is-paid' : '');
      const initial = escapeHtml((loan.name || '?').trim().charAt(0).toUpperCase());
      const verb = borrowed ? 'Borrowed' : 'Lent';
      const doneVerb = borrowed ? 'Repaid' : 'Paid back';
      const dateLine = loan.paidBack
        ? `${verb} ${fmtLoanDate(loan.date)} · ${doneVerb} ${fmtLoanDate(loan.paidBackDate)}`
        : `${verb} ${fmtLoanDate(loan.date)}`;
      const dirTag = borrowed
        ? '<span class="loan-dir-tag borrowed">You owe</span>'
        : '<span class="loan-dir-tag">They owe you</span>';
      row.innerHTML = `
        <div class="owed-avatar">${initial}</div>
        <div class="owed-main">
          <div class="owed-name">${escapeHtml(loan.name)}</div>
          <div class="owed-meta">${dirTag}${methodTag(loan.method, loan.bankId)}<span>${escapeHtml(dateLine)}</span></div>
          ${loan.description ? `<div class="owed-desc">${escapeHtml(loan.description)}</div>` : ''}
        </div>
        <div class="owed-side">
          <div class="owed-amount">${fmtMoney(loan.amount, cur)}</div>
          <div class="owed-actions">
            ${loan.paidBack
              ? `<span class="owed-paid-badge">✓ ${doneVerb}</span><button type="button" class="owed-link-btn owed-undo-btn">Undo</button>`
              : `<button type="button" class="owed-paid-btn">${borrowed ? 'I repaid' : 'Paid back'}</button>`}
            <button type="button" class="owed-delete-btn" aria-label="Delete loan" title="Delete loan">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m2 0v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V7h10Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
        </div>
      `;

      const paidBtn = row.querySelector('.owed-paid-btn');
      if (paidBtn) paidBtn.addEventListener('click', () => openSettleModal(loan));
      const undoBtn = row.querySelector('.owed-undo-btn');
      if (undoBtn) undoBtn.addEventListener('click', () => markLoanUnpaid(loan));
      row.querySelector('.owed-delete-btn').addEventListener('click', () => deleteLoan(loan));
      listEl.appendChild(row);
    });
  }

  /* ---- settle (paid back / repaid) modal: pick which wallet ---- */
  let settlingLoan = null;
  function openSettleModal(loan) {
    settlingLoan = loan;
    const borrowed = loan.direction === 'borrowed';
    $('#settle-modal-error').textContent = '';
    $('#settle-modal-title').textContent = borrowed ? `Repay ${loan.name}` : `${loan.name} paid back`;
    $('#settle-method-label').textContent = borrowed ? 'Pay it from' : 'Money goes into';
    $('#settle-save-btn').textContent = borrowed ? 'Confirm repayment' : 'Confirm paid back';
    $('#settle-bank').dataset.bank = loan.bankId || (state.banks[0] || {}).id || '';
    setSegMethod('#settle-method-seg', loan.method === 'bank' ? 'bank' : 'cash');
    $('#settle-modal-backdrop').classList.add('open');
    showWalletHint('#settle-modal-backdrop');
  }
  function closeSettleModal() { $('#settle-modal-backdrop').classList.remove('open'); settlingLoan = null; }

  async function confirmSettle() {
    const loan = settlingLoan;
    if (!loan) return;
    const method = getSegMethod('#settle-method-seg');
    try {
      await api(`/loans/${loan.id}/paid`, { method: 'POST', body: { method, bankId: $('#settle-bank').dataset.bank } });
      closeSettleModal();
      const amt = fmtMoney(loan.amount, state.settings.currency);
      toast(loan.direction === 'borrowed'
        ? `${amt} repaid to ${loan.name}`
        : `${amt} from ${loan.name} is back in your ${method === 'bank' ? bankName($('#settle-bank').dataset.bank) : 'cash'}`);
      await loadOwed();
    } catch (err) {
      $('#settle-modal-error').textContent = err.message || 'Could not update this loan.';
    }
  }

  async function markLoanUnpaid(loan) {
    try {
      await api(`/loans/${loan.id}/unpaid`, { method: 'POST' });
      toast('Marked as not settled yet');
      await loadOwed();
    } catch (err) {
      toast(err.message || 'Could not update this loan.');
    }
  }

  async function deleteLoan(loan) {
    const msg = loan.paidBack
      ? `Delete the record of the loan with ${loan.name}? This cannot be undone.`
      : `Delete the loan with ${loan.name}? It is not settled yet, so the money will go back to how it was before the loan. This cannot be undone.`;
    if (!confirm(msg)) return;
    try {
      await api(`/loans/${loan.id}`, { method: 'DELETE' });
      toast('Loan deleted');
      await loadOwed();
    } catch (err) {
      toast(err.message || 'Could not delete this loan.');
    }
  }

  /* ---- new loan modal ---- */
  function openLoanModal() {
    $('#loan-modal-error').textContent = '';
    $('#loan-name').value = '';
    $('#loan-amount').value = '';
    $('#loan-description').value = '';
    $('#loan-date').value = todayStr();
    setSegMethod('#loan-method-seg', 'cash');
    $$('#loan-direction-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.dir === 'lent'));
    applyLoanDirection();
    showWalletHint('#loan-modal-backdrop');
    $('#loan-currency-symbol').textContent = CURRENCY_SYMBOLS[state.settings.currency] || state.settings.currency;
    $('#loan-modal-backdrop').classList.add('open');
    setTimeout(() => $('#loan-name').focus(), 60);
  }
  function getLoanDirection() {
    const a = $('#loan-direction-seg .seg-btn.active');
    return a ? a.dataset.dir : 'lent';
  }
  function applyLoanDirection() {
    const borrowed = getLoanDirection() === 'borrowed';
    $('#loan-name-label').textContent = borrowed ? 'Borrowed from' : 'Lent to';
    $('#loan-method-label').textContent = borrowed ? 'Money came into' : 'Take it from';
    $('#loan-save-btn').textContent = borrowed ? 'Save loan (I owe)' : 'Save loan (they owe me)';
  }
  function closeLoanModal() { $('#loan-modal-backdrop').classList.remove('open'); }

  async function saveLoan() {
    const amount = parseFloat($('#loan-amount').value);
    const body = {
      name: $('#loan-name').value.trim(),
      amount,
      description: $('#loan-description').value.trim(),
      date: $('#loan-date').value,
      method: getSegMethod('#loan-method-seg'),
      bankId: $('#loan-bank').dataset.bank,
      direction: getLoanDirection()
    };
    if (!body.name) {
      $('#loan-modal-error').textContent = 'Enter the name of the person.';
      return;
    }
    if (!amount || amount <= 0) {
      $('#loan-modal-error').textContent = 'Enter an amount greater than zero.';
      return;
    }
    if (!body.date) {
      $('#loan-modal-error').textContent = 'Pick a date.';
      return;
    }
    try {
      await api('/loans', { method: 'POST', body });
      closeLoanModal();
      toast(body.direction === 'borrowed' ? 'Loan recorded — added to your balance' : 'Loan recorded — taken off your balance');
      await loadOwed();
    } catch (err) {
      $('#loan-modal-error').textContent = err.message || 'Could not save loan.';
    }
  }

  /* ============== settings tab ============== */
  function populateSettingsForm() {
    const sel = $('#setting-currency');
    if (!sel.options.length) {
      CURRENCIES.forEach(([code, name]) => {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = `${code} — ${name}`;
        sel.appendChild(opt);
      });
    }
    sel.value = state.settings.currency;
    $('#setting-display-name').value = state.settings.displayName;
  }

  /* ============== transaction modal (add-only) ============== */
  function openTxModal() {
    $('#tx-modal-title').textContent = 'New entry';
    $('#tx-modal-error').textContent = '';

    setTxType('expense');
    setSegMethod('#tx-method-seg', 'cash');
    $$('#tx-direction-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.dir === 'cash-bank'));
    showWalletHint('#tx-modal-backdrop');

    $('#tx-amount').value = '';
    $('#tx-description').value = '';
    $('#tx-date').value = todayStr();
    $('#tx-note').value = '';
    renderTxCategoryChips('expense', null);

    $('#tx-currency-symbol').textContent = CURRENCY_SYMBOLS[state.settings.currency] || state.settings.currency;
    $('#tx-modal-backdrop').classList.add('open');
  }
  function closeTxModal() { $('#tx-modal-backdrop').classList.remove('open'); }

  let selectedTxCategory = null;
  function renderTxCategoryChips(type, selected) {
    const wrap = $('#tx-category-chips');
    wrap.innerHTML = '';
    const items = state.categories.filter((c) => c.type === type);
    selectedTxCategory = selected && items.some((c) => c.name === selected) ? selected : (items[0] ? items[0].name : null);

    const grid = document.createElement('div');
    grid.className = 'cat-grid';
    if (!items.some((c) => c.name === selectedTxCategory) && items[0]) selectedTxCategory = items[0].name;
    items.forEach((c) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.innerHTML = `<b>${uiIcon(c.icon)}</b><span>${escapeHtml(c.name)}</span>`;
      tile.setAttribute('aria-pressed', c.name === selectedTxCategory);
      tile.addEventListener('click', () => {
        selectedTxCategory = c.name;
        [...grid.children].forEach((el) => el.setAttribute('aria-pressed', el === tile));
      });
      grid.appendChild(tile);
    });
    wrap.appendChild(grid);

    // Lets you create a category you don't have yet without losing your
    // place — leaves this entry's amount/description/etc. untouched.
    const addChip = document.createElement('button');
    addChip.type = 'button';
    addChip.className = 'chip chip-add-new';
    addChip.textContent = '+ New';
    addChip.addEventListener('click', () => openCatModal(null, { context: 'tx', type }));
    wrap.appendChild(addChip);
  }

  // Shared by the entry sheet and the loan sheet: highlights the chosen
  // Bank/Cash option and reads it back.
  /* ---- available bank/cash balances shown inside forms ---- */
  async function showWalletHint(modalSel) {
    try {
      const sum = await api('/transactions/summary');
      state.wallets = { bank: sum.bankBalance, cash: sum.cashBalance };
      state.bankUnassigned = sum.bankUnassigned;
      setBanks(sum.banks);
      const cur = state.settings.currency;
      $$(modalSel + ' .wallet-hint').forEach((el) => {
        el.innerHTML = `Available: <svg class="ic" aria-hidden="true"><use href="#i-cash"/></svg> ${fmtMoney(sum.cashBalance, cur)} · <svg class="ic" aria-hidden="true"><use href="#i-bank"/></svg> ${fmtMoney(sum.bankBalance, cur)}`;
      });
    } catch (e) { /* hint is optional */ }
  }

  /* ---- multiple bank accounts ---- */
  const bankName = (id) => {
    const list = state.banks || [];
    const b = list.find((x) => x.id === id) || list[0];
    return b ? b.name : 'Bank';
  };

  async function loadDps() {
    state.dps = (await api('/banks/dps')).accounts;
    $$('.bank-pick').forEach(renderPicker);
  }

  function setBanks(banks) {
    loadDps().catch(() => {});
    state.banks = banks || [];
    const cur = state.settings.currency;
    $('#hm-bank-list').innerHTML = state.banks.map((b) =>
      `<li><span>${escapeHtml(b.name)}</span><b>${fmtMoney(b.balance, cur)}</b></li>`).join('') || '<li>No banks yet. Add one from Income or Expense.</li>';
    $$('.bank-pick').forEach(renderPicker);
    renderBankFilter();
  }

  // Choosing "Bank" above the ledger shows a chip per account.
  function renderBankFilter() {
    const banks = state.banks || [];
    if (!banks.some((b) => b.id === state.bankFilter)) state.bankFilter = '';
    const el = $('#bank-filter');
    el.hidden = state.methodFilter !== 'bank' || !banks.length;
    el.innerHTML = [{ id: '', name: 'All banks' }, ...banks].map((b) =>
      `<button type="button" data-id="${b.id}" aria-pressed="${b.id === (state.bankFilter || '')}">${escapeHtml(b.name)}</button>`).join('');
  }

  // Forms get a plain list (chosen id in el.dataset.bank). Settings manages the banks.
  function renderPicker(el) {
    const banks = state.banks || [];
    const cur = state.settings.currency;
    const manage = el.id === 'settings-bank';
    // DPS accounts can only receive money, so they appear just in "To".
    const dps = state.dps || [];
    const choices = el.id === 'tx-to-bank' ? [...banks, ...dps.map((a) => ({ ...a, name: `${a.name} (DPS)`, balance: a.saved }))] : banks;
    const attr = (v) => escapeHtml(v).replace(/"/g, '&quot;');
    if (!choices.some((b) => b.id === el.dataset.bank)) {
      let last = '';
      try { last = localStorage.getItem('lastBank') || ''; } catch (e) { /* optional */ }
      el.dataset.bank = banks.some((b) => b.id === last) ? last : (banks[0] ? banks[0].id : '');
    }
    let html = el.dataset.label ? `<p class="bank-title">${el.dataset.label}</p>` : '';
    html += choices.map((b) => {
      const name = `<span>${escapeHtml(b.name)}</span><b>${fmtMoney(b.balance, cur)}</b>`;
      if (!manage) return `<button type="button" class="bank-row" data-id="${b.id}" aria-pressed="${b.id === el.dataset.bank}">${name}</button>`;
      if (el.dataset.edit === b.id) return `<div class="bank-new"><input class="edit-name" value="${attr(b.name)}" maxlength="30" aria-label="Bank name"><button type="button" data-rename="${b.id}">Save</button><button type="button" data-act="cancel">Cancel</button><button type="button" class="danger" data-remove="${b.id}">Remove bank</button></div>`;
      return `<div class="bank-item">${name}<button type="button" data-edit="${b.id}" aria-label="Edit ${attr(b.name)}">Edit</button></div>`;
    }).join('');
    if (!manage) {
      if (!choices.length) html += '<p class="bank-title">Add your bank in Settings.</p>';
    } else if (el.dataset.mode === 'add') {
      const claim = state.bankUnassigned;
      html += `<div class="bank-new"><select class="new-type text-input" aria-label="Account type"><option value="normal">Normal</option><option value="dps">DPS</option></select><input class="new-name" placeholder="Name" maxlength="30" aria-label="Name"><div class="dps-new" hidden><input class="new-months" type="number" min="1" max="360" inputmode="numeric" placeholder="For how many months" aria-label="For how many months"></div>${claim ? `<p class="bank-title">Your current bank money, ${fmtMoney(state.wallets.bank, cur)}, will go into this bank.</p>` : '<input class="new-opening" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Money in it now (optional)" aria-label="Money in it now">'}<button type="button" data-act="save">Add bank</button><button type="button" data-act="cancel">Cancel</button></div>`;
    } else {
      html += '<button type="button" class="btn btn-primary full-width" data-act="add">+ Add bank</button>';
    }
    if (manage) {
      html += dps.map((a) => {
        const step = el.dataset.collectId === a.id ? Number(el.dataset.step) : 0;
        const row = `<div class="bank-item"><span>${escapeHtml(a.name)} (DPS, ${a.months} months, due ${escapeHtml(a.due)})</span><b>${fmtMoney(a.saved, cur)}</b>${step ? '' : `<button type="button" data-ask="${a.id}">Collect</button>`}</div>`;
        if (!step) return row;
        if (step === 1 && !a.matured) return row + `<div class="bank-new"><p class="bank-title">This DPS is not due until ${escapeHtml(a.due)}. Collect early?</p><button type="button" data-next="${a.id}">Yes</button><button type="button" data-stop="1">No</button></div>`;
        return row + `<div class="bank-new"><p class="bank-title">${a.matured ? 'Collect' : 'Are you sure? This closes the DPS early. Collect'} ${fmtMoney(a.saved, cur)} into:</p><select class="dps-dest text-input" aria-label="Collect into"><option value="">Cash</option>${banks.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('')}</select><button type="button" data-collect="${a.id}">Confirm</button><button type="button" data-stop="1">Cancel</button></div>`;
      }).join('');
    }
    el.firstElementChild.innerHTML = `<div class="bank-box">${html}<p class="bank-error" role="alert"></p></div>`;
    const type = el.querySelector('.new-type');
    if (type) type.onchange = () => {
      const isDps = type.value === 'dps';
      el.querySelector('.dps-new').hidden = !isDps;
      const opening = el.querySelector('.new-opening');
      if (opening) opening.hidden = isDps;
    };
  }

  async function onPickerClick(e) {
    const el = e.currentTarget;
    const btn = e.target.closest('button');
    if (!btn) return;
    const { id, act, edit, rename, remove } = btn.dataset;
    if (id) {
      el.dataset.bank = id;
      try { localStorage.setItem('lastBank', id); } catch (err) { /* optional */ }
      renderPicker(el);
      return;
    }
    if (edit || act === 'add' || act === 'cancel') {
      el.dataset.edit = edit || '';
      el.dataset.mode = act === 'add' ? 'add' : '';
      renderPicker(el);
      return;
    }
    const { ask, next, stop } = btn.dataset;
    if (ask || next || stop) {
      el.dataset.collectId = ask || next || '';
      el.dataset.step = next ? '2' : '1';
      renderPicker(el);
      return;
    }
    try {
      if (btn.dataset.collect) {
        const to = btn.parentElement.querySelector('.dps-dest').value;
        const d = new Date();
        const date = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        await api(`/banks/dps/${btn.dataset.collect}/collect`, { method: 'POST', body: { method: to ? 'bank' : 'cash', bankId: to, date } });
      } else if (act === 'save' && el.querySelector('.new-type').value === 'dps') {
        const v = (c) => el.querySelector(c).value;
        await api('/banks/dps', { method: 'POST', body: { name: v('.new-name'), months: Number(v('.new-months')) } });
      } else if (remove) {
        await api(`/banks/${remove}`, { method: 'DELETE' });
      } else if (rename) {
        await api(`/banks/${rename}`, { method: 'PUT', body: { name: el.querySelector('.edit-name').value } });
      } else if (act === 'save') {
        const opening = el.querySelector('.new-opening');
        await api('/banks', { method: 'POST', body: { name: el.querySelector('.new-name').value, opening: opening ? Number(opening.value) || 0 : 0 } });
      }
      el.dataset.edit = el.dataset.mode = el.dataset.collectId = '';
      await showWalletHint('#pane-settings');
    } catch (err) {
      el.querySelector('.bank-error').textContent = err.message || 'Could not save the bank.';
    }
  }

  function syncPickers() {
    const open = (id, on) => {
      const el = $(id);
      el.classList.toggle('open', on);
      el.inert = !on;
    };
    ['tx', 'loan', 'settle', 'goal-deposit'].forEach((k) =>
      open(`#${k}-bank`, getSegMethod(`#${k}-method-seg`) === 'bank'));
    const change = $('#tx-type-seg .seg-btn.active').dataset.type === 'change';
    if (change) open('#tx-bank', false);
    const [from, to] = $('#tx-direction-seg .seg-btn.active').dataset.dir.split('-');
    open('#tx-from-bank', change && from === 'bank');
    open('#tx-to-bank', change && to === 'bank');
    // Bank to bank: start "To" on a different account than "From".
    const a = $('#tx-from-bank'), b = $('#tx-to-bank');
    if (change && from === to && a.dataset.bank === b.dataset.bank) {
      const other = (state.banks || []).find((x) => x.id !== a.dataset.bank);
      if (other) { b.dataset.bank = other.id; renderPicker(b); }
    }
  }

  function setSegMethod(segSelector, method) {
    $$(segSelector + ' .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.method === method));
    syncPickers();
  }
  function getSegMethod(segSelector) {
    const active = $(segSelector + ' .seg-btn.active');
    return active ? active.dataset.method : 'cash';
  }

  function setTxType(type) {
    $$('#tx-type-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    const isChange = type === 'change';
    $('#tx-direction-seg').classList.toggle('hidden', !isChange);
    $('#tx-method-seg').classList.toggle('hidden', isChange);
    // Show the "Available" line only once: under the direction pill in
    // Change mode, under the Bank/Cash pill otherwise.
    $('#tx-change-hint').classList.toggle('hidden', !isChange);
    $('#tx-wallet-hint').classList.toggle('hidden', isChange);
    $('#tx-regular-fields').classList.toggle('hidden', isChange);
    $('#tx-modal-title').textContent = isChange ? 'Change bank ⇄ cash' : 'New entry';
    $('#tx-save-btn').textContent = isChange ? 'Save change' : 'Save entry';
    if (!isChange) renderTxCategoryChips(type, selectedTxCategory);
    syncPickers();
  }

  async function saveTx() {
    const amount = parseFloat($('#tx-amount').value);
    const type = $('#tx-type-seg .seg-btn.active').dataset.type;
    if (type === 'change') {
      if (!amount || amount <= 0) {
        $('#tx-modal-error').textContent = 'Enter an amount greater than zero.';
        return;
      }
      const date = $('#tx-date').value;
      if (!date) {
        $('#tx-modal-error').textContent = 'Pick a date.';
        return;
      }
      const dir = $('#tx-direction-seg .seg-btn.active').dataset.dir;
      const [from, to] = dir.split('-');
      try {
        await api('/transfers', { method: 'POST', body: { from, to, fromBank: $('#tx-from-bank').dataset.bank, toBank: $('#tx-to-bank').dataset.bank, amount, date, note: $('#tx-note').value.trim() } });
        closeTxModal();
        toast('Money moved');
        loadHome();
      } catch (err) {
        $('#tx-modal-error').textContent = err.message || 'Could not save change.';
      }
      return;
    }
    const body = {
      type,
      amount,
      description: $('#tx-description').value.trim(),
      category: selectedTxCategory || '',
      date: $('#tx-date').value,
      note: $('#tx-note').value.trim(),
      method: getSegMethod('#tx-method-seg'),
      bankId: $('#tx-bank').dataset.bank
    };
    if (!amount || amount <= 0) {
      $('#tx-modal-error').textContent = 'Enter an amount greater than zero.';
      return;
    }
    if (!body.date) {
      $('#tx-modal-error').textContent = 'Pick a date.';
      return;
    }
    try {
      await api('/transactions', { method: 'POST', body });
      closeTxModal();
      toast('Entry saved');
      loadHome();
    } catch (err) {
      $('#tx-modal-error').textContent = err.message || 'Could not save entry.';
    }
  }

  // Ledger entries can only be deleted, not edited — keeps the history honest.
  async function deleteTxById(tx, row) {
    const isTransfer = tx.source === 'savings';
    const confirmMsg = isTransfer
      ? 'Delete this entry? It will also update the savings goal it belongs to, reversing this amount. This cannot be undone.'
      : 'Delete this entry? This cannot be undone.';
    if (!confirm(confirmMsg)) return;
    try {
      await api(`/transactions/${tx.id}`, { method: 'DELETE' });
      toast(isTransfer ? 'Entry deleted — savings goal updated to match' : 'Entry deleted');
      if (row && !calm()) {
        row.style.overflow = 'hidden';
        await row.animate([{ height: row.offsetHeight + 'px', opacity: 1 }, { height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0, marginBottom: 0 }], { duration: 280, easing: 'ease', fill: 'forwards' }).finished;
      }
      loadHome();
    } catch (err) {
      toast(err.message || 'Could not delete entry.');
    }
  }

  /* ============== category modal ============== */
  // `opts.context === 'tx'` means this was opened from the "+ New" chip
  // inside the add-entry popup rather than from the Categories tab —
  // after saving, we return to that popup with the new category
  // selected instead of just closing out to the category list.
  let catModalContext = null;
  function openCatModal(cat, opts) {
    catModalContext = (opts && opts.context) || null;
    state.editingCatId = cat ? cat.id : null;
    $('#cat-modal-title').textContent = cat ? 'Edit category' : 'New category';
    $('#cat-modal-error').textContent = '';
    $('#cat-delete-btn').hidden = !cat;

    const defaultType = cat ? cat.type : ((opts && opts.type) || 'expense');
    $$('#cat-type-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === defaultType));
    $('#cat-name').value = cat ? cat.name : '';
    $('#cat-icon').value = cat ? cat.icon : '';
    $('#cat-color').value = cat ? cat.color : '#d98e4a';

    $('#cat-modal-backdrop').classList.add('open');
  }
  function closeCatModal() { $('#cat-modal-backdrop').classList.remove('open'); }

  async function saveCat() {
    const body = {
      name: $('#cat-name').value.trim(),
      type: $('#cat-type-seg .seg-btn.active').dataset.type,
      icon: $('#cat-icon').value.trim() || '🏷️',
      color: $('#cat-color').value
    };
    if (!body.name) {
      $('#cat-modal-error').textContent = 'Give the category a name.';
      return;
    }
    try {
      if (state.editingCatId) {
        await api(`/categories/${state.editingCatId}`, { method: 'PUT', body });
      } else {
        await api('/categories', { method: 'POST', body });
      }
      closeCatModal();
      await refreshCategories();
      if (catModalContext === 'tx') {
        // Back to the entry popup, exactly where the person left off —
        // just with the new category picked for them.
        $$('#tx-type-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === body.type));
        renderTxCategoryChips(body.type, body.name);
        toast('Category added');
      } else {
        toast('Category saved');
        renderCategoryList();
      }
      catModalContext = null;
    } catch (err) {
      $('#cat-modal-error').textContent = err.message || 'Could not save category.';
    }
  }

  async function deleteCat() {
    if (!state.editingCatId) return;
    if (!confirm('Delete this category? Past entries will keep their text but lose their icon/color.')) return;
    try {
      await api(`/categories/${state.editingCatId}`, { method: 'DELETE' });
      closeCatModal();
      toast('Category deleted');
      await refreshCategories();
      renderCategoryList();
    } catch (err) {
      $('#cat-modal-error').textContent = err.message || 'Could not delete category.';
    }
  }

  async function refreshCategories() {
    const res = await api('/categories');
    state.categories = res.categories;
  }

  /* ============== change PIN modal ============== */
  function openPinModal() {
    $('#pin-current').value = '';
    $('#pin-new').value = '';
    $('#pin-confirm').value = '';
    $('#pin-modal-error').textContent = '';
    $('#pin-modal-backdrop').classList.add('open');
  }
  function closePinModal() { $('#pin-modal-backdrop').classList.remove('open'); }

  async function savePinChange() {
    const currentPin = $('#pin-current').value;
    const newPin = $('#pin-new').value;
    const confirmPin = $('#pin-confirm').value;
    if (newPin !== confirmPin) {
      $('#pin-modal-error').textContent = "New PINs don't match.";
      return;
    }
    try {
      await api('/auth/change-pin', { method: 'POST', body: { currentPin, newPin } });
      closePinModal();
      toast('PIN updated');
    } catch (err) {
      $('#pin-modal-error').textContent = err.message || 'Could not update PIN.';
    }
  }

  /* ============== backup ============== */
  function exportBackup() {
    window.location.href = '/api/backup/export';
  }
  function exportBackupCsv() {
    window.location.href = '/api/backup/export.csv';
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const json = JSON.parse(reader.result);
        await api('/backup/import', { method: 'POST', body: json });
        toast('Backup restored');
        await refreshCategories();
        loadHome();
      } catch (err) {
        toast(err.message || 'Could not restore backup');
      }
    };
    reader.readAsText(file);
  }

  /* ============== wire up static events ============== */
  function wireEvents() {
    $$('.tab-btn, .bn-btn').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
    });

    $('#theme-toggle').addEventListener('click', () => {
      const order = ['auto', 'dark', 'light'];
      const next = order[(order.indexOf(state.settings.theme) + 1) % 3];
      state.settings.theme = next;
      revealTheme(next);
      toast({ auto: 'Theme follows your phone', dark: 'Dark theme', light: 'Light theme' }[next]);
      api('/settings', { method: 'PUT', body: { theme: next } }).catch(() => {});
    });

    $('#privacy-toggle').addEventListener('click', togglePrivacy);
    $('#face-add').addEventListener('click', addFace);
    $('#face-remove').addEventListener('click', async () => {
      await api('/auth/passkey', { method: 'DELETE' });
      toast('Face ID unlock turned off');
      showFaceSettings();
    });
    $('#bank-filter').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      state.bankFilter = btn.dataset.id;
      renderBankFilter();
      loadHome();
    });

    $('#month-prev').addEventListener('click', () => changeMonth(-1));
    $('#month-next').addEventListener('click', () => changeMonth(1));
    $('#month-label').addEventListener('click', toggleAllTime);

    $('#charts-month-prev').addEventListener('click', () => changeMonth(-1));
    $('#charts-month-next').addEventListener('click', () => changeMonth(1));
    $('#charts-month-label').addEventListener('click', toggleAllTime);

    $('#charts-income-month-prev').addEventListener('click', () => changeMonth(-1));
    $('#charts-income-month-next').addEventListener('click', () => changeMonth(1));
    $('#charts-income-month-label').addEventListener('click', toggleAllTime);

    $('#charts-cta-btn').addEventListener('click', () => setActiveTab('charts'));
    $('#hm-cal-prev').addEventListener('click', () => shiftHomeCalMonth(-1));
    $('#hm-cal-next').addEventListener('click', () => shiftHomeCalMonth(1));
    $('#hm-cal-today').addEventListener('click', () => { state.homeCal = null; renderHomeCalendar(); });
    $('#hm-cal-days').addEventListener('click', (e) => {
      const b = e.target.closest('.hm-cal-day');
      if (!b) return;
      const [y, m] = b.dataset.date.split('-').map(Number);
      state.homeCal.sel = b.dataset.date;
      state.homeCal.year = y;
      state.homeCal.month = m - 1;
      renderHomeCalendar();
    });
    const openAs = (type) => {
      openTxModal();
      if (type !== 'expense') $(`#tx-type-seg .seg-btn[data-type="${type}"]`).click();
    };
    $('#hm-add-expense').addEventListener('click', () => openAs('expense'));
    $('#hm-add-income').addEventListener('click', () => openAs('income'));
    $('#hm-add-change').addEventListener('click', () => openAs('change'));

    $('#calendar-month-prev').addEventListener('click', () => changeCalendarMonth(-1));
    $('#calendar-month-next').addEventListener('click', () => changeCalendarMonth(1));
    $('#calendar-day-close').addEventListener('click', () => {
      state.calendarSelectedDate = null;
      $('#calendar-day-detail').hidden = true;
      $$('#calendar-grid .calendar-cell').forEach((c) => c.classList.remove('selected'));
    });

    $('#type-filter').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#type-filter .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.typeFilter = btn.dataset.type;
      loadHome();
    });

    $('#method-filter').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#method-filter .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.methodFilter = btn.dataset.method;
      state.bankFilter = '';
      renderBankFilter();
      loadHome();
    });

    let searchDebounce = null;
    $('#search-input').addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        state.search = e.target.value.trim();
        loadHome();
      }, 250);
    });

    // tx modal
    $('#fab-add').addEventListener('click', () => openTxModal());
    $('#tx-modal-close').addEventListener('click', closeTxModal);
    $('#tx-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'tx-modal-backdrop') closeTxModal(); });
    $('#tx-type-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setTxType(btn.dataset.type);
    });
    $('#tx-direction-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#tx-direction-seg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
    $('#tx-save-btn').addEventListener('click', saveTx);
    $$('.bank-pick').forEach((el) => el.addEventListener('click', onPickerClick));
    $('#tx-direction-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#tx-direction-seg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      syncPickers();
    });
    $('#hm-bank-toggle').addEventListener('click', (e) => {
      const open = $('#hm-bank-drop').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', open);
    });
    $('#tx-method-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setSegMethod('#tx-method-seg', btn.dataset.method);
    });

    // owed to me (loans)
    $('#add-loan-btn').addEventListener('click', openLoanModal);
    $('#loan-modal-close').addEventListener('click', closeLoanModal);
    $('#loan-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'loan-modal-backdrop') closeLoanModal(); });
    $('#loan-method-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setSegMethod('#loan-method-seg', btn.dataset.method);
    });
    $('#loan-direction-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#loan-direction-seg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      applyLoanDirection();
    });
    $('#loan-save-btn').addEventListener('click', saveLoan);
    $('#settle-modal-close').addEventListener('click', closeSettleModal);
    $('#settle-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'settle-modal-backdrop') closeSettleModal(); });
    $('#settle-method-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setSegMethod('#settle-method-seg', btn.dataset.method);
    });
    $('#settle-save-btn').addEventListener('click', confirmSettle);
    $('#goal-deposit-method-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setSegMethod('#goal-deposit-method-seg', btn.dataset.method);
    });

    // category modal
    $('#cat-type-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      $$('#cat-type-seg .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
    $('#add-category-btn').addEventListener('click', () => openCatModal(null));
    $('#cat-modal-close').addEventListener('click', closeCatModal);
    $('#cat-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cat-modal-backdrop') closeCatModal(); });
    $('#cat-save-btn').addEventListener('click', saveCat);
    $('#cat-delete-btn').addEventListener('click', deleteCat);

    // savings goals
    $('#add-saving-btn').addEventListener('click', () => openGoalModal(null));
    $('#goal-modal-close').addEventListener('click', closeGoalModal);
    $('#goal-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'goal-modal-backdrop') closeGoalModal(); });
    $('#goal-save-btn').addEventListener('click', saveGoal);
    $('#goal-type-seg').addEventListener('click', (e) => { const b = e.target.closest('.seg-btn'); if (b) setGoalType(b.dataset.type); });
    ['#dps-monthly', '#dps-months'].forEach((id) => $(id).addEventListener('input', showDpsTotal));
    $('#goal-delete-btn').addEventListener('click', deleteGoal);

    $('#goal-deposit-modal-close').addEventListener('click', closeDepositModal);
    $('#goal-deposit-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'goal-deposit-modal-backdrop') closeDepositModal(); });
    $('#goal-deposit-save-btn').addEventListener('click', saveDeposit);
    $('#goal-deposit-amount').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveDeposit(); });

    // settings
    $('#save-settings-btn').addEventListener('click', async () => {
      const currency = $('#setting-currency').value;
      const displayName = $('#setting-display-name').value.trim() || 'My Budget';
      try {
        const res = await api('/settings', { method: 'PUT', body: { currency, displayName } });
        state.settings = res.settings;
        $('#app-display-name').textContent = state.settings.displayName;
        toast('Settings saved');
        loadHome();
      } catch (err) {
        toast(err.message || 'Could not save settings');
      }
    });
    $('#change-pin-btn').addEventListener('click', openPinModal);
    $('#pin-modal-close').addEventListener('click', closePinModal);
    $('#pin-modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'pin-modal-backdrop') closePinModal(); });
    $('#pin-save-btn').addEventListener('click', savePinChange);

    $('#export-btn').addEventListener('click', exportBackup);
    $('#auto-save').addEventListener('click', () => autoBackup('', { method: 'PUT', body: { intervalDays: Number($('#auto-days').value || 0) } }, 'Backup schedule saved'));
    $('#auto-now').addEventListener('click', () => autoBackup('/run', { method: 'POST' }, 'Backup saved on the server'));
    $('#export-csv-btn').addEventListener('click', exportBackupCsv);
    $('#import-btn').addEventListener('click', () => $('#import-file').click());
    $('#import-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importBackup(file);
      e.target.value = '';
    });

    $('#logout-btn').addEventListener('click', async () => {
      if (!confirm('Log out of this device?')) return;
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      location.reload();
    });
  }

  /* ============== boot ============== */
  async function bootApp() {
    const [settingsRes, catRes] = await Promise.all([api('/settings'), api('/categories')]);
    state.settings = settingsRes.settings;
    state.categories = catRes.categories;

    applyTheme(state.settings.theme);
    applyPrivacy(store.get('sbHide') === '1');
    $('#app-display-name').textContent = state.settings.displayName;

    showScreen('#screen-app');
    setActiveTab('home');
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  async function init() {
    wireEvents();
    registerServiceWorker();
    try {
      const status = await api('/auth/status');
      if (!status.initialized) {
        showScreen('#screen-setup');
        initSetupScreen();
      } else if (!status.authenticated) {
        $('#login-title').textContent = `Unlock ${status.displayName || 'your budget'}`;
        showScreen('#screen-login');
        initLoginScreen();
      } else {
        await bootApp();
      }
    } catch (err) {
      toast('Could not reach the server. Is it running?');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();

// server/index.js
const path = require('path');
const express = require('express');
const session = require('express-session');
const SQLiteSessionStore = require('./session-store');

const { load, save } = require('./db');
const { requireInitialized, requireAuth } = require('./middleware');

const authRoutes = require('./routes/auth');
const transactionRoutes = require('./routes/transactions');
const categoryRoutes = require('./routes/categories');
const settingsRoutes = require('./routes/settings');
const backupRoutes = require('./routes/backup');
const savingsRoutes = require('./routes/savings');
const loanRoutes = require('./routes/loans');
const transferRoutes = require('./routes/transfers');

const PORT = process.env.PORT || 3000;

// Load encrypted application state before serving requests so the session
// signing secret remains stable across restarts.
const db = load();
if (!db.sessionSecret) {
  db.sessionSecret = require('crypto').randomBytes(32).toString('hex');
  save(db);
}

// Once, after this update: the theme starts following the phone.
if (db.settings && !db.settings.themeAutoAdded) {
  db.settings.theme = 'auto';
  db.settings.themeAutoAdded = true;
  save(db);
}

const app = express();
app.use(require('compression')()); // pages load with far less data
app.set('trust proxy', 1); // play nicely behind a reverse proxy on the NAS

app.use(express.json({ limit: '20mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

app.use(
  session({
    name: 'smartbudget.sid',
    secret: process.env.SESSION_SECRET || db.sessionSecret,
    store: (app.locals.sessionStore = new SQLiteSessionStore()),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: 'auto',
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 30 // 30 days - re-enter PIN after a month
    }
  })
);

// ---- API routes ----
app.use('/api/auth/passkey', require('./routes/passkey'));
app.use('/api/auth', authRoutes);
app.use('/api/transactions', requireInitialized, requireAuth, transactionRoutes);
app.use('/api/categories', requireInitialized, requireAuth, categoryRoutes);
app.use('/api/settings', requireInitialized, requireAuth, settingsRoutes);
app.use('/api/backup', requireInitialized, requireAuth, backupRoutes);
app.use('/api/savings', requireInitialized, requireAuth, savingsRoutes);
app.use('/api/loans', requireInitialized, requireAuth, loanRoutes);
app.use('/api/banks', requireInitialized, requireAuth, require('./routes/banks'));
app.use('/api/transfers', requireInitialized, requireAuth, transferRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

// ---- Static frontend ----
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

// SPA fallback for any non-API route
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// JSON 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

// Generic error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server_error', message: 'Something went wrong.' });
});

require('./autobackup').start();
const sessionPruner = setInterval(() => { try { app.locals.sessionStore && app.locals.sessionStore.prune(); } catch (_) {} }, 60 * 60 * 1000);
sessionPruner.unref();

const server = app.listen(PORT, () => {
  console.log(`Smart Budget listening on port ${PORT}`);
});
// Stop promptly on "docker stop", even when node is the container's first process.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

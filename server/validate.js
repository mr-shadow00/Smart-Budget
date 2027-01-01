// Input checks shared by the routes.
const express = require('express');

// At least one cent; the upper limit keeps sums exact (no Infinity in the database).
const isAmount = (n) => typeof n === 'number' && n >= 0.005 && n <= 1e12;

// A real calendar day as YYYY-MM-DD (rejects e.g. 2026-02-31).
const isDate = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
};

// Express 4 does not catch errors from async handlers; without this one bad
// request can stop the whole server.
function safeRouter() {
  const router = express.Router();
  for (const verb of ['get', 'post', 'put', 'delete']) {
    const add = router[verb].bind(router);
    router[verb] = (path, ...handlers) =>
      add(path, ...handlers.map((h) => (req, res, next) => Promise.resolve(h(req, res, next)).catch(next)));
  }
  return router;
}

module.exports = { isAmount, isDate, safeRouter };

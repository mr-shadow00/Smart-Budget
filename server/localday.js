// The date on the person's phone or computer. The server clock runs on UTC,
// which is still "yesterday" for the first hours of the day east of London.
module.exports = (req) => {
  const sent = req.get('x-local-date');
  return /^\d{4}-\d{2}-\d{2}$/.test(sent || '') ? sent : new Date().toISOString().slice(0, 10);
};

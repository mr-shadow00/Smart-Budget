const session = require('express-session');
const { sqlite, encrypt, decrypt } = require('./db');

class SQLiteSessionStore extends session.Store {
  constructor() {
    super();
    this.getStmt = sqlite.prepare('SELECT expires, payload FROM sessions WHERE sid = ?');
    this.setStmt = sqlite.prepare('INSERT INTO sessions(sid, expires, payload) VALUES(?, ?, ?) ON CONFLICT(sid) DO UPDATE SET expires=excluded.expires, payload=excluded.payload');
    this.touchStmt = sqlite.prepare('UPDATE sessions SET expires = ? WHERE sid = ?');
    this.destroyStmt = sqlite.prepare('DELETE FROM sessions WHERE sid = ?');
    this.pruneStmt = sqlite.prepare('DELETE FROM sessions WHERE expires IS NOT NULL AND expires <= ?');
  }
  get(sid, callback) {
    try {
      const row = this.getStmt.get(sid);
      if (!row) return callback(null, null);
      if (row.expires && row.expires <= Date.now()) { this.destroyStmt.run(sid); return callback(null, null); }
      callback(null, decrypt(row.payload));
    } catch (error) { callback(error); }
  }
  set(sid, value, callback = () => {}) {
    try {
      const expires = value.cookie && value.cookie.expires ? new Date(value.cookie.expires).getTime() : null;
      this.setStmt.run(sid, expires, encrypt(value));
      callback(null);
    } catch (error) { callback(error); }
  }
  touch(sid, value, callback = () => {}) {
    try {
      const expires = value.cookie && value.cookie.expires ? new Date(value.cookie.expires).getTime() : null;
      this.touchStmt.run(expires, sid);
      callback(null);
    } catch (error) { callback(error); }
  }
  destroy(sid, callback = () => {}) {
    try { this.destroyStmt.run(sid); callback(null); } catch (error) { callback(error); }
  }
  prune() { this.pruneStmt.run(Date.now()); }
}

module.exports = SQLiteSessionStore;

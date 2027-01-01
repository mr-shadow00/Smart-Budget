// Face ID / fingerprint unlock with passkeys (WebAuthn). The PIN keeps working.
const { safeRouter } = require('../validate');
const rateLimit = require('express-rate-limit');
const wa = require('@simplewebauthn/server');
const { load, save, withLock } = require('../db');
const { requireInitialized, requireAuth } = require('../middleware');

const router = safeRouter();
router.use(requireInitialized);
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

// The address the browser is on. It is stored with each passkey and checked again at unlock.
function site(req) {
  try {
    const url = new URL(req.get('origin'));
    return { origin: url.origin, rpID: url.hostname };
  } catch (e) { return null; }
}
const here = (req) => (load().passkeys || []).filter((k) => k.rpID === (req.query.host || (site(req) || {}).rpID));
const fail = (res, message) => res.status(400).json({ error: 'passkey', message });

router.get('/status', (req, res) => res.json({ count: here(req).length }));

router.post('/register/options', requireAuth, async (req, res) => {
  const s = site(req);
  if (!s) return fail(res, 'Could not tell which address you are using.');
  const options = await wa.generateRegistrationOptions({
    rpName: 'Smart Budget',
    rpID: s.rpID,
    userName: load().settings.displayName || 'My Budget',
    excludeCredentials: here(req).map((k) => ({ id: k.id })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }
  });
  req.session.challenge = options.challenge;
  res.json(options);
});

router.post('/register/verify', requireAuth, async (req, res) => {
  const s = site(req);
  const challenge = req.session.challenge;
  delete req.session.challenge;
  try {
    const result = await wa.verifyRegistrationResponse({
      response: req.body, expectedChallenge: challenge, expectedOrigin: s.origin, expectedRPID: s.rpID
    });
    if (!result.verified) return fail(res, 'Face ID setup was not verified.');
    const { credential } = result.registrationInfo;
    await withLock((data) => {
      data.passkeys = [...(data.passkeys || []), {
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        ...s
      }];
      save(data);
    });
    res.json({ ok: true });
  } catch (e) {
    console.error('[passkey] setup:', e.message);
    fail(res, 'Face ID setup failed.');
  }
});

router.post('/login/options', limiter, async (req, res) => {
  const keys = here(req);
  if (!keys.length) return fail(res, 'Face ID is not set up for this address.');
  const options = await wa.generateAuthenticationOptions({
    rpID: keys[0].rpID, userVerification: 'required', allowCredentials: keys.map((k) => ({ id: k.id }))
  });
  req.session.challenge = options.challenge;
  res.json(options);
});

router.post('/login/verify', limiter, async (req, res) => {
  const challenge = req.session.challenge;
  delete req.session.challenge;
  const key = (load().passkeys || []).find((k) => k.id === (req.body || {}).id);
  if (!key || !challenge) return fail(res, 'Use your PIN this time.');
  try {
    const result = await wa.verifyAuthenticationResponse({
      response: req.body,
      expectedChallenge: challenge,
      expectedOrigin: key.origin,
      expectedRPID: key.rpID,
      credential: { id: key.id, publicKey: new Uint8Array(Buffer.from(key.publicKey, 'base64url')), counter: key.counter }
    });
    if (!result.verified) return fail(res, 'Face ID did not match. Use your PIN.');
    await withLock((data) => {
      const k = data.passkeys.find((x) => x.id === key.id);
      k.counter = result.authenticationInfo.newCounter;
      save(data);
    });
    await new Promise((resolve, reject) => req.session.regenerate((err) => err ? reject(err) : resolve()));
    req.session.authenticated = true;
    res.json({ ok: true });
  } catch (e) {
    console.error('[passkey] unlock:', e.message);
    fail(res, 'Face ID did not work. Use your PIN.');
  }
});

router.delete('/', requireAuth, async (req, res) => {
  await withLock((data) => { data.passkeys = []; save(data); });
  res.json({ ok: true });
});

module.exports = router;

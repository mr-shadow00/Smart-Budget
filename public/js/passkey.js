// Browser side of Face ID unlock: converts the server's text fields to bytes and back.
(function () {
  const toBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
  const toText = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ids = (list) => (list || []).map((c) => ({ ...c, id: toBytes(c.id) }));
  const base = (cred) => ({ id: cred.id, rawId: toText(cred.rawId), type: cred.type, clientExtensionResults: {} });

  window.Passkey = {
    supported: () => window.isSecureContext && !!window.PublicKeyCredential,
    async create(o) {
      const cred = await navigator.credentials.create({ publicKey: { ...o, challenge: toBytes(o.challenge), user: { ...o.user, id: toBytes(o.user.id) }, excludeCredentials: ids(o.excludeCredentials) } });
      return { ...base(cred), response: { clientDataJSON: toText(cred.response.clientDataJSON), attestationObject: toText(cred.response.attestationObject) } };
    },
    async get(o) {
      const cred = await navigator.credentials.get({ publicKey: { ...o, challenge: toBytes(o.challenge), allowCredentials: ids(o.allowCredentials) } });
      const r = cred.response;
      return { ...base(cred), response: { clientDataJSON: toText(r.clientDataJSON), authenticatorData: toText(r.authenticatorData), signature: toText(r.signature), userHandle: r.userHandle ? toText(r.userHandle) : undefined } };
    }
  };
})();

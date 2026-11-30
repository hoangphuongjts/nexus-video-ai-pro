const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

test('Ed25519 License Key sign and verify roundtrip', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  const payload = {
    kid: 'test01',
    tier: 'pro',
    customer: 'NexusUser',
    machineId: '*',
    maxLanes: 8,
    features: ['tts', 'tiktokMusic', 'youtube16x9', 'faceLock'],
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString()
  };

  const toB64Url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const pB64 = toB64Url(JSON.stringify(payload));
  const sig = crypto.sign(null, Buffer.from(`NVP1.${pB64}`, 'utf8'), privateKey);
  const token = `NVP1.${pB64}.${toB64Url(sig)}`;

  const [prefix, pb, sb] = token.split('.');
  assert.equal(prefix, 'NVP1');
  const sigBuf = Buffer.from(sb.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const verified = crypto.verify(null, Buffer.from(`NVP1.${pb}`, 'utf8'), publicKey, sigBuf);
  assert.equal(verified, true);
});

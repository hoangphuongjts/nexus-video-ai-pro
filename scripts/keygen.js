#!/usr/bin/env node
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEY_DIR = path.join(__dirname, '..', '.keys');
const PRIV_PATH = path.join(KEY_DIR, 'ed25519-private.pem');
const PUB_PATH = path.join(KEY_DIR, 'ed25519-public.pem');

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      out[k] = v;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (args.init) {
  fs.mkdirSync(KEY_DIR, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  fs.writeFileSync(PRIV_PATH, privateKey, 'utf8');
  fs.writeFileSync(PUB_PATH, publicKey, 'utf8');
  console.log('Generated Ed25519 keypair in .keys/');
  console.log(publicKey);
  process.exit(0);
}

if (!fs.existsSync(PRIV_PATH)) {
  console.error('Missing .keys/ed25519-private.pem. Run: node scripts/keygen.js --init');
  process.exit(1);
}

const privateKeyPem = fs.readFileSync(PRIV_PATH, 'utf8');
const days = Number(args.days || 365);
const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;

const payload = {
  kid: crypto.randomUUID().slice(0, 8),
  tier: args.tier || 'pro',
  customer: args.customer || 'Customer',
  machineId: args.machine || '*',
  maxLanes: Number(args.lanes || 8),
  features: ['tts', 'tiktokMusic', 'youtube16x9', 'faceLock'],
  issuedAt: new Date().toISOString(),
  expiresAt
};

const payloadB64 = toBase64Url(JSON.stringify(payload));
const sig = crypto.sign(null, Buffer.from(`NVP1.${payloadB64}`, 'utf8'), privateKeyPem);
const token = `NVP1.${payloadB64}.${toBase64Url(sig)}`;

console.log('=== LICENSE PAYLOAD ===');
console.log(JSON.stringify(payload, null, 2));
console.log('\n=== LICENSE KEY ===');
console.log(token);

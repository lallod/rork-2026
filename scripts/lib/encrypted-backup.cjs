const crypto = require('node:crypto');

const MAGIC = Buffer.from('KLBK0001');
const MAX_BYTES = 128 * 1024 * 1024;
const HEADER_BYTES = MAGIC.length + 12 + 16;

function validKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('A 256-bit backup key is required');
}

function seal(plaintext, key) {
  validKey(key);
  if (!Buffer.isBuffer(plaintext) || !plaintext.length || plaintext.length > MAX_BYTES) {
    throw new Error('Backup payload is outside the supported size bound');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(MAGIC);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

function open(envelope, key) {
  validKey(key);
  if (!Buffer.isBuffer(envelope) || envelope.length <= HEADER_BYTES
    || envelope.length > MAX_BYTES + HEADER_BYTES || !envelope.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Invalid encrypted backup');
  }
  const iv = envelope.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = envelope.subarray(MAGIC.length + 12, HEADER_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  const candidate = decipher.update(envelope.subarray(HEADER_BYTES));
  try {
    // Do not return unauthenticated bytes when the key, header or payload is damaged.
    return Buffer.concat([candidate, decipher.final()]);
  } catch {
    throw new Error('Encrypted backup authentication failed');
  } finally {
    candidate.fill(0);
  }
}

module.exports = { seal, open, MAX_BYTES };

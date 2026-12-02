'use strict';
const crypto = require('crypto');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encode(buffer) {
  let bits = 0, value = 0, result = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}

function decode(secret) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const character of secret) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw Error('Secret TOTP invalide.');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function code(secret, counter = Math.floor(Date.now() / 30000)) {
  const value = Buffer.alloc(8);
  value.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', decode(secret)).update(value).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

function match(secret, input, lastCounter = -1) {
  if (typeof input !== 'string' || !/^\d{6}$/.test(input)) return null;
  const current = Math.floor(Date.now() / 30000);
  for (const counter of [current, current - 1, current + 1]) {
    if (
      counter > Number(lastCounter) &&
      crypto.timingSafeEqual(Buffer.from(code(secret, counter)), Buffer.from(input))
    ) return counter;
  }
  return null;
}

module.exports = {
  generate: () => encode(crypto.randomBytes(20)),
  code,
  match,
};

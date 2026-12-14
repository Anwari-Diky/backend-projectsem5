import crypto from 'node:crypto';

const HASH_PREFIX = 'pbkdf2_sha256';
const DEFAULT_ITERATIONS = 210000;
const KEY_LENGTH = 32; // 256 bits
const DIGEST = 'sha256';

/**
 * Verifies a plaintext password against a stored PBKDF2-HMAC-SHA256 hash.
 * Expected format: pbkdf2_sha256$iterations$salt_hex$derived_key_hex
 *
 * @param {string} password - The plaintext password to verify.
 * @param {string} storedHash - The stored hash string.
 * @returns {Promise<boolean>} True if password matches, false otherwise.
 */
export const verifyPassword = async (password, storedHash) => {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4) {
    return false;
  }

  const [prefix, iterationsStr, saltHex, derivedHex] = parts;
  if (prefix !== HASH_PREFIX) {
    return false;
  }

  const iterations = parseInt(iterationsStr, 10);
  if (Number.isNaN(iterations) || iterations <= 0) {
    return false;
  }

  return new Promise((resolve) => {
    const salt = Buffer.from(saltHex, 'hex');
    const expectedKey = Buffer.from(derivedHex, 'hex');

    crypto.pbkdf2(password, salt, iterations, KEY_LENGTH, DIGEST, (err, derivedKey) => {
      if (err) {
        return resolve(false);
      }
      if (derivedKey.length !== expectedKey.length) {
        return resolve(false);
      }
      try {
        const matches = crypto.timingSafeEqual(derivedKey, expectedKey);
        resolve(matches);
      } catch {
        resolve(false);
      }
    });
  });
};

/**
 * Hashes a plaintext password using PBKDF2-HMAC-SHA256 with random salt.
 *
 * @param {string} password - The plaintext password to hash.
 * @param {number} [iterations=DEFAULT_ITERATIONS] - Iteration count.
 * @returns {Promise<string>} Formatted hash string.
 */
export const hashPassword = async (password, iterations = DEFAULT_ITERATIONS) => {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string');
  }

  const salt = crypto.randomBytes(16);
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, KEY_LENGTH, DIGEST, (err, derivedKey) => {
      if (err) return reject(err);
      const hash = `${HASH_PREFIX}$${iterations}$${salt.toString('hex')}$${derivedKey.toString('hex')}`;
      resolve(hash);
    });
  });
};

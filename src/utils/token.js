import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

/**
 * Generates a signed JWT token.
 * @param {object} payload - Data to embed in the token.
 * @returns {string} Signed JWT string.
 */
export const generateToken = (payload) => {
  return jwt.sign(payload, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
  });
};

/**
 * Verifies a JWT token.
 * @param {string} token - The token string to verify.
 * @returns {object} Decoded token payload.
 * @throws {Error} If token is invalid or expired.
 */
export const verifyToken = (token) => {
  return jwt.verify(token, config.jwt.secret);
};

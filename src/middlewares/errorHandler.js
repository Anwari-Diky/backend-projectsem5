import { config } from '../config/env.js';

/**
 * 404 Not Found handler
 */
export const notFoundHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Route '${req.method} ${req.originalUrl}' not found`,
      details: [],
    },
  });
};

/**
 * Global error handler conforming to PRD specification
 */
export const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;

  // Mask sensitive internal details or database errors in responses
  let message = err.message || 'Internal server error';
  let code = err.code || 'INTERNAL_ERROR';

  if (statusCode === 500 && config.isProduction) {
    message = 'Internal server error';
    code = 'SERVER_ERROR';
  }

  const response = {
    error: {
      code,
      message,
      details: err.details || [],
      ...(config.env === 'development' && !config.isProduction && err.stack
        ? { devStack: err.stack.split('\n').slice(0, 3).map((s) => s.trim()) }
        : {}),
    },
  };

  res.status(statusCode).json(response);
};

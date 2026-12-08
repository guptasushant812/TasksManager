import { Request, Response, NextFunction } from 'express';

export function errorHandler(
  err: Error & { status?: number; code?: number },
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  const status = err.status || 500;
  console.error('[Error]', { status, message: err.message, stack: err.stack });

  const safeMessage =
    status >= 500
      ? 'Something went wrong on our end. Please try again in a moment.'
      : err.message || 'Request could not be completed.';

  res.status(status).json({
    error: safeMessage,
  });
}

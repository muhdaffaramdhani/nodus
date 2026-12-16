import type { MiddlewareHandler } from 'hono';
import {
  ForbiddenError,
  HostedNotImplementedError,
  UnauthorizedError,
  type AuthContext,
  type AuthProvider,
} from '../adapters/types.js';

export type AppVariables = {
  auth: AuthContext;
};

export function authMiddleware(
  authProvider: AuthProvider,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    try {
      const auth = await authProvider.authenticate(c.req.raw);
      c.set('auth', auth);
      await next();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return c.json({ error: error.message }, 401);
      }
      if (error instanceof ForbiddenError) {
        return c.json({ error: error.message }, 403);
      }
      if (error instanceof HostedNotImplementedError) {
        return c.json({ error: error.message }, 501);
      }
      throw error;
    }
  };
}

export function requireAdmin(): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (auth.role !== 'admin') {
      return c.json({ error: 'Akses ditolak: khusus admin' }, 403);
    }
    await next();
  };
}

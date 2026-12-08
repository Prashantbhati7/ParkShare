import { Request, Response, NextFunction } from 'express';
import { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { verifyAccessToken } from '../utils/jwt';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    sessionId: string;
    capabilities: string[];
  };
}

async function isSessionRevoked(container: Container, sessionId: string | undefined): Promise<boolean> {
  if (!sessionId) return false;

  if (typeof container.redis?.get === 'function') {
    const blocked = await container.redis.get(`revoked:session:family:${sessionId}`).catch(() => null);
    if (blocked) {
      return true;
    }
  }

  if (typeof container.prisma?.session?.findFirst === 'function') {
    const anyForFamily = await container.prisma.session
      .findFirst({ where: { familyId: sessionId }, select: { id: true } })
      .catch(() => null);
    if (anyForFamily) {
      const activeForFamily = await container.prisma.session
        .findFirst({ where: { familyId: sessionId, revokedAt: null }, select: { id: true } })
        .catch(() => null);
      if (!activeForFamily) {
        return true;
      }
    }
  }

  return false;
}

export function authMiddleware(container: Container) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader?.startsWith('Bearer ')) {
        throw new DomainError('UNAUTHENTICATED', 'Missing or invalid Authorization header');
      }

      const token = authHeader.slice(7);
      const payload = await verifyAccessToken(token, container.config.JWT_PUBLIC_KEY_PATH);

      if (await isSessionRevoked(container, payload.sid)) {
        throw new DomainError('UNAUTHENTICATED', 'Session has been revoked');
      }

      req.user = {
        id: payload.sub,
        sessionId: payload.sid,
        capabilities: payload.capabilities || [],
      };

      next();
    } catch (err) {
      if (err instanceof DomainError) {
        next(err);
      } else {
        next(new DomainError('UNAUTHENTICATED', 'Invalid or expired token'));
      }
    }
  };
}

export function optionalAuthMiddleware(container: Container) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7);
        const payload = await verifyAccessToken(token, container.config.JWT_PUBLIC_KEY_PATH);
        if (!(await isSessionRevoked(container, payload.sid))) {
          req.user = {
            id: payload.sub,
            sessionId: payload.sid,
            capabilities: payload.capabilities || [],
          };
        }
      }
      next();
    } catch {
      next();
    }
  };
}

export function requireCapability(capability: string) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.user?.capabilities.includes(capability)) {
      throw new DomainError('FORBIDDEN', `Required capability: ${capability}`);
    }
    next();
  };
}
import { Request, Response, NextFunction } from 'express';
import { ZodError, ZodTypeAny } from 'zod';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface RouteSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
  headers?: ZodTypeAny;
}

export function validate(schemas: RouteSchemas) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.body) {
        req.body = await schemas.body.parseAsync(req.body);
      }
      if (schemas.query) {
        req.query = await schemas.query.parseAsync(req.query);
      }
      if (schemas.params) {
        req.params = await schemas.params.parseAsync(req.params);
      }
      if (schemas.headers) {
        // Headers are read-only in Express, attach validated to req
        (req as any).validatedHeaders = await schemas.headers.parseAsync(req.headers);
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const fields = err.flatten().fieldErrors;
        const fieldsRecord: Record<string, string[]> = {};
        for (const [key, value] of Object.entries(fields)) {
          if (value) {
            fieldsRecord[key] = value;
          }
        }
        next(new DomainError('VALIDATION_FAILED', 'Request validation failed', fieldsRecord));
      } else {
        next(err);
      }
    }
  };
}

export const validateBody = (schema: ZodTypeAny) => validate({ body: schema });
export const validateQuery = (schema: ZodTypeAny) => validate({ query: schema });
export const validateParams = (schema: ZodTypeAny) => validate({ params: schema });
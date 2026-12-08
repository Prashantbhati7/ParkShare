import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createObservabilityController } from '../controllers/observability.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { validateBody, validateQuery } from '../middleware/validation.middleware';

export function createObservabilityRoutes(container: Container): Router {
  const router = Router();
  const controller = createObservabilityController(container);

  router.get('/health', controller.getHealth);
  router.get('/health/detailed', controller.getDetailedHealth);
  router.get('/metrics', controller.getPrometheusMetrics);
  router.get('/metrics/json', controller.getMetricsJson);

  const protectedRouter = Router();
  protectedRouter.use(authMiddleware(container));
  protectedRouter.get('/system-metrics', controller.collectSystemMetrics);
  protectedRouter.get('/app-metrics', controller.collectApplicationMetrics);
  protectedRouter.get('/dashboard-panels', controller.getDashboardPanels);

  const adminRouter = Router();
  adminRouter.use(authMiddleware(container));
  adminRouter.use(requireCapability('admin'));
  adminRouter.post(
    '/alert-rules',
    validateBody(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().max(500),
        severity: z.enum(['critical', 'warning', 'info']),
        condition: z.object({
          metric: z.string().min(1),
          operator: z.enum(['gt', 'lt', 'gte', 'lte', 'eq', 'neq']),
          threshold: z.number(),
          duration: z.string().regex(/^\d+[smhd]$/),
          labels: z.record(z.string()).optional(),
        }),
        labels: z.record(z.string()),
        annotations: z.record(z.string()),
      })
    ),
    controller.createAlertRule
  );
  adminRouter.get('/alert-rules', validateQuery(z.object({ enabled: z.boolean().optional(), severity: z.enum(['critical', 'warning', 'info']).optional() })), controller.listAlertRules);
  adminRouter.post('/alerts/evaluate', controller.evaluateAlerts);
  adminRouter.get('/alerts/active', controller.getActiveAlerts);
  adminRouter.get('/alerts/history', validateQuery(z.object({ alertName: z.string().optional(), severity: z.enum(['critical', 'warning', 'info']).optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional() })), controller.getAlertHistory);
  adminRouter.post('/alerts/:alertName/fire', validateBody(z.object({ labels: z.record(z.string()), value: z.number() })), controller.fireAlert);
  adminRouter.post('/alerts/:alertName/resolve', validateBody(z.object({ labels: z.record(z.string()) })), controller.resolveAlert);
  adminRouter.post('/alerts/:notificationId/acknowledge', validateBody(z.object({ userId: z.string().uuid() })), controller.acknowledgeAlert);
  adminRouter.post(
    '/slos',
    validateBody(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().max(500),
        service: z.string().min(1),
        sli: z.string().min(1),
        target: z.number().min(0).max(1),
        window: z.string().regex(/^\d+[smhd]$/),
      })
    ),
    controller.createSlo
  );
  adminRouter.post('/slos/evaluate', controller.evaluateSlos);
  adminRouter.get('/slos/:id/error-budget', controller.getErrorBudget);
  adminRouter.get('/dashboard-panels', controller.getDashboardPanels);
  adminRouter.get('/system-metrics', controller.collectSystemMetrics);
  adminRouter.get('/app-metrics', controller.collectApplicationMetrics);
  adminRouter.get('/metrics/json', controller.getMetricsJson);

  router.use(adminRouter);
  router.use(protectedRouter);
  return router;
}

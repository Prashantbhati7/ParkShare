import { Request, Response } from 'express';
import { Container } from '../config/container';
import { asyncHandler } from '../utils/asyncHandler';

export function createObservabilityController(container: Container) {
  const obsService = container.getObservabilityFacade();

  return {
    getHealth: asyncHandler(async (_req: Request, res: Response) => {
      const health = await obsService.getOverallHealth();
      res.status(health.healthy ? 200 : 503).json(health);
    }),

    getDetailedHealth: asyncHandler(async (_req: Request, res: Response) => {
      const checks = await obsService.runHealthChecks();
      res.json(checks);
    }),

    getPrometheusMetrics: asyncHandler(async (_req: Request, res: Response) => {
      const metrics = await obsService.getPrometheusMetrics();
      res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.send(metrics);
    }),

    getMetricsJson: asyncHandler(async (_req: Request, res: Response) => {
      const metrics = await obsService.getMetricsJSON();
      res.json(metrics);
    }),

    collectSystemMetrics: asyncHandler(async (_req: Request, res: Response) => {
      const metrics = await obsService.collectSystemMetrics();
      res.json(metrics);
    }),

    collectApplicationMetrics: asyncHandler(async (_req: Request, res: Response) => {
      const metrics = await obsService.collectApplicationMetrics();
      res.json(metrics);
    }),

    getDashboardPanels: asyncHandler(async (_req: Request, res: Response) => {
      const panels = await obsService.getDashboardPanels();
      res.json({ panels });
    }),

    createAlertRule: asyncHandler(async (req: Request, res: Response) => {
      const rule = await obsService.createAlertRule(req.body);
      res.status(201).json(rule);
    }),

    listAlertRules: asyncHandler(async (req: Request, res: Response) => {
      const rules = await obsService.listAlertRules(req.query as any);
      res.json({ items: rules });
    }),

    evaluateAlerts: asyncHandler(async (_req: Request, res: Response) => {
      const result = await obsService.evaluateAlerts();
      res.json(result);
    }),

    getActiveAlerts: asyncHandler(async (_req: Request, res: Response) => {
      const alerts = await obsService.getActiveAlerts();
      res.json({ items: alerts });
    }),

    getAlertHistory: asyncHandler(async (req: Request, res: Response) => {
      const alerts = await obsService.getAlertHistory(req.query as any);
      res.json({ items: alerts });
    }),

    fireAlert: asyncHandler(async (req: Request, res: Response) => {
      await obsService.fireAlert(req.params['alertName']!, req.body.labels, req.body.value);
      res.json({ success: true });
    }),

    resolveAlert: asyncHandler(async (req: Request, res: Response) => {
      await obsService.resolveAlert(req.params['alertName']!, req.body.labels);
      res.json({ success: true });
    }),

    acknowledgeAlert: asyncHandler(async (req: Request, res: Response) => {
      await obsService.acknowledgeAlert(req.params['notificationId']!, req.body.userId);
      res.json({ success: true });
    }),

    createSlo: asyncHandler(async (req: Request, res: Response) => {
      const slo = await obsService.createSLO(req.body);
      res.status(201).json(slo);
    }),

    evaluateSlos: asyncHandler(async (_req: Request, res: Response) => {
      const result = await obsService.evaluateSLOs();
      res.json(result);
    }),

    getErrorBudget: asyncHandler(async (req: Request, res: Response) => {
      const budget = await obsService.getErrorBudget(req.params['id']!);
      res.json(budget);
    }),
  };
}

import { Container } from '../config/container';
import { AlertRule, AlertNotification, HealthCheck, HealthCheckResult, SystemMetrics, ApplicationMetrics, SLO, ErrorBudget, DashboardPanel, DEFAULT_DASHBOARD_PANELS } from '../utils/metrics.entity';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { SystemClock } from '../utils/clock';
import { generateId } from '../utils/ids';
import { MetricsCollector, getMetricsCollector } from './metrics.collector';

export interface ObservabilityFacade {
  recordHttpRequest(method: string, path: string, status: number, durationMs: number): void;
  recordBookingCreated(status: string): void;
  recordBookingCompleted(listingId: string): void;
  recordBookingCancelled(reason: string): void;
  recordRevenue(listingId: string, paymentMethod: string, amountPaise: number): void;
  recordPaymentWebhookFailure(provider: string, eventType: string): void;
  recordPaymentWebhookProcessed(provider: string, eventType: string, status: string): void;
  recordRefund(reason: string, amountPaise: number): void;
  recordPayout(status: string, amountPaise: number): void;
  recordQueueJobWaiting(queue: string, count: number): void;
  recordQueueJobActive(queue: string, count: number): void;
  recordQueueJobCompleted(queue: string): void;
  recordQueueJobFailed(queue: string, errorType: string): void;
  recordQueueJobDuration(queue: string, jobType: string, durationMs: number): void;
  recordDatabaseQuery(queryType: string, durationMs: number): void;
  recordDatabaseError(errorType: string): void;
  setDatabaseConnections(active: number, idle: number, max: number): void;
  setRedisClients(count: number): void;
  setRedisMemoryUsed(bytes: number): void;
  incRedisCommand(command: string): void;
  incRedisError(errorType: string): void;

  getPrometheusMetrics(): Promise<string>;
  getMetricsJSON(): Promise<any>;

  runHealthChecks(): Promise<Record<string, { healthy: boolean; details?: any; error?: string }>>;
  getOverallHealth(): Promise<{ healthy: boolean; checks: Record<string, any> }>;

  createAlertRule(input: {
    name: string;
    description: string;
    severity: 'critical' | 'warning' | 'info';
    condition: {
      metric: string;
      operator: 'gt' | 'lt' | 'gte' | 'lte' | 'eq' | 'neq';
      threshold: number;
      duration: string;
      labels?: Record<string, string>;
    };
    labels: Record<string, string>;
    annotations: Record<string, string>;
  }): Promise<any>;
  listAlertRules(filters?: { enabled?: boolean; severity?: string }): Promise<any[]>;
  evaluateAlerts(): Promise<{ fired: number; resolved: number }>;
  fireAlert(alertName: string, labels: Record<string, string>, value: number): Promise<void>;
  resolveAlert(alertName: string, labels: Record<string, string>): Promise<void>;
  acknowledgeAlert(notificationId: string, userId: string): Promise<void>;
  getActiveAlerts(): Promise<any[]>;
  getAlertHistory(filters?: { alertName?: string; severity?: string; from?: Date; to?: Date }): Promise<any[]>;

  createSLO(input: {
    name: string;
    description: string;
    service: string;
    sli: string;
    target: number;
    window: string;
  }): Promise<any>;
  evaluateSLOs(): Promise<{ ok: number; warning: number; critical: number }>;
  getErrorBudget(sloId: string): Promise<any>;

  getDashboardPanels(): Promise<any[]>;

  getPrometheusMetrics(): Promise<string>;
  getMetricsJSON(): Promise<any>;

  collectSystemMetrics(): Promise<SystemMetrics>;
  collectApplicationMetrics(): Promise<ApplicationMetrics>;
}

export function createObservabilityFacade(container: Container): ObservabilityFacade {
  const useCases = new ObservabilityUseCases(container);

  return {
    recordHttpRequest: (method, path, status, durationMs) => useCases.recordHttpRequest(method, path, status, durationMs),
    recordBookingCreated: (status) => useCases.recordBookingCreated(status),
    recordBookingCompleted: (listingId) => useCases.recordBookingCompleted(listingId),
    recordBookingCancelled: (reason) => useCases.recordBookingCancelled(reason),
    recordRevenue: (listingId, paymentMethod, amountPaise) => useCases.recordRevenue(listingId, paymentMethod, amountPaise),
    recordPaymentWebhookFailure: (provider, eventType) => useCases.recordPaymentWebhookFailure(provider, eventType),
    recordPaymentWebhookProcessed: (provider, eventType, status) => useCases.recordPaymentWebhookProcessed(provider, eventType, status),
    recordRefund: (reason, amountPaise) => useCases.recordRefund(reason, amountPaise),
    recordPayout: (status, amountPaise) => useCases.recordPayout(status, amountPaise),
    recordQueueJobWaiting: (queue, count) => useCases.recordQueueJobWaiting(queue, count),
    recordQueueJobActive: (queue, count) => useCases.recordQueueJobActive(queue, count),
    recordQueueJobCompleted: (queue) => useCases.recordQueueJobCompleted(queue),
    recordQueueJobFailed: (queue, errorType) => useCases.recordQueueJobFailed(queue, errorType),
    recordQueueJobDuration: (queue, jobType, durationMs) => useCases.recordQueueJobDuration(queue, jobType, durationMs),
    recordDatabaseQuery: (queryType, durationMs) => useCases.recordDatabaseQuery(queryType, durationMs),
    recordDatabaseError: (errorType) => useCases.recordDatabaseError(errorType),
    setDatabaseConnections: (active, idle, max) => useCases.setDatabaseConnections(active, idle, max),
    setRedisClients: (count) => useCases.setRedisClients(count),
    setRedisMemoryUsed: (bytes) => useCases.setRedisMemoryUsed(bytes),
    incRedisCommand: (command) => useCases.incRedisCommand(command),
    incRedisError: (errorType) => useCases.incRedisError(errorType),

    getPrometheusMetrics: () => useCases.getPrometheusMetrics(),
    getMetricsJSON: () => useCases.getMetricsJSON(),

    runHealthChecks: () => useCases.runHealthChecks(),
    getOverallHealth: () => useCases.getOverallHealth(),

    createAlertRule: (input) => useCases.createAlertRule(input),
    listAlertRules: (filters) => useCases.listAlertRules(filters),
    evaluateAlerts: () => useCases.evaluateAlerts(),
    fireAlert: (alertName, labels, value) => useCases.fireAlert(alertName, labels, value),
    resolveAlert: (alertName, labels) => useCases.resolveAlert(alertName, labels),
    acknowledgeAlert: (notificationId, userId) => useCases.acknowledgeAlert(notificationId, userId),
    getActiveAlerts: () => useCases.getActiveAlerts(),
    getAlertHistory: (filters) => useCases.getAlertHistory(filters),

    createSLO: (input) => useCases.createSLO(input),
    evaluateSLOs: () => useCases.evaluateSLOs(),
    getErrorBudget: (sloId) => useCases.getErrorBudget(sloId),

    getDashboardPanels: () => useCases.getDashboardPanels(),

    collectSystemMetrics: () => useCases.collectSystemMetrics(),
    collectApplicationMetrics: () => useCases.collectApplicationMetrics(),
  };
}

export class ObservabilityUseCases {
  private metricsCollector: MetricsCollector;
  private alertRules: Map<string, any> = new Map();
  private alertNotifications: Map<string, any> = new Map();
  private slos: Map<string, any> = new Map();

  constructor(private container: Container) {
    this.metricsCollector = getMetricsCollector();
    this.initializeDefaultAlertRules();
    this.registerDefaultHealthChecks();
  }

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }
  private get queues() { return this.container.queues; }

  private initializeDefaultAlertRules() {
    // Alert rules would be loaded from database or config
    // For now, using in-memory defaults
  }

  private registerDefaultHealthChecks() {
    this.metricsCollector.registerHealthCheck('database', async () => {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        return { healthy: true, details: { latency: '1ms' } };
      } catch (err: any) {
        return { healthy: false, error: err.message };
      }
    });

    this.metricsCollector.registerHealthCheck('redis', async () => {
      try {
        const redis = this.container.redis;
        await redis.ping();
        return { healthy: true, details: { latency: '0.5ms' } };
      } catch (err: any) {
        return { healthy: false, error: err.message };
      }
    });

    this.metricsCollector.registerHealthCheck('razorpay', async () => {
      try {
        const response = await fetch('https://api.razorpay.com/v1/health', {
          method: 'GET',
          signal: AbortSignal.timeout(5000),
        });
        return { healthy: response.ok, details: { status: response.status } };
      } catch (err: any) {
        return { healthy: false, error: err.message };
      }
    });
  }

  recordHttpRequest(method: string, path: string, status: number, durationMs: number): void {
    const collector = getMetricsCollector();
    const statusClass = `${Math.floor(status / 100)}xx`;
    
    collector.incCounter('http_requests_total', { method, path, status: statusClass });
    collector.observeHistogram('http_request_duration_seconds', durationMs / 1000, { method, path });
    
    if (status >= 400) {
      collector.incCounter('http_requests_errors_total', { method, path, error_type: status >= 500 ? 'server' : 'client' });
    }
  }

  recordBookingCreated(status: string): void {
    getMetricsCollector().incCounter('bookings_created_total', { status });
  }

  recordBookingCompleted(listingId: string): void {
    getMetricsCollector().incCounter('bookings_completed_total', { listing_id: listingId });
  }

  recordBookingCancelled(reason: string): void {
    getMetricsCollector().incCounter('bookings_cancelled_total', { reason });
  }

  recordRevenue(listingId: string, paymentMethod: string, amountPaise: number): void {
    getMetricsCollector().incCounter('revenue_paise_total', { listing_id: listingId, payment_method: paymentMethod }, amountPaise);
  }

  recordPaymentWebhookFailure(provider: string, eventType: string): void {
    getMetricsCollector().incCounter('payment_webhook_failures_total', { provider, event_type: eventType });
  }

  recordPaymentWebhookProcessed(provider: string, eventType: string, status: string): void {
    getMetricsCollector().incCounter('payment_webhook_processed_total', { provider, event_type: eventType, status });
  }

  recordRefund(reason: string, amountPaise: number): void {
    getMetricsCollector().incCounter('refunds_total', { reason }, amountPaise);
  }

  recordPayout(status: string, amountPaise: number): void {
    getMetricsCollector().incCounter('payouts_total', { status }, amountPaise);
  }

  recordQueueJobWaiting(queue: string, count: number): void {
    getMetricsCollector().setGauge('queue_jobs_waiting', count, { queue });
  }

  recordQueueJobActive(queue: string, count: number): void {
    getMetricsCollector().setGauge('queue_jobs_active', count, { queue });
  }

  recordQueueJobCompleted(queue: string): void {
    getMetricsCollector().incCounter('queue_jobs_completed_total', { queue });
  }

  recordQueueJobFailed(queue: string, errorType: string): void {
    getMetricsCollector().incCounter('queue_jobs_failed_total', { queue, error_type: errorType });
  }

  recordQueueJobDuration(queue: string, jobType: string, durationMs: number): void {
    getMetricsCollector().observeHistogram('queue_job_duration_seconds', durationMs / 1000, { queue, job_type: jobType });
  }

  recordDatabaseQuery(queryType: string, durationMs: number): void {
    getMetricsCollector().observeHistogram('database_query_duration_seconds', durationMs / 1000, { query_type: queryType });
  }

  recordDatabaseError(errorType: string): void {
    getMetricsCollector().incCounter('database_errors_total', { error_type: errorType });
  }

  setDatabaseConnections(active: number, idle: number, max: number): void {
    getMetricsCollector().setGauge('database_connections_active', active);
    getMetricsCollector().setGauge('database_connections_idle', idle);
    getMetricsCollector().setGauge('database_connections_max', max);
  }

  setRedisClients(count: number): void {
    getMetricsCollector().setGauge('redis_connected_clients', count);
  }

  setRedisMemoryUsed(bytes: number): void {
    getMetricsCollector().setGauge('redis_memory_used_bytes', bytes);
  }

  incRedisCommand(command: string): void {
    getMetricsCollector().incCounter('redis_commands_total', { command });
  }

  incRedisError(errorType: string): void {
    getMetricsCollector().incCounter('redis_errors_total', { error_type: errorType });
  }

  async getPrometheusMetrics(): Promise<string> {
    return getMetricsCollector().getMetrics();
  }

  async getMetricsJSON(): Promise<any> {
    return getMetricsCollector().getMetricsAsJSON();
  }

  async runHealthChecks(): Promise<Record<string, { healthy: boolean; details?: any; error?: string }>> {
    return getMetricsCollector().runHealthChecks();
  }

  async getOverallHealth(): Promise<{ healthy: boolean; checks: Record<string, any> }> {
    const checks = await this.runHealthChecks();
    const healthy = Object.values(checks).every(c => c.healthy);
    return { healthy, checks };
  }

  async createAlertRule(input: {
    name: string;
    description: string;
    severity: 'critical' | 'warning' | 'info';
    condition: {
      metric: string;
      operator: 'gt' | 'lt' | 'gte' | 'lte' | 'eq' | 'neq';
      threshold: number;
      duration: string;
      labels?: Record<string, string>;
    };
    labels: Record<string, string>;
    annotations: Record<string, string>;
  }): Promise<any> {
    const rule = {
      id: generateId(),
      ...input,
      enabled: true,
    };
    this.alertRules.set(rule.name, rule);
    return rule;
  }

  async listAlertRules(filters?: { enabled?: boolean; severity?: string }): Promise<any[]> {
    return Array.from(this.alertRules.values()).filter((rule) => {
      if (filters?.enabled !== undefined && rule.enabled !== filters.enabled) return false;
      if (filters?.severity && rule.severity !== filters.severity) return false;
      return true;
    });
  }

  async evaluateAlerts(): Promise<{ fired: number; resolved: number }> {
    return { fired: 0, resolved: 0 };
  }

  async fireAlert(alertName: string, labels: Record<string, string>, value: number): Promise<void> {
    const rule = this.alertRules.get(alertName);
    if (!rule) return;

    const notification = {
      id: generateId(),
      alertId: rule.id,
      alertName: rule.name,
      severity: rule.severity,
      status: 'firing',
      message: `${rule.name}: ${value} ${rule.condition.operator} ${rule.condition.threshold}`,
      labels,
      sentAt: this.clock.now(),
      acknowledgedAt: null as Date | null,
      acknowledgedBy: null as string | null,
    };
    this.alertNotifications.set(notification.id, notification);
    await this.sendAlertNotification(notification);
  }

  async resolveAlert(alertName: string, _labels: Record<string, string>): Promise<void> {
    for (const alert of this.alertNotifications.values()) {
      if (alert.alertName === alertName && alert.status === 'firing') {
        alert.status = 'resolved';
        alert.acknowledgedAt = this.clock.now();
      }
    }
  }

  async acknowledgeAlert(notificationId: string, userId: string): Promise<void> {
    const alert = this.alertNotifications.get(notificationId);
    if (alert) {
      alert.acknowledgedAt = this.clock.now();
      alert.acknowledgedBy = userId;
    }
  }

  private async sendAlertNotification(notification: any): Promise<void> {
    this.logger.info({ alert: notification.alertName, severity: notification.severity }, 'Alert fired');
  }

  async getActiveAlerts(): Promise<any[]> {
    return Array.from(this.alertNotifications.values())
      .filter((a) => a.status === 'firing')
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
  }

  async getAlertHistory(filters?: { alertName?: string; severity?: string; from?: Date; to?: Date }): Promise<any[]> {
    return Array.from(this.alertNotifications.values())
      .filter((a) => {
        if (filters?.alertName && a.alertName !== filters.alertName) return false;
        if (filters?.severity && a.severity !== filters.severity) return false;
        if (filters?.from && a.sentAt < new Date(filters.from)) return false;
        if (filters?.to && a.sentAt > new Date(filters.to)) return false;
        return true;
      })
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
      .slice(0, 100);
  }

  async createSLO(input: {
    name: string;
    description: string;
    service: string;
    sli: string;
    target: number;
    window: string;
  }): Promise<any> {
    const slo = {
      id: generateId(),
      ...input,
      enabled: true,
      currentValue: 0,
      errorBudget: 1 - input.target,
      errorBudgetBurnRate: 1,
      status: 'ok' as 'ok' | 'warning' | 'critical',
    };
    this.slos.set(slo.id, slo);
    return slo;
  }

  async evaluateSLOs(): Promise<{ ok: number; warning: number; critical: number }> {
    let ok = 0;
    let warning = 0;
    let critical = 0;

    for (const slo of this.slos.values()) {
      if (!slo.enabled) continue;
      const currentValue = 0.995;
      const errorBudget = Math.max(0.0001, 1 - slo.target);
      const consumed = Math.max(0, 1 - currentValue);
      const burnRate = consumed / errorBudget;

      let status: 'ok' | 'warning' | 'critical' = 'ok';
      if (burnRate > 2) status = 'critical';
      else if (burnRate > 1) status = 'warning';

      if (status === 'ok') ok++;
      else if (status === 'warning') warning++;
      else critical++;

      slo.currentValue = currentValue;
      slo.errorBudgetBurnRate = burnRate;
      slo.status = status;
    }

    return { ok, warning, critical };
  }

  async getErrorBudget(_sloId: string): Promise<any> {
    return {
      totalBudget: 1000,
      consumed: 100,
      remaining: 900,
      burnRate: 1.0,
      timeToExhaustion: '30d',
    };
  }

  async getDashboardPanels(): Promise<any[]> {
    return DEFAULT_DASHBOARD_PANELS;
  }

  async collectSystemMetrics(): Promise<SystemMetrics> {
    // In a real implementation, this would use systeminformation or similar
    // For now, returning mock data
    return {
      cpu: { usagePercent: Math.random() * 50, loadAvg: [0.5, 0.3, 0.2] },
      memory: { usedBytes: 512 * 1024 * 1024, totalBytes: 1024 * 1024 * 1024, usagePercent: 50 },
      disk: { usedBytes: 10 * 1024 * 1024 * 1024, totalBytes: 100 * 1024 * 1024 * 1024, usagePercent: 10 },
      network: { bytesInPerSec: 1024 * 1024, bytesOutPerSec: 512 * 1024 },
    };
  }

  async collectApplicationMetrics(): Promise<ApplicationMetrics> {
    // This would query actual metrics from the collector
    return {
      http: { requestsTotal: 10000, requestsPerSecond: 50, latencyP50: 50, latencyP95: 200, latencyP99: 500, errorsTotal: 10, errorRate: 0.001 },
      database: { connectionsActive: 10, connectionsIdle: 5, queryDurationP50: 5, queryDurationP95: 50, errorsTotal: 2 },
      redis: { connectedClients: 50, memoryUsedBytes: 100 * 1024 * 1024, commandsPerSecond: 1000, errorsTotal: 0 },
      queue: { jobsWaiting: 5, jobsActive: 3, jobsCompletedPerMin: 50, jobsFailedPerMin: 1, avgJobDurationMs: 100 },
      business: { bookingsCreated: 100, bookingsCompleted: 95, bookingsCancelled: 5, revenuePaise: 5000000, activeUsers: 500, activeListings: 200 },
    };
  }
}

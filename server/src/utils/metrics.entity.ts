export interface Metric {
  id: string;
  name: string;
  type: 'counter' | 'gauge' | 'histogram' | 'summary';
  value: number;
  labels: Record<string, string>;
  timestamp: Date;
}

export interface MetricDefinition {
  name: string;
  type: 'counter' | 'gauge' | 'histogram' | 'summary';
  help: string;
  labelNames: string[];
  buckets?: number[];
}

export interface Alert {
  id: string;
  name: string;
  description: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'firing' | 'resolved' | 'silenced';
  condition: AlertCondition;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: Date;
  endsAt: Date | null;
  generatorURL: string;
}

export interface AlertCondition {
  metric: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte' | 'eq' | 'neq';
  threshold: number;
  duration: string; // e.g., '5m', '1h'
  labels?: Record<string, string>;
}

export interface AlertRule {
  id: string;
  name: string;
  description: string;
  severity: 'critical' | 'warning' | 'info';
  condition: AlertCondition;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AlertNotification {
  id: string;
  alertId: string;
  alertName: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'firing' | 'resolved';
  message: string;
  labels: Record<string, string>;
  sentAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedBy: string | null;
}

export interface HealthCheck {
  id: string;
  name: string;
  type: 'http' | 'tcp' | 'database' | 'redis' | 'custom';
  target: string;
  interval: string; // e.g., '30s', '1m'
  timeout: string; // e.g., '5s'
  threshold: number; // failures before unhealthy
  healthy: boolean;
  lastCheck: Date;
  lastSuccess: Date | null;
  lastFailure: Date | null;
  consecutiveFailures: number;
  metadata: Record<string, any>;
}

export interface HealthCheckResult {
  checkId: string;
  healthy: boolean;
  latencyMs: number;
  timestamp: Date;
  error?: string;
  details?: Record<string, any>;
}

export interface SystemMetrics {
  cpu: {
    usagePercent: number;
    loadAvg: [number, number, number];
  };
  memory: {
    usedBytes: number;
    totalBytes: number;
    usagePercent: number;
  };
  disk: {
    usedBytes: number;
    totalBytes: number;
    usagePercent: number;
  };
  network: {
    bytesInPerSec: number;
    bytesOutPerSec: number;
  };
  goroutines?: number;
  heapAllocBytes?: number;
  heapSysBytes?: number;
}

export interface ApplicationMetrics {
  http: {
    requestsTotal: number;
    requestsPerSecond: number;
    latencyP50: number;
    latencyP95: number;
    latencyP99: number;
    errorsTotal: number;
    errorRate: number;
  };
  database: {
    connectionsActive: number;
    connectionsIdle: number;
    queryDurationP50: number;
    queryDurationP95: number;
    errorsTotal: number;
  };
  redis: {
    connectedClients: number;
    memoryUsedBytes: number;
    commandsPerSecond: number;
    errorsTotal: number;
  };
  queue: {
    jobsWaiting: number;
    jobsActive: number;
    jobsCompletedPerMin: number;
    jobsFailedPerMin: number;
    avgJobDurationMs: number;
  };
  business: {
    bookingsCreated: number;
    bookingsCompleted: number;
    bookingsCancelled: number;
    revenuePaise: number;
    activeUsers: number;
    activeListings: number;
  };
}

export interface DashboardPanel {
  id: string;
  title: string;
  type: 'graph' | 'stat' | 'table' | 'heatmap' | 'logs';
  targets: MetricTarget[];
  timeRange: string;
  refreshInterval: string;
  gridPos: { x: number; y: number; w: number; h: number };
}

export interface MetricTarget {
  expr: string;
  legendFormat?: string;
  refId: string;
  interval?: string;
}

export interface LogEntry {
  id: string;
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';
  message: string;
  timestamp: Date;
  service: string;
  traceId?: string;
  spanId?: string;
  fields: Record<string, any>;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  operationName: string;
  serviceName: string;
  startTime: Date;
  endTime: Date;
  durationMs: number;
  tags: Record<string, string>;
  logs: Array<{ timestamp: Date; fields: Record<string, any> }>;
  status: 'ok' | 'error';
  error?: string;
}

export interface SLO {
  id: string;
  name: string;
  description: string;
  service: string;
  sli: string; // Service Level Indicator query
  target: number; // e.g., 0.999 for 99.9%
  window: string; // e.g., '30d'
  currentValue: number;
  errorBudget: number;
  errorBudgetBurnRate: number;
  status: 'ok' | 'warning' | 'critical';
}

export interface ErrorBudget {
  sloId: string;
  totalBudget: number;
  consumed: number;
  remaining: number;
  burnRate: number;
  timeToExhaustion: string | null; // e.g., '2h', '3d'
}

export const DEFAULT_ALERT_RULES: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'>[] = [
  {
    name: 'HighErrorRate',
    description: 'HTTP error rate exceeds 5% for 5 minutes',
    severity: 'critical',
    condition: {
      metric: 'http_requests_errors_total',
      operator: 'gt',
      threshold: 0.05,
      duration: '5m',
    },
    labels: { service: 'api' },
    annotations: {
      summary: 'High error rate detected',
      description: 'Error rate is above 5% for the last 5 minutes',
      runbook: 'https://runbooks.parkshare.app/high-error-rate',
    },
    enabled: true,
  },
  {
    name: 'HighLatency',
    description: 'P99 latency exceeds 2 seconds for 5 minutes',
    severity: 'warning',
    condition: {
      metric: 'http_request_duration_seconds_p99',
      operator: 'gt',
      threshold: 2,
      duration: '5m',
    },
    labels: { service: 'api' },
    annotations: {
      summary: 'High latency detected',
      description: 'P99 latency is above 2 seconds',
      runbook: 'https://runbooks.parkshare.app/high-latency',
    },
    enabled: true,
  },
  {
    name: 'DatabaseConnectionsHigh',
    description: 'Database connection pool usage exceeds 80%',
    severity: 'warning',
    condition: {
      metric: 'database_connections_active',
      operator: 'gt',
      threshold: 0.8,
      duration: '5m',
    },
    labels: { service: 'postgres' },
    annotations: {
      summary: 'Database connection pool nearly exhausted',
      description: 'More than 80% of database connections in use',
      runbook: 'https://runbooks.parkshare.app/db-connections-high',
    },
    enabled: true,
  },
  {
    name: 'QueueBacklog',
    description: 'Job queue backlog exceeds 1000 jobs',
    severity: 'warning',
    condition: {
      metric: 'queue_jobs_waiting',
      operator: 'gt',
      threshold: 1000,
      duration: '5m',
    },
    labels: { service: 'bullmq' },
    annotations: {
      summary: 'Job queue backlog building up',
      description: 'More than 1000 jobs waiting in queue',
      runbook: 'https://runbooks.parkshare.app/queue-backlog',
    },
    enabled: true,
  },
  {
    name: 'DiskSpaceLow',
    description: 'Disk space below 10%',
    severity: 'critical',
    condition: {
      metric: 'disk_usage_percent',
      operator: 'gt',
      threshold: 90,
      duration: '1m',
    },
    labels: { host: '*' },
    annotations: {
      summary: 'Disk space critically low',
      description: 'Less than 10% disk space remaining',
      runbook: 'https://runbooks.parkshare.app/disk-space-low',
    },
    enabled: true,
  },
  {
    name: 'PaymentWebhookFailures',
    description: 'Payment webhook failures spike',
    severity: 'critical',
    condition: {
      metric: 'payment_webhook_failures_total',
      operator: 'gt',
      threshold: 5,
      duration: '5m',
    },
    labels: { service: 'payments' },
    annotations: {
      summary: 'Payment webhook failures detected',
      description: 'More than 5 webhook failures in 5 minutes',
      runbook: 'https://runbooks.parkshare.app/webhook-failures',
    },
    enabled: true,
  },
  {
    name: 'BookingCreationFailures',
    description: 'Booking creation failure rate elevated',
    severity: 'warning',
    condition: {
      metric: 'booking_creation_failures_total',
      operator: 'gt',
      threshold: 10,
      duration: '5m',
    },
    labels: { service: 'booking' },
    annotations: {
      summary: 'Booking creation failures increased',
      description: 'More than 10 booking creation failures in 5 minutes',
      runbook: 'https://runbooks.parkshare.app/booking-failures',
    },
    enabled: true,
  },
];

export const DEFAULT_HEALTH_CHECKS: Omit<HealthCheck, 'id' | 'healthy' | 'lastCheck' | 'lastSuccess' | 'lastFailure' | 'consecutiveFailures'>[] = [
  {
    name: 'api',
    type: 'http',
    target: 'http://localhost:3000/health',
    interval: '30s',
    timeout: '5s',
    threshold: 3,
    metadata: { service: 'api' },
  },
  {
    name: 'database',
    type: 'database',
    target: 'postgresql://localhost:5432/parkshare',
    interval: '30s',
    timeout: '5s',
    threshold: 3,
    metadata: { service: 'postgres' },
  },
  {
    name: 'redis',
    type: 'redis',
    target: 'redis://localhost:6379',
    interval: '30s',
    timeout: '3s',
    threshold: 3,
    metadata: { service: 'redis' },
  },
  {
    name: 'razorpay',
    type: 'http',
    target: 'https://api.razorpay.com/v1/health',
    interval: '60s',
    timeout: '10s',
    threshold: 3,
    metadata: { service: 'razorpay' },
  },
];

export const DEFAULT_DASHBOARD_PANELS: DashboardPanel[] = [
  {
    id: 'request-rate',
    title: 'Request Rate',
    type: 'graph',
    targets: [
      { expr: 'rate(http_requests_total[5m])', legendFormat: '{{method}} {{path}}', refId: 'A' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 0, y: 0, w: 12, h: 8 },
  },
  {
    id: 'error-rate',
    title: 'Error Rate',
    type: 'graph',
    targets: [
      { expr: 'rate(http_requests_errors_total[5m])', legendFormat: '{{method}} {{path}}', refId: 'A' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 12, y: 0, w: 12, h: 8 },
  },
  {
    id: 'latency-p99',
    title: 'Latency P99',
    type: 'graph',
    targets: [
      { expr: 'histogram_quantile(0.99, rate(http_request_duration_seconds_bucket[5m]))', legendFormat: '{{le}}', refId: 'A' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 0, y: 8, w: 12, h: 8 },
  },
  {
    id: 'latency-p50',
    title: 'Latency P50',
    type: 'graph',
    targets: [
      { expr: 'histogram_quantile(0.50, rate(http_request_duration_seconds_bucket[5m]))', legendFormat: '{{le}}', refId: 'A' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 12, y: 8, w: 12, h: 8 },
  },
  {
    id: 'db-connections',
    title: 'Database Connections',
    type: 'graph',
    targets: [
      { expr: 'database_connections_active', legendFormat: 'Active', refId: 'A' },
      { expr: 'database_connections_idle', legendFormat: 'Idle', refId: 'B' },
      { expr: 'database_connections_max', legendFormat: 'Max', refId: 'C' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 0, y: 16, w: 12, h: 8 },
  },
  {
    id: 'queue-jobs',
    title: 'Queue Jobs',
    type: 'graph',
    targets: [
      { expr: 'queue_jobs_waiting', legendFormat: 'Waiting', refId: 'A' },
      { expr: 'queue_jobs_active', legendFormat: 'Active', refId: 'B' },
      { expr: 'queue_jobs_completed_per_min', legendFormat: 'Completed/min', refId: 'C' },
      { expr: 'queue_jobs_failed_per_min', legendFormat: 'Failed/min', refId: 'D' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 12, y: 16, w: 12, h: 8 },
  },
  {
    id: 'booking-rate',
    title: 'Booking Rate',
    type: 'graph',
    targets: [
      { expr: 'rate(bookings_created_total[5m])', legendFormat: 'Created', refId: 'A' },
      { expr: 'rate(bookings_completed_total[5m])', legendFormat: 'Completed', refId: 'B' },
      { expr: 'rate(bookings_cancelled_total[5m])', legendFormat: 'Cancelled', refId: 'C' },
    ],
    timeRange: '1h',
    refreshInterval: '10s',
    gridPos: { x: 0, y: 24, w: 12, h: 8 },
  },
  {
    id: 'revenue',
    title: 'Revenue (₹)',
    type: 'stat',
    targets: [
      { expr: 'sum(rate(revenue_paise_total[1h]))', legendFormat: 'Revenue/min', refId: 'A' },
    ],
    timeRange: '1h',
    refreshInterval: '30s',
    gridPos: { x: 12, y: 24, w: 12, h: 8 },
  },
];
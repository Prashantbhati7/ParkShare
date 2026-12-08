interface MetricSample {
  labels: Record<string, string>;
  value: number;
}

class BaseMetric {
  protected samples = new Map<string, MetricSample>();

  constructor(
    public readonly name: string,
    public readonly help: string,
    public readonly type: 'counter' | 'gauge' | 'histogram' | 'summary',
    public readonly labelNames: string[] = []
  ) {}

  protected keyFor(labels: Record<string, string> = {}): string {
    return this.labelNames.map((n) => `${n}=${labels[n] ?? ''}`).join(',');
  }

  getSamples(): MetricSample[] {
    return Array.from(this.samples.values());
  }
}

export class Counter extends BaseMetric {
  constructor(opts: { name: string; help: string; labelNames?: string[]; registers?: Registry[] }) {
    super(opts.name, opts.help, 'counter', opts.labelNames);
    opts.registers?.forEach((r) => r.registerMetric(this));
  }

  inc(labels: Record<string, string> | number = {}, value = 1): void {
    const actualLabels = typeof labels === 'number' ? {} : labels;
    const actualValue = typeof labels === 'number' ? labels : value;
    const key = this.keyFor(actualLabels);
    const existing = this.samples.get(key);
    this.samples.set(key, {
      labels: actualLabels,
      value: (existing?.value ?? 0) + actualValue,
    });
  }
}

export class Gauge extends BaseMetric {
  constructor(opts: { name: string; help: string; labelNames?: string[]; registers?: Registry[] }) {
    super(opts.name, opts.help, 'gauge', opts.labelNames);
    opts.registers?.forEach((r) => r.registerMetric(this));
  }

  set(labels: Record<string, string> | number, value?: number): void {
    const actualLabels = typeof labels === 'number' ? {} : labels;
    const actualValue = typeof labels === 'number' ? labels : (value ?? 0);
    this.samples.set(this.keyFor(actualLabels), { labels: actualLabels, value: actualValue });
  }

  inc(labels: Record<string, string> = {}, value = 1): void {
    const key = this.keyFor(labels);
    const existing = this.samples.get(key);
    this.samples.set(key, { labels, value: (existing?.value ?? 0) + value });
  }

  dec(labels: Record<string, string> = {}, value = 1): void {
    this.inc(labels, -value);
  }
}

export class Histogram extends BaseMetric {
  private buckets: number[];

  constructor(opts: {
    name: string;
    help: string;
    labelNames?: string[];
    buckets?: number[];
    registers?: Registry[];
  }) {
    super(opts.name, opts.help, 'histogram', opts.labelNames);
    this.buckets = opts.buckets || [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
    opts.registers?.forEach((r) => r.registerMetric(this));
  }

  observe(labels: Record<string, string> | number, value?: number): void {
    const actualLabels = typeof labels === 'number' ? {} : labels;
    const actualValue = typeof labels === 'number' ? labels : (value ?? 0);
    const key = this.keyFor(actualLabels);
    const existing = this.samples.get(key);
    this.samples.set(key, { labels: actualLabels, value: (existing?.value ?? 0) + actualValue });
  }

  startTimer(labels: Record<string, string> = {}): () => void {
    const start = Date.now();
    return () => {
      this.observe(labels, (Date.now() - start) / 1000);
    };
  }

  getBuckets(): number[] {
    return this.buckets;
  }
}

export class Summary extends BaseMetric {
  constructor(opts: {
    name: string;
    help: string;
    labelNames?: string[];
    percentiles?: number[];
    registers?: Registry[];
  }) {
    super(opts.name, opts.help, 'summary', opts.labelNames);
    opts.registers?.forEach((r) => r.registerMetric(this));
  }
}

export class Registry {
  private registeredMetrics: BaseMetric[] = [];

  registerMetric(metric: BaseMetric): void {
    this.registeredMetrics.push(metric);
  }

  async metrics(): Promise<string> {
    const lines: string[] = [];
    for (const metric of this.registeredMetrics) {
      lines.push(`# HELP ${metric.name} ${metric.help}`);
      lines.push(`# TYPE ${metric.name} ${metric.type}`);
      for (const sample of metric.getSamples()) {
        const labelEntries = Object.entries(sample.labels);
        const labelStr =
          labelEntries.length > 0
            ? `{${labelEntries.map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`).join(',')}}`
            : '';
        lines.push(`${metric.name}${labelStr} ${sample.value}`);
      }
    }
    return lines.join('\n') + '\n';
  }

  async getMetricsAsJSON(): Promise<any[]> {
    return this.registeredMetrics.map((m) => ({
      name: m.name,
      help: m.help,
      type: m.type,
      values: m.getSamples().map((s) => ({ labels: s.labels, value: s.value })),
    }));
  }
}

export class MetricsCollector {
  private registry: Registry;
  private metrics: Map<string, Counter | Gauge | Histogram | Summary> = new Map();
  private healthChecks: Map<string, () => Promise<{ healthy: boolean; details?: any }>> = new Map();

  constructor() {
    this.registry = new Registry();
    this.initializeDefaultMetrics();
  }

  private initializeDefaultMetrics() {
    this.createCounter('http_requests_total', 'Total HTTP requests', ['method', 'path', 'status']);
    this.createCounter('http_requests_errors_total', 'Total HTTP error requests', ['method', 'path', 'error_type']);
    this.createHistogram('http_request_duration_seconds', 'HTTP request duration in seconds', ['method', 'path'], [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]);

    this.createGauge('database_connections_active', 'Active database connections');
    this.createGauge('database_connections_idle', 'Idle database connections');
    this.createGauge('database_connections_max', 'Max database connections');
    this.createHistogram('database_query_duration_seconds', 'Database query duration in seconds', ['query_type'], [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]);
    this.createCounter('database_errors_total', 'Total database errors', ['error_type']);

    this.createGauge('redis_connected_clients', 'Connected Redis clients');
    this.createGauge('redis_memory_used_bytes', 'Redis memory used in bytes');
    this.createCounter('redis_commands_total', 'Total Redis commands', ['command']);
    this.createCounter('redis_errors_total', 'Total Redis errors', ['error_type']);

    this.createGauge('queue_jobs_waiting', 'Jobs waiting in queue', ['queue']);
    this.createGauge('queue_jobs_active', 'Active jobs', ['queue']);
    this.createCounter('queue_jobs_completed_total', 'Completed jobs', ['queue']);
    this.createCounter('queue_jobs_failed_total', 'Failed jobs', ['queue', 'error_type']);
    this.createHistogram('queue_job_duration_seconds', 'Job duration in seconds', ['queue', 'job_type'], [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60]);

    this.createCounter('bookings_created_total', 'Total bookings created', ['status']);
    this.createCounter('bookings_completed_total', 'Total bookings completed', ['listing_id']);
    this.createCounter('bookings_cancelled_total', 'Total bookings cancelled', ['reason']);
    this.createCounter('revenue_paise_total', 'Total revenue in paise', ['listing_id', 'payment_method']);
    this.createGauge('active_users', 'Active users');
    this.createGauge('active_listings', 'Active listings');

    this.createCounter('payment_webhook_failures_total', 'Payment webhook failures', ['provider', 'event_type']);
    this.createCounter('payment_webhook_processed_total', 'Payment webhooks processed', ['provider', 'event_type', 'status']);
    this.createCounter('refunds_total', 'Total refunds', ['reason']);
    this.createCounter('payouts_total', 'Total payouts', ['status']);

    this.createGauge('process_cpu_usage_percent', 'Process CPU usage percent');
    this.createGauge('process_memory_usage_bytes', 'Process memory usage in bytes');
    this.createGauge('process_memory_total_bytes', 'Process total memory in bytes');
    this.createGauge('disk_usage_percent', 'Disk usage percent', ['mount_point']);
    this.createGauge('network_bytes_in_per_sec', 'Network bytes in per second');
    this.createGauge('network_bytes_out_per_sec', 'Network bytes out per second');
  }

  createCounter(name: string, help: string, labelNames: string[] = []): Counter {
    const counter = new Counter({ name, help, labelNames, registers: [this.registry] });
    this.metrics.set(name, counter);
    return counter;
  }

  createGauge(name: string, help: string, labelNames: string[] = []): Gauge {
    const gauge = new Gauge({ name, help, labelNames, registers: [this.registry] });
    this.metrics.set(name, gauge);
    return gauge;
  }

  createHistogram(name: string, help: string, labelNames: string[] = [], buckets?: number[]): Histogram {
    const histogram = new Histogram({
      name,
      help,
      labelNames,
      buckets: buckets || [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });
    this.metrics.set(name, histogram);
    return histogram;
  }

  createSummary(name: string, help: string, labelNames: string[] = [], percentiles: number[] = [0.5, 0.9, 0.95, 0.99]): Summary {
    const summary = new Summary({ name, help, labelNames, percentiles, registers: [this.registry] });
    this.metrics.set(name, summary);
    return summary;
  }

  incCounter(name: string, labels: Record<string, string> = {}, value = 1): void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Counter) {
      metric.inc(labels, value);
    }
  }

  setGauge(name: string, value: number, labels: Record<string, string> = {}): void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Gauge) {
      metric.set(labels, value);
    }
  }

  incGauge(name: string, labels: Record<string, string> = {}, value = 1): void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Gauge) {
      metric.inc(labels, value);
    }
  }

  decGauge(name: string, labels: Record<string, string> = {}, value = 1): void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Gauge) {
      metric.dec(labels, value);
    }
  }

  observeHistogram(name: string, value: number, labels: Record<string, string> = {}): void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Histogram) {
      metric.observe(labels, value);
    }
  }

  startTimer(name: string, labels: Record<string, string> = {}): () => void {
    const metric = this.metrics.get(name);
    if (metric && metric instanceof Histogram) {
      return metric.startTimer(labels);
    }
    return () => {};
  }

  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  async getMetricsAsJSON(): Promise<any> {
    return this.registry.getMetricsAsJSON();
  }

  getRegistry(): Registry {
    return this.registry;
  }

  registerHealthCheck(name: string, check: () => Promise<{ healthy: boolean; details?: any }>): void {
    this.healthChecks.set(name, check);
  }

  async runHealthChecks(): Promise<Record<string, { healthy: boolean; details?: any; error?: string }>> {
    const results: Record<string, { healthy: boolean; details?: any; error?: string }> = {};
    for (const [name, check] of this.healthChecks) {
      try {
        const result = await check();
        results[name] = { healthy: result.healthy, details: result.details };
      } catch (err: any) {
        results[name] = { healthy: false, error: err.message };
      }
    }
    return results;
  }

  async calculateSLO(_sloName: string, _sliQuery: string, _target: number, _window: string): Promise<{ currentValue: number; errorBudget: number; burnRate: number; status: 'ok' | 'warning' | 'critical' }> {
    return {
      currentValue: 0.999,
      errorBudget: 0.001,
      burnRate: 1.0,
      status: 'ok',
    };
  }

  async getErrorBudget(_sloId: string): Promise<{ totalBudget: number; consumed: number; remaining: number; burnRate: number; timeToExhaustion: string | null }> {
    return {
      totalBudget: 1000,
      consumed: 100,
      remaining: 900,
      burnRate: 1.0,
      timeToExhaustion: '30d',
    };
  }
}

let metricsCollectorInstance: MetricsCollector | null = null;

export function getMetricsCollector(): MetricsCollector {
  if (!metricsCollectorInstance) {
    metricsCollectorInstance = new MetricsCollector();
  }
  return metricsCollectorInstance;
}

export function resetMetricsCollector(): void {
  metricsCollectorInstance = null;
}

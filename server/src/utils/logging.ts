import pino, { Logger, LoggerOptions } from 'pino';

const pinoLogger = (pino as any).default || pino;

const createLogger = (options?: LoggerOptions): Logger => {
  return pinoLogger({
    level: process.env['LOG_LEVEL'] || 'info',
    ...options,
  });
};

export class PinoLogger {
  private logger: Logger;

  constructor(options?: LoggerOptions) {
    this.logger = createLogger(options);
  }

  get child(): Logger['child'] {
    return this.logger.child.bind(this.logger);
  }

  trace = (obj?: any, msg?: string, ...args: any[]) => this.logger.trace(obj, msg, ...args);
  debug = (obj?: any, msg?: string, ...args: any[]) => this.logger.debug(obj, msg, ...args);
  info = (obj?: any, msg?: string, ...args: any[]) => this.logger.info(obj, msg, ...args);
  warn = (obj?: any, msg?: string, ...args: any[]) => this.logger.warn(obj, msg, ...args);
  error = (obj?: any, msg?: string, ...args: any[]) => this.logger.error(obj, msg, ...args);
  fatal = (obj?: any, msg?: string, ...args: any[]) => this.logger.fatal(obj, msg, ...args);
}
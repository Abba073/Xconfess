import { Injectable, Logger } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

@Injectable()
export class ShutdownCoordinator {
  private readonly logger = new Logger(ShutdownCoordinator.name);
  private shuttingDown = false;
  private inFlightRequests = 0;
  private readonly drainWaiters = new Set<(drained: boolean) => void>();

  get isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  get activeRequestCount(): number {
    return this.inFlightRequests;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  beginRequest(): boolean {
    if (this.shuttingDown) return false;
    this.inFlightRequests += 1;
    return true;
  }

  endRequest(): void {
    if (this.inFlightRequests === 0) {
      throw new Error('Cannot complete an HTTP request that was not tracked.');
    }

    this.inFlightRequests -= 1;
    if (this.inFlightRequests === 0) {
      for (const resolve of this.drainWaiters) resolve(true);
      this.drainWaiters.clear();
    }
  }

  waitForDrain(timeoutMs: number): Promise<boolean> {
    if (this.inFlightRequests === 0) return Promise.resolve(true);

    return new Promise((resolve) => {
      let timer: NodeJS.Timeout;
      const finish = (drained: boolean) => {
        clearTimeout(timer);
        this.drainWaiters.delete(finish);
        resolve(drained);
      };

      timer = setTimeout(() => {
        this.logger.error(
          `HTTP drain timed out with ${this.inFlightRequests} request(s) still active.`,
        );
        finish(false);
      }, timeoutMs);

      this.drainWaiters.add(finish);
    });
  }
}

export function createRequestDrainMiddleware(
  coordinator: ShutdownCoordinator,
) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (!coordinator.beginRequest()) {
      res.setHeader('Connection', 'close');
      res.setHeader('Retry-After', '1');
      res.status(503).json({
        statusCode: 503,
        message: 'Server is shutting down',
      });
      return;
    }

    let completed = false;
    const complete = () => {
      if (completed) return;
      completed = true;
      coordinator.endRequest();
    };

    res.once('finish', complete);
    res.once('close', complete);
    next();
  };
}

import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import {
  createRequestDrainMiddleware,
  ShutdownCoordinator,
} from './shutdown-coordinator';

class FakeResponse extends EventEmitter {
  statusCode?: number;
  headers = new Map<string, string>();
  body?: unknown;

  setHeader(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): this {
    this.body = body;
    return this;
  }
}

const request = {} as Request;

describe('ShutdownCoordinator', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects new HTTP requests after shutdown begins', () => {
    const coordinator = new ShutdownCoordinator();
    const middleware = createRequestDrainMiddleware(coordinator);
    const response = new FakeResponse() as unknown as Response;
    const next = jest.fn();

    coordinator.beginShutdown();
    middleware(request, response, next);

    expect(next).not.toHaveBeenCalled();
    expect((response as unknown as FakeResponse).statusCode).toBe(503);
    expect(coordinator.activeRequestCount).toBe(0);
  });

  it('drains tracked requests when their responses finish', async () => {
    const coordinator = new ShutdownCoordinator();
    const middleware = createRequestDrainMiddleware(coordinator);
    const response = new FakeResponse() as unknown as Response;

    middleware(request, response, jest.fn());
    coordinator.beginShutdown();

    const drained = coordinator.waitForDrain(100);
    (response as unknown as FakeResponse).emit('finish');

    await expect(drained).resolves.toBe(true);
    expect(coordinator.activeRequestCount).toBe(0);
  });

  it('bounds the drain wait and reports unfinished requests', async () => {
    const coordinator = new ShutdownCoordinator();
    const logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const middleware = createRequestDrainMiddleware(coordinator);

    middleware(
      request,
      new FakeResponse() as unknown as Response,
      jest.fn(),
    );
    coordinator.beginShutdown();

    await expect(coordinator.waitForDrain(1)).resolves.toBe(false);
    expect(coordinator.activeRequestCount).toBe(1);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('HTTP drain timed out'),
    );
  });

  it('counts a response completion only once across finish and close', () => {
    const coordinator = new ShutdownCoordinator();
    const response = new FakeResponse() as unknown as Response;

    createRequestDrainMiddleware(coordinator)(request, response, jest.fn());
    (response as unknown as FakeResponse).emit('finish');
    (response as unknown as FakeResponse).emit('close');

    expect(coordinator.activeRequestCount).toBe(0);
  });
});

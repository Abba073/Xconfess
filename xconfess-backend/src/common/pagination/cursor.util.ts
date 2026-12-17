import { createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException } from '@nestjs/common';

export interface CursorObject {
  id: string | number;
  [key: string]: unknown;
}

const MAX_CURSOR_LENGTH = 2048;

function getSigningSecret(): string {
  const secret = process.env.APP_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Cursor signing requires APP_SECRET or JWT_SECRET.');
  }
  return secret;
}

function sign(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(payload).digest();
}

/**
 * Encodes a cursor object as a base64url payload with an HMAC signature.
 */
export function encodeCursor(cursorObj: CursorObject): string {
  const payload = Buffer.from(JSON.stringify(cursorObj)).toString('base64url');
  const signature = sign(payload, getSigningSecret()).toString('base64url');
  return `${payload}.${signature}`;
}

/**
 * Decodes and verifies a signed cursor. Invalid cursors are rejected rather
 * than silently restarting pagination from the first page.
 */
export function decodeCursor<T extends CursorObject>(
  cursor?: string,
): T | undefined {
  if (!cursor) return undefined;
  if (cursor.length > MAX_CURSOR_LENGTH) {
    throw new BadRequestException('Pagination cursor is too long.');
  }

  const separator = cursor.indexOf('.');
  if (separator <= 0 || separator !== cursor.lastIndexOf('.')) {
    throw new BadRequestException('Invalid pagination cursor.');
  }

  const payload = cursor.slice(0, separator);
  const encodedSignature = cursor.slice(separator + 1);
  try {
    const signature = Buffer.from(encodedSignature, 'base64url');
    const expectedSignature = sign(payload, getSigningSecret());
    if (
      signature.length !== expectedSignature.length ||
      !timingSafeEqual(signature, expectedSignature)
    ) {
      throw new BadRequestException('Invalid pagination cursor signature.');
    }

    const json = Buffer.from(payload, 'base64url').toString('utf8');
    if (Buffer.from(json).toString('base64url') !== payload) {
      throw new BadRequestException('Invalid pagination cursor encoding.');
    }

    const parsed: unknown = JSON.parse(json);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !('id' in parsed) ||
      (typeof parsed.id !== 'string' && typeof parsed.id !== 'number')
    ) {
      throw new BadRequestException('Invalid pagination cursor payload.');
    }
    return parsed as T;
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('Invalid pagination cursor.');
  }
}

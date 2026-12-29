import { Response } from 'express';

export type SharingSessionStreamEvent =
  | { type: 'shared_session_upserted'; session: object }
  | { type: 'shared_session_removed'; sessionId: string }
  | { type: 'owner_sessions_changed' };

const HEARTBEAT_INTERVAL_MS = 30_000;
const ownerSubscribers = new Set<Response>();

function writeSseChunk(res: Response, chunk: string): boolean {
  if (res.writableEnded || res.destroyed) {
    ownerSubscribers.delete(res);
    return false;
  }
  try {
    res.write(chunk);
    return true;
  } catch {
    ownerSubscribers.delete(res);
    return false;
  }
}

export function addOwnerSessionSubscriber(res: Response): () => void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  ownerSubscribers.add(res);
  writeSseChunk(res, `event: connected\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);

  const heartbeat = setInterval(() => {
    writeSseChunk(res, ': ping\n\n');
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  const cleanup = () => {
    clearInterval(heartbeat);
    ownerSubscribers.delete(res);
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
  return cleanup;
}

export function emitSharingSessionEvent(event: SharingSessionStreamEvent): void {
  if (ownerSubscribers.size === 0) return;
  const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of Array.from(ownerSubscribers)) {
    writeSseChunk(res, payload);
  }
}

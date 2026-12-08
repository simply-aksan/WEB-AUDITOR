import { EventEmitter } from 'node:events';
import type { AuditProgressEvent } from '../../../shared/types.js';

class ProgressBus {
  private emitter = new EventEmitter();
  private history = new Map<string, AuditProgressEvent[]>();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit(event: AuditProgressEvent): void {
    const list = this.history.get(event.runId) ?? [];
    list.push(event);
    if (list.length > 200) list.shift();
    this.history.set(event.runId, list);
    this.emitter.emit(event.runId, event);

    if (event.type === 'complete' || event.type === 'error') {
      // Keep recent history briefly for late SSE subscribers, then clean up
      setTimeout(() => {
        this.history.delete(event.runId);
      }, 5 * 60 * 1000).unref();
    }
  }

  getHistory(runId: string): AuditProgressEvent[] {
    return this.history.get(runId) ?? [];
  }

  subscribe(runId: string, listener: (event: AuditProgressEvent) => void): () => void {
    this.emitter.on(runId, listener);
    return () => {
      this.emitter.off(runId, listener);
    };
  }
}

export const progressBus = new ProgressBus();

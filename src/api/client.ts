import type {
  CreateJobRequest,
  EngineEvent,
  EngineSettings,
  ExportResponse,
  Health,
  Job,
  ModelInfo,
  OutputFormat,
  Preset,
  SystemInfo,
} from './types';

export type EventHandler = (event: EngineEvent) => void;
export type ConnectionHandler = (state: 'open' | 'reconnecting' | 'closed') => void;

/** Everything the UI may ask of the engine. The UI never imports model logic. */
export interface EngineClient {
  readonly kind: 'http' | 'mock';
  health(): Promise<Health>;
  system(): Promise<SystemInfo>;
  presets(): Promise<Preset[]>;
  models(): Promise<ModelInfo[]>;
  downloadModel(id: string): Promise<void>;
  deleteModel(id: string): Promise<void>;
  createJob(body: CreateJobRequest): Promise<{ job_id: string }>;
  jobs(): Promise<Job[]>;
  job(id: string): Promise<Job>;
  cancelJob(id: string): Promise<void>;
  deleteJob(id: string, deleteOutputs?: boolean): Promise<void>;
  /** Re-encode a finished job's stems next to the originals (POST /jobs/{id}/export). */
  exportJob(id: string, format: OutputFormat): Promise<ExportResponse>;
  settings(): Promise<EngineSettings>;
  updateSettings(body: Partial<EngineSettings>): Promise<EngineSettings>;
  /** Subscribe to the event stream; returns an unsubscribe function. */
  subscribe(onEvent: EventHandler, onConnection?: ConnectionHandler): () => void;
}

export class EngineHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** FastAPI errors are `{"detail": "..."}` (or a list for validation errors); show the words. */
function errorText(body: string, status: number): string {
  try {
    const { detail } = JSON.parse(body) as { detail?: unknown };
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as { msg?: string; loc?: unknown[] };
      return [first.loc?.slice(1).join('.'), first.msg].filter(Boolean).join(': ');
    }
  } catch {
    // not JSON
  }
  return body || `HTTP ${status}`;
}

/** Talks to the bundled Python engine on 127.0.0.1 with the per-launch bearer token. */
export class HttpEngineClient implements EngineClient {
  readonly kind = 'http' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new EngineHttpError(res.status, errorText(await res.text(), res.status));
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  health = () => this.request<Health>('GET', '/health');
  system = () => this.request<SystemInfo>('GET', '/system');
  presets = () => this.request<Preset[]>('GET', '/presets');
  models = () => this.request<ModelInfo[]>('GET', '/models');
  downloadModel = (id: string) => this.request<void>('POST', `/models/${encodeURIComponent(id)}/download`);
  deleteModel = (id: string) => this.request<void>('DELETE', `/models/${encodeURIComponent(id)}`);
  createJob = (body: CreateJobRequest) => this.request<{ job_id: string }>('POST', '/jobs', body);
  jobs = () => this.request<Job[]>('GET', '/jobs');
  job = (id: string) => this.request<Job>('GET', `/jobs/${encodeURIComponent(id)}`);
  cancelJob = (id: string) => this.request<void>('POST', `/jobs/${encodeURIComponent(id)}/cancel`);
  deleteJob = (id: string, deleteOutputs = false) =>
    this.request<void>('DELETE', `/jobs/${encodeURIComponent(id)}?delete_outputs=${deleteOutputs}`);
  exportJob = (id: string, format: OutputFormat) =>
    this.request<ExportResponse>('POST', `/jobs/${encodeURIComponent(id)}/export`, { format });
  settings = () => this.request<EngineSettings>('GET', '/settings');
  updateSettings = (body: Partial<EngineSettings>) => this.request<EngineSettings>('PUT', '/settings', body);

  /** One WebSocket, reconnecting with capped exponential backoff. */
  subscribe(onEvent: EventHandler, onConnection?: ConnectionHandler): () => void {
    let socket: WebSocket | null = null;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const connect = () => {
      const url = `${this.baseUrl.replace(/^http/, 'ws')}/events?token=${encodeURIComponent(this.token)}`;
      socket = new WebSocket(url);
      socket.onopen = () => {
        attempt = 0;
        onConnection?.('open');
      };
      socket.onmessage = (msg) => {
        try {
          onEvent(JSON.parse(String(msg.data)) as EngineEvent);
        } catch {
          // A malformed frame is dropped; the next poll of /jobs resynchronises state.
        }
      };
      socket.onclose = () => {
        if (stopped) return;
        onConnection?.('reconnecting');
        const delay = Math.min(10_000, 250 * 2 ** attempt++);
        timer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
      onConnection?.('closed');
    };
  }
}

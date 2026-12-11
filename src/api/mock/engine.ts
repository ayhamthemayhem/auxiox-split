import type { ConnectionHandler, EngineClient, EventHandler } from '../client';
import type {
  CreateJobRequest,
  EngineEvent,
  EngineSettings,
  Job,
  JobOutput,
  ModelInfo,
  OutputFormat,
  Preset,
  SystemInfo,
} from '../types';
import {
  DEFAULT_OUTPUT_DIR,
  MOCK_MODELS,
  MOCK_PRESETS,
  MOCK_SYSTEMS,
  type HardwareProfile,
} from './catalog';

/**
 * An in-browser stand-in for the Python engine. Same contract, simulated work:
 * a single worker queue, staged progress with ETA, cancellation checked every
 * 100 ms, model downloads, and the OOM failure path. State persists in
 * localStorage so the queue survives reloads, as the real engine's does.
 */

const STORE_KEY = 'auxiox-split.mock.v1';
const TICK_MS = 100;

interface Persisted {
  settings: EngineSettings;
  installed: string[];
  jobs: Job[];
}

interface Stage {
  label: string;
  seconds: number;
}

export interface MockOptions {
  profile: HardwareProfile;
  /** Multiplies simulated durations; <1 is faster. */
  timeScale: number;
  /** Seed a populated session (finished, running, queued and failed jobs). */
  demo: boolean;
  /** Start in the crashed state to exercise the Error pill. */
  startCrashed: boolean;
  /** Simulated cold-start time in ms (the real engine takes seconds on first launch). */
  bootMs: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function trackNameFromPath(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/\.[^.]+$/, '');
}

const EXT: Record<OutputFormat, string> = { wav16: 'wav', wav24: 'wav', flac: 'flac', mp3_320: 'mp3' };
const BYTES_PER_SECOND: Record<OutputFormat, (sr: number) => number> = {
  wav16: (sr) => sr * 2 * 2,
  wav24: (sr) => sr * 3 * 2,
  flac: (sr) => sr * 3 * 2 * 0.58,
  mp3_320: () => 40_000,
};

function outputsFor(job: Pick<Job, 'track_name' | 'output_dir' | 'format' | 'preset_id'>, duration: number, sr: number): JobOutput[] {
  const preset = MOCK_PRESETS.find((p) => p.id === job.preset_id) ?? MOCK_PRESETS[0];
  const folder = `${job.output_dir}/${job.track_name}`;
  return preset.stems.map((stem) => ({
    stem,
    path: `${folder}/${job.track_name} - ${stem}.${EXT[job.format]}`,
    size_bytes: Math.round(duration * BYTES_PER_SECOND[job.format](sr) * (0.92 + (hash(stem) % 9) / 100)),
  }));
}

export class MockEngine implements EngineClient {
  readonly kind = 'mock' as const;

  private state: Persisted;
  private listeners = new Set<EventHandler>();
  private connListeners = new Set<ConnectionHandler>();
  private cancelled = new Set<string>();
  private downloading = new Set<string>();
  private ready = false;
  private crashed = false;
  private working = false;
  private readonly sys: SystemInfo;

  constructor(private readonly opts: MockOptions) {
    this.sys = MOCK_SYSTEMS[opts.profile];
    this.state = this.load();
    // A job that was mid-flight when the window closed goes back to the queue.
    for (const job of this.state.jobs) {
      if (job.status === 'running' || job.status === 'downloading_models') {
        job.status = 'queued';
        job.progress = null;
      }
    }
    this.crashed = opts.startCrashed;
    if (!this.crashed) void this.boot();
  }

  // ── lifecycle (the Tauri shell owns this for the real engine) ─────────────

  private async boot() {
    this.ready = false;
    await sleep(this.opts.bootMs);
    this.ready = true;
    this.crashed = false;
    this.connListeners.forEach((l) => l('open'));
    this.emit({ type: 'log', level: 'info', message: `Auxiox Split engine ${this.sys.engine_version} ready on ${this.sys.chosen_device}` });
    void this.work();
  }

  get isCrashed() {
    return this.crashed;
  }

  /** Simulate the engine process dying (used by dev tooling and tests). */
  crash() {
    this.crashed = true;
    this.ready = false;
    this.connListeners.forEach((l) => l('reconnecting'));
  }

  restart(): Promise<void> {
    this.crashed = false;
    return this.boot();
  }

  // ── persistence ───────────────────────────────────────────────────────────

  private load(): Persisted {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Persisted & { profile?: string };
        if (parsed.profile === this.opts.profile && !this.opts.demo) return parsed;
      }
    } catch {
      /* fall through to a fresh install */
    }
    return this.opts.demo ? this.demoState() : this.freshState();
  }

  private save() {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...this.state, profile: this.opts.profile }));
  }

  private freshState(): Persisted {
    return {
      settings: {
        output_dir: DEFAULT_OUTPUT_DIR[this.opts.profile],
        default_preset: this.opts.profile === 'cpu' ? 'classic-4' : 'ultimate',
        format: 'wav24',
        device: 'auto',
        overlap: 4,
      },
      installed: [],
      jobs: [],
    };
  }

  private demoState(): Persisted {
    const base = this.freshState();
    base.installed = ['bs-roformer-viperx', 'melband-roformer-big-beta4', 'bs-roformer-sw', 'htdemucs-ft'];
    const now = Date.now();
    const mk = (name: string, preset: string, status: Job['status'], minutesAgo: number, extra: Partial<Job> = {}): Job => {
      const job: Job = {
        id: `demo-${hash(name).toString(36)}`,
        input_path: `~/Music/Promos/${name}.flac`,
        track_name: name,
        preset_id: preset,
        output_dir: base.settings.output_dir,
        format: 'wav24',
        overlap: 4,
        device: 'auto',
        tta: false,
        status,
        progress: null,
        error: null,
        outputs: [],
        output_folder: null,
        duration_s: 150 + (hash(name) % 140),
        sample_rate: 44100,
        created_at: new Date(now - minutesAgo * 60_000).toISOString(),
        finished_at: null,
        ...extra,
      };
      if (status === 'done') {
        job.outputs = outputsFor(job, job.duration_s!, 44100);
        job.output_folder = `${job.output_dir}/${job.track_name}`;
        job.finished_at = new Date(now - (minutesAgo - 4) * 60_000).toISOString();
      }
      return job;
    };
    base.jobs = [
      mk('Paper Satellites (Dub)', 'vocals', 'done', 52),
      mk('Low Tide (Original Mix)', 'ultimate', 'done', 21),
      mk('Undertow (Live)', 'ultimate', 'failed', 14, {
        error: {
          error_code: 'OOM',
          message: 'The GPU ran out of memory during Model 3/3: BS-RoFormer SW.',
          hint: 'Lower overlap or switch to CPU, then retry.',
        },
        overlap: 8,
        tta: true,
      }),
      mk('Halogen Nights (Extended)', 'ultimate', 'queued', 3),
      mk('Glasshouse', 'six-fast', 'queued', 1),
    ];
    return base;
  }

  // ── events ────────────────────────────────────────────────────────────────

  private emit(event: EngineEvent) {
    this.listeners.forEach((l) => l(event));
  }

  subscribe(onEvent: EventHandler, onConnection?: ConnectionHandler) {
    this.listeners.add(onEvent);
    if (onConnection) {
      this.connListeners.add(onConnection);
      if (this.ready) onConnection('open');
    }
    return () => {
      this.listeners.delete(onEvent);
      if (onConnection) this.connListeners.delete(onConnection);
    };
  }

  private async guard() {
    await sleep(60 + Math.random() * 90);
    if (this.crashed) throw new Error('Engine is not running');
    if (!this.ready) throw new Error('Engine is starting');
  }

  // ── read routes ───────────────────────────────────────────────────────────

  async health() {
    await this.guard();
    return { status: 'ok' as const, version: this.sys.engine_version };
  }

  system = async (): Promise<SystemInfo> => {
    await this.guard();
    return structuredClone(this.sys);
  };

  presets = async (): Promise<Preset[]> => {
    await this.guard();
    return structuredClone(MOCK_PRESETS);
  };

  models = async (): Promise<ModelInfo[]> => {
    await this.guard();
    return MOCK_MODELS.map((m) => ({ ...m, installed: this.state.installed.includes(m.id) }));
  };

  settings = async (): Promise<EngineSettings> => {
    await this.guard();
    return { ...this.state.settings };
  };

  updateSettings = async (body: Partial<EngineSettings>): Promise<EngineSettings> => {
    await this.guard();
    this.state.settings = { ...this.state.settings, ...body };
    this.save();
    return { ...this.state.settings };
  };

  jobs = async (): Promise<Job[]> => {
    await this.guard();
    return structuredClone(this.state.jobs);
  };

  job = async (id: string): Promise<Job> => {
    await this.guard();
    const job = this.state.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`No job ${id}`);
    return structuredClone(job);
  };

  // ── models ────────────────────────────────────────────────────────────────

  downloadModel = async (id: string) => {
    await this.guard();
    void this.download(id);
  };

  deleteModel = async (id: string) => {
    await this.guard();
    this.state.installed = this.state.installed.filter((m) => m !== id);
    this.save();
  };

  /** Resolves true when the model is installed, false when `stop` aborted it. */
  private async download(id: string, stop: () => boolean = () => false): Promise<boolean> {
    const model = MOCK_MODELS.find((m) => m.id === id);
    if (!model || this.state.installed.includes(id)) return true;
    if (this.downloading.has(id)) {
      while (this.downloading.has(id)) {
        if (stop()) return false;
        await sleep(TICK_MS);
      }
      return this.state.installed.includes(id);
    }
    this.downloading.add(id);
    // ~120 MB/s simulated, scaled.
    const total = model.size_bytes;
    const seconds = (total / 120_000_000) * this.opts.timeScale;
    const steps = Math.max(8, Math.round((seconds * 1000) / TICK_MS));
    for (let i = 1; i <= steps; i++) {
      await sleep(TICK_MS);
      if (stop() || this.crashed) {
        // Partial files are discarded; the real engine resumes from a .part file.
        this.downloading.delete(id);
        this.emit({ type: 'model.download', model_id: id, received_bytes: 0, total_bytes: total, done: false, error: 'cancelled' });
        return false;
      }
      this.emit({ type: 'model.download', model_id: id, received_bytes: Math.round((total * i) / steps), total_bytes: total, done: false, error: null });
    }
    this.state.installed = [...new Set([...this.state.installed, id])];
    this.downloading.delete(id);
    this.save();
    this.emit({ type: 'model.download', model_id: id, received_bytes: total, total_bytes: total, done: true, error: null });
    return true;
  }

  // ── jobs ──────────────────────────────────────────────────────────────────

  createJob = async (body: CreateJobRequest) => {
    await this.guard();
    const track = trackNameFromPath(body.input_path);
    const job: Job = {
      id: crypto.randomUUID(),
      ...body,
      track_name: track,
      status: 'queued',
      progress: null,
      error: null,
      outputs: [],
      output_folder: null,
      duration_s: 150 + (hash(track) % 140),
      sample_rate: hash(track) % 5 === 0 ? 48000 : 44100,
      created_at: new Date().toISOString(),
      finished_at: null,
    };
    this.state.jobs.push(job);
    this.save();
    this.emit({ type: 'job.status', job: structuredClone(job) });
    void this.work();
    return { job_id: job.id };
  };

  cancelJob = async (id: string) => {
    await this.guard();
    const job = this.state.jobs.find((j) => j.id === id);
    if (!job) return;
    if (job.status === 'queued') {
      this.finish(job, 'cancelled');
    } else {
      this.cancelled.add(id);
    }
  };

  deleteJob = async (id: string) => {
    await this.guard();
    this.state.jobs = this.state.jobs.filter((j) => j.id !== id);
    this.save();
  };

  exportJob = async (id: string, format: OutputFormat) => {
    await this.guard();
    await sleep(1200 * this.opts.timeScale);
    const job = this.state.jobs.find((j) => j.id === id);
    if (job) this.emit({ type: 'log', level: 'info', message: `Exported ${job.outputs.length} stems as ${format}` });
    const outputs = (job?.outputs ?? []).map((o) => ({ ...o, path: o.path.replace(/\.[^.]+$/, `.${EXT[format]}`) }));
    return { job_id: id, format, outputs };
  };

  private finish(job: Job, status: Job['status']) {
    job.status = status;
    job.progress = null;
    job.finished_at = new Date().toISOString();
    this.save();
    this.emit({ type: 'job.status', job: structuredClone(job) });
  }

  private stagesFor(job: Job): Stage[] {
    const preset = MOCK_PRESETS.find((p) => p.id === job.preset_id) ?? MOCK_PRESETS[0];
    const device = job.device === 'auto' ? this.sys.chosen_device : job.device;
    const deviceFactor = device === 'cpu' ? 2.4 : device === 'mlx' ? 0.6 : 1;
    const perModel = 6.5 * (job.overlap / 4) * (job.tta ? 2 : 1) * deviceFactor * this.opts.timeScale;
    const models = preset.model_ids.map((id) => MOCK_MODELS.find((m) => m.id === id)!);
    const n = models.length;
    const stages: Stage[] = [{ label: 'Reading audio', seconds: 0.8 * this.opts.timeScale }];
    if (preset.id === 'ultimate') {
      stages.push(
        { label: `Model 1/${n}: ${models[0].name}`, seconds: perModel },
        { label: `Model 2/${n}: ${models[1].name}`, seconds: perModel },
        { label: 'Averaging vocals', seconds: 1.2 * this.opts.timeScale },
        { label: `Model 3/${n}: ${models[2].name}`, seconds: perModel * 1.3 },
      );
    } else {
      models.forEach((m, i) => stages.push({ label: `Model ${i + 1}/${n}: ${m.name}`, seconds: perModel }));
      if (n > 1) stages.push({ label: 'Averaging vocals', seconds: 1.2 * this.opts.timeScale });
    }
    stages.push({ label: 'Writing stems', seconds: 1.4 * this.opts.timeScale });
    return stages;
  }

  private async work() {
    if (this.working || !this.ready) return;
    this.working = true;
    try {
      for (;;) {
        if (this.crashed) return;
        const job = this.state.jobs.find((j) => j.status === 'queued');
        if (!job) return;
        await this.run(job);
      }
    } finally {
      this.working = false;
    }
  }

  private async run(job: Job) {
    const preset = MOCK_PRESETS.find((p) => p.id === job.preset_id) ?? MOCK_PRESETS[0];
    const missing = preset.model_ids.filter((id) => !this.state.installed.includes(id));

    if (missing.length) {
      job.status = 'downloading_models';
      this.emit({ type: 'job.status', job: structuredClone(job) });
      for (let i = 0; i < missing.length; i++) {
        const model = MOCK_MODELS.find((m) => m.id === missing[i])!;
        const started = performance.now();
        const total = model.size_bytes;
        const unsubscribe = this.subscribe((e) => {
          if (e.type !== 'model.download' || e.model_id !== model.id) return;
          const pct = (e.received_bytes / total) * 100;
          const elapsed = (performance.now() - started) / 1000;
          job.progress = {
            stage: `Downloading ${model.name}`,
            stage_index: i,
            stage_count: missing.length,
            percent: pct,
            eta_s: pct > 2 ? (elapsed / pct) * (100 - pct) : null,
          };
          this.emit({ type: 'job.progress', job_id: job.id, progress: job.progress });
        });
        const installed = await this.download(model.id, () => this.cancelled.has(job.id) || this.crashed);
        unsubscribe();
        if (this.cancelled.delete(job.id)) return this.finish(job, 'cancelled');
        if (this.crashed || !installed) return;
      }
    }

    job.status = 'running';
    this.emit({ type: 'job.status', job: structuredClone(job) });
    const stages = this.stagesFor(job);
    const total = stages.reduce((s, st) => s + st.seconds, 0);
    let done = 0;
    const oom = /\boom\b/i.test(job.track_name);

    for (let i = 0; i < stages.length; i++) {
      const stage = stages[i];
      const ticks = Math.max(1, Math.round((stage.seconds * 1000) / TICK_MS));
      for (let t = 1; t <= ticks; t++) {
        await sleep(TICK_MS);
        if (this.crashed) return;
        if (this.cancelled.delete(job.id)) return this.finish(job, 'cancelled');
        const percent = (t / ticks) * 100;
        const elapsedTotal = done + (stage.seconds * t) / ticks;
        job.progress = {
          stage: stage.label,
          stage_index: i,
          stage_count: stages.length,
          percent,
          eta_s: Math.max(0, total - elapsedTotal),
        };
        this.emit({ type: 'job.progress', job_id: job.id, progress: job.progress });
        if (oom && i === stages.length - 2 && percent > 60) {
          job.error = {
            error_code: 'OOM',
            message: `The GPU ran out of memory during ${stage.label}.`,
            hint: 'Lower overlap or switch to CPU, then retry.',
          };
          return this.finish(job, 'failed');
        }
      }
      done += stage.seconds;
    }

    job.outputs = outputsFor(job, job.duration_s ?? 200, job.sample_rate ?? 44100);
    job.output_folder = `${job.output_dir}/${job.track_name}`;
    this.finish(job, 'done');
  }
}

import type { ModelInfo, Preset, SystemInfo } from '../types';

/**
 * Mock catalog. Preset pipelines come from the spec. Model filenames are the
 * spec's starting candidates; sizes are ILLUSTRATIVE until `audio-separator
 * --list_models` confirms them at M1. Licences say "Unverified" unless the spec
 * states one: never invent licence terms. Sources name where the spec says the
 * weights come from; exact URLs + SHA-256 get pinned in presets.yaml at M1.
 */

const MB = 1_000_000;

export const MOCK_MODELS: ModelInfo[] = [
  {
    id: 'bs-roformer-viperx',
    name: 'BS-RoFormer viperx',
    filename: 'model_bs_roformer_ep_317_sdr_12.9755.ckpt',
    architecture: 'BS-RoFormer',
    role: 'Vocals',
    size_bytes: 639 * MB,
    installed: false,
    license: 'Unverified',
    source: 'audio-separator catalog',
    source_url: '',
    notes: 'Strong all-round vocal model; first pass of the Ultimate vocal ensemble.',
    used_by: ['ultimate', 'vocals', 'vocals-max'],
  },
  {
    id: 'melband-roformer-big-beta4',
    name: 'Mel-RoFormer big beta4',
    filename: 'melband_roformer_big_beta4.ckpt',
    architecture: 'Mel-RoFormer',
    role: 'Vocals',
    size_bytes: 913 * MB,
    installed: false,
    license: 'Unverified',
    source: 'audio-separator catalog',
    source_url: '',
    notes: 'Fuller vocals with more breath and reverb tail; pairs well in an ensemble.',
    used_by: ['ultimate', 'vocals-max'],
  },
  {
    id: 'vocals-mel-band-roformer',
    name: 'Mel-Band RoFormer vocals',
    filename: 'vocals_mel_band_roformer.ckpt',
    architecture: 'Mel-RoFormer',
    role: 'Vocals',
    size_bytes: 871 * MB,
    installed: false,
    license: 'Unverified',
    source: 'audio-separator catalog',
    source_url: '',
    notes: 'Third voice in the max ensemble; cleaner sibilance.',
    used_by: ['vocals-max'],
  },
  {
    id: 'bs-roformer-sw',
    name: 'BS-RoFormer SW',
    filename: 'bs_roformer_sw.ckpt',
    architecture: 'BS-RoFormer',
    role: '6 stems',
    size_bytes: 690 * MB,
    installed: false,
    license: 'Unverified',
    source: 'Hugging Face (custom checkpoint)',
    source_url: '',
    notes: 'Vocals, drums, bass, guitar, piano and other in one pass. Loaded as a custom checkpoint if not in the catalog.',
    used_by: ['ultimate', 'six-fast'],
  },
  {
    id: 'melband-instrumental-instv7n',
    name: 'Mel-Band instrumental v7n',
    filename: 'mel_band_roformer_instrumental_instv7n_gabox.ckpt',
    architecture: 'Mel-RoFormer',
    role: 'Instrumental',
    size_bytes: 913 * MB,
    installed: false,
    license: 'Unverified',
    source: 'audio-separator catalog',
    source_url: '',
    notes: 'Instrumental-focused model. No preset uses it yet.',
    used_by: [],
  },
  {
    id: 'htdemucs-ft',
    name: 'Hybrid Demucs fine-tuned',
    filename: 'htdemucs_ft.yaml',
    architecture: 'Demucs',
    role: '4 stems',
    size_bytes: 320 * MB,
    installed: false,
    license: 'MIT',
    source: 'facebookresearch/demucs',
    source_url: 'https://github.com/facebookresearch/demucs',
    notes: 'Low memory and CPU-friendly. The fallback when a GPU is busy or absent.',
    used_by: ['classic-4'],
  },
];

export const MOCK_PRESETS: Preset[] = [
  {
    id: 'ultimate',
    name: 'Ultimate',
    description: 'A dedicated vocal pass, then a six-stem split of everything else.',
    stems: ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'],
    speed: 'slowest',
    pipeline: [
      'Vocal RoFormer ensemble on the mix → vocals',
      'Mix minus vocals → instrumental',
      'BS-RoFormer SW on the instrumental → drums, bass, guitar, piano, other',
    ],
    model_ids: ['bs-roformer-viperx', 'melband-roformer-big-beta4', 'bs-roformer-sw'],
    is_default: true,
  },
  {
    id: 'six-fast',
    name: '6-stem fast',
    description: 'All six stems in a single pass.',
    stems: ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'],
    speed: 'fast',
    pipeline: ['BS-RoFormer SW on the mix → six stems'],
    model_ids: ['bs-roformer-sw'],
    is_default: false,
  },
  {
    id: 'vocals',
    name: 'Vocals / Instrumental',
    description: 'Acapella and instrumental from one vocal model.',
    stems: ['vocals', 'instrumental'],
    speed: 'fastest',
    pipeline: ['BS-RoFormer viperx on the mix → vocals, instrumental'],
    model_ids: ['bs-roformer-viperx'],
    is_default: false,
  },
  {
    id: 'vocals-max',
    name: 'Vocals / Instrumental max',
    description: 'Three vocal models averaged for the cleanest two-stem split.',
    stems: ['vocals', 'instrumental'],
    speed: 'slow',
    pipeline: [
      'Three vocal RoFormers on the mix',
      'Average the vocal estimates → vocals',
      'Mix minus vocals → instrumental',
    ],
    model_ids: ['bs-roformer-viperx', 'melband-roformer-big-beta4', 'vocals-mel-band-roformer'],
    is_default: false,
  },
  {
    id: 'classic-4',
    name: 'Classic 4-stem',
    description: 'Low memory and CPU-friendly.',
    stems: ['vocals', 'drums', 'bass', 'other'],
    speed: 'fast',
    pipeline: ['htdemucs_ft on the mix → vocals, drums, bass, other'],
    model_ids: ['htdemucs-ft'],
    is_default: false,
  },
];

const GB = 1024 ** 3;

export type HardwareProfile = 'mac' | 'nvidia' | 'cpu';

export const MOCK_SYSTEMS: Record<HardwareProfile, SystemInfo> = {
  mac: {
    os: 'macOS 15.2',
    arch: 'arm64',
    engine_version: '0.1.0',
    chosen_device: 'mps',
    ram_bytes: 36 * GB,
    mlx_available: true,
    devices: [
      { id: 'mps', name: 'Apple M3 Pro GPU', memory_bytes: 36 * GB, available: true, reason: null },
      { id: 'mlx', name: 'Apple M3 Pro (MLX)', memory_bytes: 36 * GB, available: true, reason: null },
      { id: 'cpu', name: 'Apple M3 Pro CPU, 12 cores', memory_bytes: 36 * GB, available: true, reason: null },
      { id: 'cuda:0', name: 'NVIDIA GPU', memory_bytes: null, available: false, reason: 'No NVIDIA GPU in this Mac' },
    ],
  },
  nvidia: {
    os: 'Windows 11',
    arch: 'x64',
    engine_version: '0.1.0',
    chosen_device: 'cuda:0',
    ram_bytes: 32 * GB,
    mlx_available: false,
    devices: [
      { id: 'cuda:0', name: 'NVIDIA GeForce RTX 4070', memory_bytes: 12 * GB, available: true, reason: null },
      { id: 'cpu', name: 'AMD Ryzen 7 7700X, 8 cores', memory_bytes: 32 * GB, available: true, reason: null },
      { id: 'mps', name: 'Apple GPU (MPS)', memory_bytes: null, available: false, reason: 'Apple Silicon only' },
      { id: 'mlx', name: 'MLX', memory_bytes: null, available: false, reason: 'Apple Silicon only' },
    ],
  },
  cpu: {
    os: 'Ubuntu 24.04',
    arch: 'x64',
    engine_version: '0.1.0',
    chosen_device: 'cpu',
    ram_bytes: 16 * GB,
    mlx_available: false,
    devices: [
      { id: 'cpu', name: 'Intel Core i5-1240P, 12 cores', memory_bytes: 16 * GB, available: true, reason: null },
      { id: 'cuda:0', name: 'NVIDIA GPU', memory_bytes: null, available: false, reason: 'No NVIDIA GPU found' },
      { id: 'mps', name: 'Apple GPU (MPS)', memory_bytes: null, available: false, reason: 'Apple Silicon only' },
      { id: 'mlx', name: 'MLX', memory_bytes: null, available: false, reason: 'Apple Silicon only' },
    ],
  },
};

export const DEFAULT_OUTPUT_DIR: Record<HardwareProfile, string> = {
  mac: '~/Music/Auxiox Split',
  nvidia: 'C:\\Users\\you\\Music\\Auxiox Split',
  cpu: '~/Music/Auxiox Split',
};

export const MODEL_CACHE_DIR: Record<HardwareProfile, string> = {
  mac: '~/Library/Application Support/Auxiox Split/models',
  nvidia: '%LOCALAPPDATA%\\Auxiox Split\\models',
  cpu: '~/.local/share/Auxiox Split/models',
};

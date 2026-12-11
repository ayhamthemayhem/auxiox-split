/**
 * Engine API types, generated from the engine's Pydantic models.
 *
 * `schema.d.ts` is `openapi-typescript` output: run `pnpm gen:api` after changing
 * engine/auxiox_split_engine/schemas.py. This file only gives the generated shapes the names
 * the UI uses; don't hand-edit field types here.
 */
import type { components } from './schema';

type S = components['schemas'];

export type Health = S['Health'];
export type Device = S['Device'];
export type SystemInfo = S['SystemInfo'];
export type Preset = S['Preset'];
export type ModelInfo = S['ModelInfo'];
export type JobProgress = S['JobProgress'];
export type JobError = S['JobError'];
export type JobOutput = S['JobOutput'];
export type Job = S['Job'];
export type CreateJobRequest = S['CreateJobRequest'];
export type CreateJobResponse = S['CreateJobResponse'];
export type ExportResponse = S['ExportResponse'];
export type EngineSettings = S['EngineSettings'];
export type SettingsUpdate = S['SettingsUpdate'];
export type ModelDownloadEvent = S['ModelDownloadEvent'];
export type EngineEvent = S['EngineEvent'];

export type StemName = JobOutput['stem'];
export type JobStatus = Job['status'];
export type OutputFormat = Job['format'];
export type DeviceId = Job['device'];
export type Overlap = Job['overlap'];
export type PresetSpeed = Preset['speed'];

export const TERMINAL_STATUSES: readonly JobStatus[] = ['done', 'failed', 'cancelled'];

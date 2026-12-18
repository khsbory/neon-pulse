export type Lane = 0 | 1 | 2;

export interface Target {
  id: number;
  time: number;
  lane: Lane;
  decoy: boolean;
}

export interface EngineTarget extends Target {
  hitWindowMs: number;
}

export type EngineFeedback =
  | { type: 'miss'; targetId: number; targetTime: number; timestamp: number; scoreDelta: number }
  | { type: 'spam'; lane: Lane; timestamp: number; scoreDelta: number }
  | { type: 'decoy'; targetId: number; lane: Lane; timestamp: number; scoreDelta: number }
  | { type: 'wrong-lane'; targetId: number; lane: Lane; expectedLane: Lane; timestamp: number; scoreDelta: number }
  | { type: 'hit'; targetId: number; lane: Lane; timestamp: number; timingErrorMs: number; scoreDelta: number };

export interface EngineState {
  rulesVersion: string;
  replayVersion: number;
  targets: EngineTarget[];
  score: number;
  combo: number;
  bestCombo: number;
  finished: boolean;
  time: number;
  leadTimeMs: number;
  hits: number;
  misses: number;
  wrongLanes: number;
  decoys: number;
  processed: number;
  lastFeedback: EngineFeedback | null;
}

export interface GameEngineInstance {
  state(): EngineState;
  advance(timestamp: number): EngineState;
  input(lane: number, timestamp: number): EngineState;
}

export interface GameEngineApi {
  RULES_VERSION: string;
  REPLAY_VERSION: number;
  createEngine(seed: unknown): GameEngineInstance;
}

export interface PreviewTiming {
  scheduledAudioContextTimeSec: number;
  sampledAudioContextTimeSec: number;
  sampledPerformanceNowMs: number;
  scheduledPerformanceNowMs: number;
}

export interface RecordingEntry {
  lane: Lane;
  time: number;
}

export type Recording = RecordingEntry[];

export interface LeaderboardEntry {
  rank: number;
  runId: string;
  score: number;
  bestCombo: number;
  playerNumber: number;
  initials: string;
  playedAt: string;
}

export interface GameMetrics {
  timingMaeMs: number | null;
  decoyCount: number;
  decoysSuppressed: number;
  decoyInhibitionRate: number | null;
}

export interface GameState {
  phase: 'ready' | 'playing' | 'results';
  targets: Target[];
  score: number;
  combo: number;
  bestCombo: number;
  leaderboard: LeaderboardEntry[];
  storedRunCount: number;
  metrics: GameMetrics;
  time: number;
  elapsedMs: number;
  roundDurationMs: number;
  feel: {
    intensity: 'low' | 'mid' | 'high';
    reducedShake: boolean;
    grade: string | null;
    freezeRemainingMs: number;
  };
}

export interface ReplayResult {
  score: number;
  combo: number;
  bestCombo: number;
  hits: number;
  misses: number;
  wrongLanes: number;
  decoys: number;
}

export interface BrowserGameHooks {
  getState(): GameState;
  getFirstPreviewTiming(): PreviewTiming | null;
  setSeed(seed: unknown): void;
  advanceTo(milliseconds: number): GameState;
  getRecording(): Recording;
  replay(recording: Recording): ReplayResult;
  resetLeaderboard(): void;
}

export type PageGameHooks = Pick<BrowserGameHooks, 'getState' | 'setSeed' | 'advanceTo' | 'getRecording'>;
export type NamedPageGameHooks = Record<string, PageGameHooks>;

export interface FocusSample {
  visible: boolean;
  visibilityState: 'visible' | 'hidden' | 'prerender' | 'unloaded';
  focused: boolean;
  inner: [number, number];
  outer: [number, number];
  position: [number, number];
  screen: [number, number];
  dpr: number;
  nativeFrontmost?: boolean;
  pid?: number;
}

export interface NativeAppFocusSample {
  nativeFrontmost: boolean;
  pid: number;
}

export interface FeelProbe {
  kind: 'judge' | 'visual' | 'audio';
  id: number | string;
  tInput: number;
  tJudge?: number;
  tVisual?: number;
  tAudio?: number;
  grade?: string;
  comboTier?: number;
}

export interface CanvasTextSample {
  canvasId: string;
  text: string;
  x: number;
  y: number;
  color: string | CanvasGradient | CanvasPattern;
  alpha: number;
  font: string;
}

export type ArenaTextSample = Pick<CanvasTextSample, 'text' | 'x' | 'y' | 'color' | 'alpha'>;

export interface MirrorJudgment {
  count: number;
  label: 'PERFECT' | 'GOOD' | 'MISS';
  resolvedLane: Lane;
}

export interface MirrorPacket {
  type: 'state';
  phase: GameState['phase'];
  screenOff: boolean;
  run: string;
  score: number;
  combo: number;
  grade: string | null;
  delta: number | null;
  mode: 'screen-off' | 'normal';
  judgments: MirrorJudgment[];
  label?: string;
  replyTo?: string;
  targets?: Array<{ lane: Lane; decoy: boolean; progress: number }>;
}

export interface SoundPreviewResult {
  pcm: string;
  float32?: string;
  prerenderPeak: number;
  atOrAboveFullScale: number;
  postPeak: number;
  beatTelemetry: {
    judgement: boolean | 'tick' | 'countdown';
    lane: number;
    commands: AudioParameterCommand[];
    kickGain: AudioParameterCommand[];
    hatGain: AudioParameterCommand[];
    snare: boolean;
    snareFilter: string | null;
    snareCutoff: AudioParameterCommand[];
    snareGain: AudioParameterCommand[];
  }[];
}

interface AudioParameterCommand {
  type: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

export interface BrowserWindowHooks {
  /** Installed by the M3 offline cue harness, not by the game. */
  renderCue?: (target: Pick<Target, 'lane' | 'decoy'>, at: number, judgement: boolean, frames: number, rate: number) => Promise<number[][]>;
  /** Installed by sound-preview/render.cjs in the instrumented game only. */
  __soundPreview?: { render(spec: Record<string, unknown>): Promise<SoundPreviewResult> };
  GameEngine: GameEngineApi;
  __game?: BrowserGameHooks;
  __feelProbe?: (probe: FeelProbe) => void;
  __boothCanvasText?: CanvasTextSample[];
  drawText?: ArenaTextSample[];
  verdictLabels?: string[];
  mirrorPackets?: MirrorPacket[];
}

declare global {
  interface Window extends BrowserWindowHooks {}
}
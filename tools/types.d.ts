export type Lane = 0 | 1 | 2;

export interface Target {
  id: number;
  time: number;
  lane: Lane;
  decoy: boolean;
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

export interface BrowserWindowHooks {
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
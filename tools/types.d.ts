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
    intensity: number;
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

export interface BrowserWindowHooks {
  __game?: BrowserGameHooks;
  __feelProbe?: (probe: FeelProbe) => void;
  __boothCanvasText?: CanvasTextSample[];
}
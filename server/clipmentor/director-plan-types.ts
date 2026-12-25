export const DIRECTOR_PLAN_VERSION = 1;
export const MAX_STATIC_BEAT_SECONDS = 4.5;
export const TAIL_STATIC_BEAT_SECONDS = 5.5;
export const MIN_FOCUS_ROI_AREA = 0.12;

export type VisualGrammar =
  | 'still_push'
  | 'motion_to_freeze'
  | 'spotlight_zoom'
  | 'progressive_split';

export type SpotlightMode = 'push' | 'card';
export type TimingBasis = 'word_anchor' | 'clause_ratio' | 'uniform_fallback';
export type TextAvoidZone = 'top' | 'upper_mid' | 'center' | 'lower_mid' | 'bottom';

export interface WindowFrameRef {
  id: string;
  seconds: number;
}

export interface NormalizedBox {
  x: number; // 0..1 左上角 X
  y: number; // 0..1 左上角 Y
  w: number; // 0..1 宽，硬约束 w * h >= 0.12
  h: number; // 0..1 高
}

export interface DirectorBeat {
  beat_id: string;
  role: 'primary' | 'secondary';
  grammar: VisualGrammar;
  trigger_span: string;                    // 原样摘自 narration_ms（降级时可为空串）
  start_frame: number;                     // 相对本条配音起点的局部帧，半开区间 [start, end)
  end_frame: number;
  frame_ids: string[];                     // 必须属于本组 windowFrames（历史工程降级除外）
  motion_source_range?: [number, number];  // 仅 motion_to_freeze，<= 6s，落在本组 replay_window 内
  focus_roi?: NormalizedBox;               // 仅 spotlight_zoom
  spotlight_mode?: SpotlightMode;          // 'push'（动作/人脸） | 'card'（贴图/图文卡/小物件）
  split_reveal_frame?: number;             // 仅 progressive_split，B 侧亮起的局部帧
  timing_basis: TimingBasis;
}

export interface DirectorCueLabel {
  label_index: number;
  text: string;
  beat_id: string;
  trigger_span: string;
  start_frame: number;                     // 相对本条配音起点，目标时长 2.0s–4.0s（最短 >= 0.4s）
  end_frame: number;
  lane_y: number;                          // 避让 source_text_zones 后的安全垂直坐标
  timing_basis: TimingBasis;
  offset_frames_from_beat: number;
}

export interface DirectorUnitPlan {
  unit_id: string;
  primary_technique: 'freeze_overlay' | 'action_steps' | 'closeup_focus' | 'split_compare';
  beats: DirectorBeat[];
  cue_labels: DirectorCueLabel[];
  source_text_zones: TextAvoidZone[];
  max_static_seconds: number;
  static_frame_warn: boolean;
  degraded: boolean;
  degraded_reason?: string;
}

export interface DirectorPlanSummary {
  degraded: boolean;
  degraded_reason: string | null;
  max_static_seconds: number;
  static_safe: boolean;                    // <= 4.5s（段尾宽限 <= 5.5s 且无 static_frame_warn）
  label_alignment_pct: number;             // 0..100
  label_alignment_note: string;
}

export interface DirectorPlan {
  version: 1;
  /** 仅覆盖正片讲解组（units + source，不含 audience 专属片尾）的蓝图摘要 */
  body_blueprint_digest: string;
  /** 仅覆盖正片讲解组实测配音（不含片头与 audience 专属片尾）的音频摘要 */
  body_audio_digest: string;
  /** 可选：离线回归/回放样本集版本标识，防止跨样本集指标漂移 */
  eval_corpus_version?: string;
  generated_at: string;
  degraded: boolean;
  degraded_reason?: string;
  units: DirectorUnitPlan[];
  summary: DirectorPlanSummary;
}

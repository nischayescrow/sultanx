import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';

/** Default EN/AR scoreboard UI copy (admin-editable on ScoreConfig). */
export const DEFAULT_SCOREBOARD_LABELS: {
  drift_score: LocalizedText;
  longest_drift_sec: LocalizedText;
  peak_speed: LocalizedText;
  play_time_sec: LocalizedText;
  match_result: LocalizedText;
  win_streak: LocalizedText;
  first_match_of_day: LocalizedText;
  challenge_rewards: LocalizedText;
  total_xp: LocalizedText;
  coins: LocalizedText;
  level_progress: LocalizedText;
  /** Plain title only (e.g. "Level") — Unity appends the number from scoreBoard.level. */
  level: LocalizedText;
  /** Screen / panel title (e.g. "REWARDS"). */
  reward_title: LocalizedText;
} = {
  drift_score: { en: 'Drift Point', ar: 'نقطة الدريفت' },
  longest_drift_sec: { en: 'Longest Drift', ar: 'أطول دريفت' },
  peak_speed: { en: 'Peak Drift Speed', ar: 'أعلى سرعة دريفت' },
  play_time_sec: { en: 'Play Time', ar: 'وقت اللعب' },
  match_result: { en: 'Match Result', ar: 'نتيجة المباراة' },
  win_streak: { en: 'Win Streak', ar: 'سلسلة الفوز' },
  first_match_of_day: {
    en: 'First Match Of The Day',
    ar: 'أول مباراة في اليوم',
  },
  challenge_rewards: { en: 'Challenge Rewards', ar: 'مكافآت التحدي' },
  total_xp: { en: 'TOTAL XP', ar: 'إجمالي نقاط الخبرة' },
  coins: { en: 'YOU EARNED', ar: 'لقد حصلت على' },
  level_progress: { en: 'LEVEL PROGRESS', ar: 'تقدم المستوى' },
  level: { en: 'Level', ar: 'المستوى' },
  reward_title: { en: 'REWARDS', ar: 'المكافآت' },
};

export const SCOREBOARD_LABEL_KEYS = [
  'drift_score',
  'longest_drift_sec',
  'peak_speed',
  'play_time_sec',
  'match_result',
  'win_streak',
  'first_match_of_day',
  'challenge_rewards',
  'total_xp',
  'coins',
  'level_progress',
  'level',
  'reward_title',
] as const;

export type ScoreBoardLabelKey = (typeof SCOREBOARD_LABEL_KEYS)[number];

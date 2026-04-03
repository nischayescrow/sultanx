export interface UserMatchHistoryDocs {
  id: string;
  match_id: string;
  mode_name: string;
  drift_score: number;
  xp: number;
  coins: number;
  play_time: number;
  createdAt: string;
}

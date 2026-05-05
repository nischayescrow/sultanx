export interface UserDoc {
  id: string;
  first_name: string;
  last_name: string;
  auth_type?: number;
  auth_id: string;
  auth_id_verified?: boolean;
  password?: string;
  picture?: string;
  avatar_id?: number;
  totalCoins?: number;
  totalXp?: number;
  totalDriftScore?: number;
  rank?: number;
  level?: number;
  acc_status?: number;
  live_status?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

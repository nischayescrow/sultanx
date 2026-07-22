import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

/** Matches backend auth UserDoc returned by login / refresh. */
export interface AuthSessionUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  avatarId: number;
  liveStatus: number;
  accStatus: number;
  role?: number;
  primaryPlatform: number | null;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank: number;
  rankText: string;
  level: number;
  tutorialProgress: number;
  createdAt: string | Date;
}

export interface UserDataType {
  access_token: string | undefined;
  data: AuthSessionUser | undefined;
}

export const mapAuthSessionUser = (data: AuthSessionUser): AuthSessionUser => ({
  id: data.id,
  firstName: data.firstName ?? null,
  lastName: data.lastName ?? null,
  picture: data.picture ?? null,
  avatarId: data.avatarId ?? 0,
  liveStatus: data.liveStatus,
  accStatus: data.accStatus,
  role: data.role,
  primaryPlatform: data.primaryPlatform ?? null,
  totalCoins: data.totalCoins ?? 0,
  totalTickets: data.totalTickets ?? 0,
  totalXp: data.totalXp ?? 0,
  totalDriftScore: data.totalDriftScore ?? 0,
  rank: data.rank ?? 0,
  rankText: data.rankText ?? "",
  level: data.level ?? 0,
  tutorialProgress: data.tutorialProgress ?? 0,
  createdAt: data.createdAt,
});

const initialState: UserDataType = {
  access_token: undefined,
  data: undefined,
};

const userSlice = createSlice({
  name: "userData",
  initialState,
  reducers: {
    setUser: (state, action: PayloadAction<UserDataType>) => {
      state.access_token = action.payload.access_token;
      state.data = action.payload.data
        ? mapAuthSessionUser(action.payload.data)
        : undefined;
    },
    removeUser: (state) => {
      state.access_token = undefined;
      state.data = undefined;
    },
  },
});

export const { setUser, removeUser } = userSlice.actions;

export default userSlice.reducer;

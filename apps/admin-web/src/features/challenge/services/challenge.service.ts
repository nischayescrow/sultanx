import api from "../../../lib/api";
import {
  toChallengePayload,
  type ChallengeFormType,
} from "../schemas/challenge.schema";

export const fetchAllChallenges = async (limit: number, page: number) => {
  return api.get(`/admin/challenge/search?text=&limit=${limit}&page=${page}`);
};

export const searchChallenges = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/challenge/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );
};

export const fetchChallengeById = async (id: string) => {
  return api.get(`/admin/challenge/find/${id}`);
};

export const addChallenge = async (data: ChallengeFormType) => {
  return api.post(`/admin/challenge/create`, toChallengePayload(data));
};

export const editChallenge = async (id: string, data: ChallengeFormType) => {
  return api.patch(`/admin/challenge/update/${id}`, toChallengePayload(data));
};

export const deleteChallenge = async (id: string) => {
  return api.delete(`/admin/challenge/delete/${id}`);
};

export type ChallengeDeleteCheck = {
  canDelete: boolean;
  linkedScoreConfigs: { id: string; gameModeName: string }[];
};

export const checkChallengeDelete = async (id: string) => {
  return api.get<ChallengeDeleteCheck>(`/admin/challenge/delete-check/${id}`);
};

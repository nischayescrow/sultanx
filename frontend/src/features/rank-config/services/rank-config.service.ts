import api from "../../../lib/api";
import type { RankConfigDeleteCheck } from "../rank-config.type";
import {
  toRankConfigPayload,
  type RankConfigFormType,
} from "../schemas/rank-config.schema";

export const searchRankConfig = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/rank-config/search?text=${text}&limit=${limit}&page=${page}`,
  );
};

export const fetchRankConfigById = async (id: string) => {
  return api.get(`/admin/rank-config/find/${id}`);
};

export const addRankConfig = async (data: RankConfigFormType) => {
  return api.post(`/admin/rank-config/create`, toRankConfigPayload(data));
};

export const editRankConfig = async (id: string, data: RankConfigFormType) => {
  return api.patch(
    `/admin/rank-config/update/${id}`,
    toRankConfigPayload(data),
  );
};

export const deleteRankConfig = async (id: string) => {
  return api.delete(`/admin/rank-config/delete/${id}`);
};

export const checkRankConfigDelete = async (id: string) => {
  return api.get<RankConfigDeleteCheck>(
    `/admin/rank-config/delete-check/${id}`,
  );
};

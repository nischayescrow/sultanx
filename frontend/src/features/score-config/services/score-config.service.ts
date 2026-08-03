import api from "../../../lib/api";
import {
  toScoreConfigPayload,
  type ScoreConfigFormType,
} from "../schemas/score-config.schema";

export const searchScoreConfig = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/score-config/search?text=${text}&limit=${limit}&page=${page}`,
  );
};

export const fetchScoreConfigById = async (id: string) => {
  return api.get(`/admin/score-config/find/${id}`);
};

export const addScoreConfig = async (data: ScoreConfigFormType) => {
  return api.post(`/admin/score-config/create`, toScoreConfigPayload(data));
};

export const editScoreConfig = async (
  id: string,
  data: ScoreConfigFormType,
) => {
  return api.patch(
    `/admin/score-config/update/${id}`,
    toScoreConfigPayload(data),
  );
};

export const deleteScoreConfig = async (id: string) => {
  return api.delete(`/admin/score-config/delete/${id}`);
};

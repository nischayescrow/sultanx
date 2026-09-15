import api from "../../../lib/api";
import {
  toMissionPayload,
  type MissionFormType,
} from "../schemas/mission.schema";

export type MissionSearchParams = {
  text?: string;
  limit?: number;
  page?: number;
  seasonId?: number | string;
  type?: string;
  taskType?: string;
  mode?: string;
  difficulty?: string;
  isActive?: boolean | string;
};

export const fetchAllMissions = async (limit: number, page: number) => {
  return api.get(`/admin/mission/search?limit=${limit}&page=${page}`);
};

export const searchMissions = async (data: MissionSearchParams) => {
  const params = new URLSearchParams();

  Object.entries(data).forEach(([key, value]) => {
    if (value !== undefined && value !== "all" && value !== "") {
      params.append(key, String(value));
    }
  });

  const query = params.toString();
  return api.get(
    query ? `/admin/mission/search?${query}` : `/admin/mission/search`,
  );
};

export const fetchMissionById = async (id: string) => {
  return api.get(`/admin/mission/find/${id}`);
};

export const addMission = async (data: MissionFormType) => {
  return api.post(`/admin/mission/create`, toMissionPayload(data));
};

export const editMission = async (id: string, data: MissionFormType) => {
  return api.patch(`/admin/mission/update/${id}`, toMissionPayload(data));
};

export const deleteMission = async (id: string) => {
  return api.delete(`/admin/mission/delete/${id}`);
};

export const searchSeasons = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/season/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );
};

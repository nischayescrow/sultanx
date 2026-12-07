import api from "../../../lib/api";
import type { CrewConfigPayload } from "../types/crew-config.type";

export const searchCrewConfigs = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/crew-config/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );
};

export const fetchCrewConfigById = async (id: string) => {
  return api.get(`/admin/crew-config/find/${id}`);
};

export const addCrewConfig = async (data: CrewConfigPayload) => {
  return api.post(`/admin/crew-config/create`, data);
};

export const editCrewConfig = async (id: string, data: CrewConfigPayload) => {
  return api.patch(`/admin/crew-config/update/${id}`, data);
};

export const deleteCrewConfig = async (id: string) => {
  return api.delete(`/admin/crew-config/delete/${id}`);
};

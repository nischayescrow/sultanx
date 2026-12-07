import api from "../../../lib/api";
import type {
  AddCrewSchemaType,
  EditCrewSchemaType,
} from "../schemas/crew.schema";

export const searchCrews = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/crew/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );
};

export const fetchCrewById = async (id: string) => {
  return api.get(`/admin/crew/find/${id}`);
};

export const addCrew = async (data: AddCrewSchemaType) => {
  return api.post(`/admin/crew/create`, data);
};

export const editCrew = async (id: string, data: EditCrewSchemaType) => {
  return api.patch(`/admin/crew/update/${id}`, data);
};

export const updateCrewMember = async (
  id: string,
  playerId: string,
  memberAction: number,
) => {
  return api.patch(`/admin/crew/update/${id}`, { playerId, memberAction });
};

export const deleteCrew = async (id: string) => {
  return api.delete(`/admin/crew/delete/${id}`);
};

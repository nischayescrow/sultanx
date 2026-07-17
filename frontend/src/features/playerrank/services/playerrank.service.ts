import api from "../../../lib/api";
import type {
  AddRankSchemaType,
  EditRankSchemaType,
} from "../schemas/playerrank.schema";

export const fetchAllRank = async (limit: number, page: number) => {
  const fetchAllRes = await api.get(
    `/admin/playerrank/findall?limit=${limit}&page=${page}`,
  );

  return fetchAllRes;
};

export const searchRanks = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/playerrank/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchRankById = async (id: string) => {
  const fetchRes = await api.get(`/admin/playerrank/find/${id}`);

  return fetchRes;
};

export const addRank = async (data: AddRankSchemaType) => {
  const addRes = await api.post(`/admin/playerrank/create`, data);

  return addRes;
};

export const editRank = async (id: string, data: EditRankSchemaType) => {
  const editLevelRes = await api.patch(`/admin/playerrank/update/${id}`, data);

  return editLevelRes;
};

export const deleteRank = async (id: string) => {
  const deleteRes = await api.delete(`/admin/playerrank/delete/${id}`);

  return deleteRes;
};

import api from "../../../lib/api";
import type {
  AddLevelSchemaType,
  EditLevelSchemaType,
} from "../schemas/playerLevel.schema";

export const fetchAllLevel = async (limit: number, page: number) => {
  const fetchAllLevelRes = await api.get(
    `/admin/playerlevel/findall?limit=${limit}&page=${page}`,
  );

  return fetchAllLevelRes;
};

export const searchLevels = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchLevelRes = await api.get(
    `/admin/playerlevel/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchLevelRes;
};

export const fetchLevelById = async (id: string) => {
  const fetchLevelRes = await api.get(`/admin/playerlevel/find/${id}`);

  return fetchLevelRes;
};

export const addLevel = async (data: AddLevelSchemaType) => {
  const addRes = await api.post(`/admin/playerlevel/create`, data);

  return addRes;
};

export const editLevel = async (id: string, data: EditLevelSchemaType) => {
  const editLevelRes = await api.patch(`/admin/playerlevel/update/${id}`, data);

  return editLevelRes;
};

export const deleteLevel = async (id: string) => {
  const deleteRes = await api.delete(`/admin/playerlevel/delete/${id}`);

  return deleteRes;
};

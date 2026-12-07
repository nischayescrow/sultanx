import api from "../../../lib/api";
import type {
  AddModeSchemaType,
  EditModeSchemaType,
} from "../schemas/gameMode.schema";

export const fetchAllMode = async (limit: number, page: number) => {
  const fetchAllUserRes = await api.get(
    `/admin/gamemode/findall?limit=${limit}&page=${page}`,
  );

  return fetchAllUserRes;
};

export const searchModes = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchModesRes = await api.get(
    `/admin/gamemode/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchModesRes;
};

export const fetchModeById = async (id: string) => {
  const fetchModeRes = await api.get(`/admin/gamemode/find/${id}`);

  return fetchModeRes;
};

export const addMode = async (data: AddModeSchemaType) => {
  const addRes = await api.post(`/admin/gamemode/create`, data);

  return addRes;
};

export const editMode = async (id: string, data: EditModeSchemaType) => {
  const editModeRes = await api.patch(`/admin/gamemode/update/${id}`, data);

  return editModeRes;
};

export const deleteMode = async (id: string) => {
  const deleteRes = await api.delete(`/admin/gamemode/delete/${id}`);

  return deleteRes;
};

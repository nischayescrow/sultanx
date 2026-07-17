import api from "../../../lib/api";
import type {
  AddGameDataSchemaType,
  EditGameDataSchemaType,
} from "../schemas/game-data.schema";
import { toGameDataPayload } from "../schemas/game-data.schema";

export const fetchAllGameData = async (limit: number, page: number) => {
  const fetchAllRes = await api.get(
    `/admin/game-data/findall?limit=${limit}&page=${page}`,
  );

  return fetchAllRes;
};

export const searchGameDataDocs = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/game-data/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchGameDataById = async (id: string) => {
  const fetchRes = await api.get(`/admin/game-data/find/${id}`);

  return fetchRes;
};

export const addGameData = async (data: AddGameDataSchemaType) => {
  const addRes = await api.post(
    `/admin/game-data/create`,
    toGameDataPayload(data),
  );

  return addRes;
};

export const editGameData = async (
  id: string,
  data: EditGameDataSchemaType,
) => {
  const editRes = await api.patch(
    `/admin/game-data/update/${id}`,
    toGameDataPayload(data),
  );

  return editRes;
};

export const deleteGameData = async (id: string) => {
  const deleteRes = await api.delete(`/admin/game-data/delete/${id}`);

  return deleteRes;
};

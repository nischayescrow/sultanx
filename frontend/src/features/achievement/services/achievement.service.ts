import api from "../../../lib/api";
import {
  toAchmPayload,
  type AddAchmSchemaType,
  type EditAchmSchemaType,
} from "../schemas/achievement.schema";

export const searchAchms = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/achievement/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchAchmById = async (id: string) => {
  const fetchRes = await api.get(`/admin/achievement/find/${id}`);

  return fetchRes;
};

export const addAchm = async (data: AddAchmSchemaType) => {
  const addRes = await api.post(
    `/admin/achievement/create`,
    toAchmPayload(data),
  );

  return addRes;
};

export const editAchm = async (id: string, data: EditAchmSchemaType) => {
  const editRes = await api.patch(
    `/admin/achievement/update/${id}`,
    toAchmPayload(data),
  );

  return editRes;
};

export const deleteAchm = async (id: string) => {
  const deleteRes = await api.delete(`/admin/achievement/delete/${id}`);

  return deleteRes;
};

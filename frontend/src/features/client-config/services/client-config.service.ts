import api from "../../../lib/api";
import type {
  AddConfigSchemaType,
  EditConfigSchemaType,
} from "../schemas/client-config.schema";
import { toClientConfigPayload } from "../schemas/client-config.schema";

export const searchConfig = async (
  text: string,
  limit: number,
  page: number,
) => {
  const fetchAllConfigRes = await api.get(
    `/admin/client-config/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return fetchAllConfigRes;
};

export const fetchConfigById = async (id: string) => {
  const fetchRes = await api.get(`/admin/client-config/find/${id}`);

  return fetchRes;
};

export const addConfig = async (data: AddConfigSchemaType) => {
  const addRes = await api.post(
    `/admin/client-config/create`,
    toClientConfigPayload(data),
  );

  return addRes;
};

export const editConfig = async (id: string, data: EditConfigSchemaType) => {
  const editRes = await api.patch(
    `/admin/client-config/update/${id}`,
    toClientConfigPayload(data),
  );

  return editRes;
};

export const deleteConfig = async (id: string) => {
  const deleteRes = await api.delete(`/admin/client-config/delete/${id}`);

  return deleteRes;
};

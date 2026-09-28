import api from "../../../lib/api";
import {
  toCarGrabConfigPayload,
  type CarGrabConfigFormType,
} from "../schemas/car-grab-config.schema";

export const searchCarGrabConfigs = async (
  text: string,
  limit: number,
  page: number,
) => {
  return api.get(
    `/admin/car-grab-config/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );
};

export const fetchCarGrabConfigById = async (id: string) => {
  return api.get(`/admin/car-grab-config/find/${id}`);
};

export const addCarGrabConfig = async (data: CarGrabConfigFormType) => {
  return api.post(
    `/admin/car-grab-config/create`,
    toCarGrabConfigPayload(data),
  );
};

export const editCarGrabConfig = async (
  id: string,
  data: CarGrabConfigFormType,
) => {
  return api.patch(
    `/admin/car-grab-config/update/${id}`,
    toCarGrabConfigPayload(data),
  );
};

export const deleteCarGrabConfig = async (id: string) => {
  return api.delete(`/admin/car-grab-config/delete/${id}`);
};

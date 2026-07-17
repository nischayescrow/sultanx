import api from "../../../lib/api";
import type {
  AddCarSchemaType,
  EditCarSchemaType,
} from "../schemas/car.schema";

export const fetchAllCars = async (limit: number, page: number) => {
  const fetchAllCarsRes = await api.get(
    `/admin/car/findall?limit=${limit}&page=${page}`,
  );

  return fetchAllCarsRes;
};

export const searchCars = async (text: string, limit: number, page: number) => {
  const searchCarRes = await api.get(
    `/admin/car/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchCarRes;
};

export const fetchCarById = async (id: string) => {
  const fetchCarRes = await api.get(`/admin/car/find/${id}`);

  return fetchCarRes;
};

export const addCar = async (data: AddCarSchemaType) => {
  const addRes = await api.post(`/admin/car/create`, data);

  return addRes;
};

export const editCar = async (id: string, data: EditCarSchemaType) => {
  const editRes = await api.patch(`/admin/car/update/${id}`, data);

  return editRes;
};

export const deleteCar = async (id: string) => {
  const deleteRes = await api.delete(`/admin/car/delete/${id}`);

  return deleteRes;
};

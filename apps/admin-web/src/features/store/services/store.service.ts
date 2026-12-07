import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddStoreSchemaType,
  EditStoreSchemaType,
} from "../schemas/store.schema";

export const fetchAllStore = async (limit: number, page: number) => {
  try {
    const fetchAllRes = await api.get(
      `/admin/store/findall?limit=${limit}&page=${page}`,
    );

    return fetchAllRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const searchStore = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/store/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchStoreById = async (id: string) => {
  try {
    const fetchRes = await api.get(`/admin/store/find/${id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addStore = async (data: AddStoreSchemaType) => {
  try {
    const addRes = await api.post(`/admin/store/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editStore = async (id: string, data: EditStoreSchemaType) => {
  try {
    const editRes = await api.patch(`/admin/store/update/${id}`, data);

    return editRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteStore = async (id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/store/delete/${id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

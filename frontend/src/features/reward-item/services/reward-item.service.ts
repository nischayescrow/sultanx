import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddItemSchemaType,
  EditItemSchemaType,
} from "../schemas/reward-item.schema";

export const fetchAllItem = async (limit: number, page: number) => {
  try {
    const fetchAllRes = await api.get(
      `/admin/reward-item/findall?limit=${limit}&page=${page}`,
    );

    return fetchAllRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const searchItems = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/reward-item/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchItemId = async (item_id: string) => {
  try {
    const fetchRes = await api.get(
      `/admin/reward-item/find/${item_id}?all=true`,
    );

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addItem = async (data: AddItemSchemaType) => {
  try {
    const addRes = await api.post(`/admin/reward-item/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editItem = async (item_id: string, data: EditItemSchemaType) => {
  try {
    const editItemRes = await api.patch(
      `/admin/reward-item/update/${item_id}`,
      data,
    );

    return editItemRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteItem = async (item_id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/reward-item/delete/${item_id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

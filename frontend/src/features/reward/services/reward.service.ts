import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddMainRewardSchemaType,
  EditMainRewardSchemaType,
} from "../schemas/reward.schema";
import type { RewardDocType } from "../reward.type";

export const fetchAllRewards = async (limit: number, page: number) => {
  try {
    const fetchAllRes = await api.get(
      `/admin/reward/findall?limit=${limit}&page=${page}`,
    );

    return fetchAllRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const searchRewardDocs = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/reward/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchMainReward = async (item_id: string) => {
  try {
    const fetchRes = await api.get(`/admin/reward/find/${item_id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addMainReward = async (data: RewardDocType) => {
  try {
    const addRes = await api.post(`/admin/reward/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editMainReward = async (item_id: string, data: RewardDocType) => {
  try {
    const editItemRes = await api.patch(
      `/admin/reward/update/${item_id}`,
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

export const deleteMainReward = async (item_id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/reward/delete/${item_id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

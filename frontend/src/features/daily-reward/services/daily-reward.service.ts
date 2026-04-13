import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddRewardSchemaType,
  EditRewardSchemaType,
} from "../schemas/daily-reward.schema";
import type { CreatedRewardPayload } from "../types/daily-reward.type";

export const searchRewards = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/reward/daily-reward/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchRewardById = async (reward_id: string) => {
  try {
    const fetchRes = await api.get(
      `/admin/reward/daily-reward/find/${reward_id}`,
    );

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addReward = async (data: CreatedRewardPayload) => {
  try {
    const addRes = await api.post(`/admin/reward/daily-reward/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editReward = async (
  reward_id: string,
  data: EditRewardSchemaType,
) => {
  try {
    const editRes = await api.patch(
      `/admin/reward/daily-reward/update/${reward_id}`,
      data,
    );

    return editRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteReward = async (reward_id: string) => {
  try {
    const deleteRes = await api.delete(
      `/admin/reward/daily-reward/delete/${reward_id}`,
    );

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

import api from "../../../lib/api";
import type {
  AddRewardSchemaType,
  EditRewardSchemaType,
} from "../schemas/daily-reward.schema";

export const searchRewards = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/reward/daily-reward/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchRewardById = async (rewardId: string) => {
  const fetchRes = await api.get(
    `/admin/reward/daily-reward/find/${rewardId}`,
  );

  return fetchRes;
};

export const addReward = async (data: AddRewardSchemaType) => {
  const addRes = await api.post(`/admin/reward/daily-reward/create`, data);

  return addRes;
};

export const editReward = async (
  rewardId: string,
  data: EditRewardSchemaType,
) => {
  const editRes = await api.patch(
    `/admin/reward/daily-reward/update/${rewardId}`,
    data,
  );

  return editRes;
};

export const deleteReward = async (rewardId: string) => {
  const deleteRes = await api.delete(
    `/admin/reward/daily-reward/delete/${rewardId}`,
  );

  return deleteRes;
};

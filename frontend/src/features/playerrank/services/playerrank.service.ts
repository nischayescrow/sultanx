import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddRankSchemaType,
  EditRankSchemaType,
} from "../schemas/playerrank.schema";

export const fetchAllRank = async (limit: number, page: number) => {
  try {
    const fetchAllRes = await api.get(
      `/admin/playerrank/findall?limit=${limit}&page=${page}`,
    );

    return fetchAllRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const searchRanks = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/playerrank/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchRankById = async (mode_id: string) => {
  try {
    const fetchRes = await api.get(`/admin/playerrank/find/${mode_id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchRewardById = async (reward_id: string) => {
  try {
    const fetchRes = await api.get(`/admin/reward/find/${reward_id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addRank = async (data: AddRankSchemaType) => {
  try {
    const addRes = await api.post(`/admin/playerrank/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editRank = async (level_id: string, data: EditRankSchemaType) => {
  try {
    const editLevelRes = await api.patch(
      `/admin/playerrank/update/${level_id}`,
      data,
    );

    return editLevelRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteRank = async (level_id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/playerrank/delete/${level_id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

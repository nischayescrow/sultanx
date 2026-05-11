import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddAchmSchemaType,
  EditAchmSchemaType,
} from "../schemas/achievement.schema";

export const searchAchms = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/achievement/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchAchmById = async (mode_id: string) => {
  try {
    const fetchRes = await api.get(
      `/admin/achievement/find/${mode_id}?all=true`,
    );

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addAchm = async (data: AddAchmSchemaType) => {
  try {
    const addRes = await api.post(`/admin/achievement/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editAchm = async (level_id: string, data: EditAchmSchemaType) => {
  try {
    const editRes = await api.patch(
      `/admin/achievement/update/${level_id}`,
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

export const deleteAchm = async (level_id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/achievement/delete/${level_id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

import toast from "react-hot-toast";
import api from "../../../lib/api";

export const searchFeedbacks = async (
  text: string,
  limit: number,
  page: number,
) => {
  try {
    const searchRes = await api.get(
      `/admin/feedback/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchFeedbackById = async (mode_id: string) => {
  try {
    const fetchRes = await api.get(`/admin/feedback/find/${mode_id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addFeedback = async (data: any) => {
  try {
    const addRes = await api.post(`/admin/feedback/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editFeedback = async (level_id: string, data: any) => {
  try {
    const editRes = await api.patch(`/admin/feedback/update/${level_id}`, data);

    return editRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteFeedback = async (level_id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/feedback/delete/${level_id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

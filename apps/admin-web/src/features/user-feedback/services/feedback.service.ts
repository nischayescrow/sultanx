import api from "../../../lib/api";
import type { EditFeedbackPayload } from "../types/feedback.type";

export const searchFeedbacks = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/feedback/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchFeedbackById = async (id: string) => {
  const fetchRes = await api.get(`/admin/feedback/find/${id}`);

  return fetchRes;
};

export const addFeedback = async (data: unknown) => {
  const addRes = await api.post(`/admin/feedback/create`, data);

  return addRes;
};

export const editFeedback = async (
  id: string,
  data: EditFeedbackPayload,
) => {
  const editRes = await api.patch(`/admin/feedback/update/${id}`, data);

  return editRes;
};

export const deleteFeedback = async (id: string) => {
  const deleteRes = await api.delete(`/admin/feedback/delete/${id}`);

  return deleteRes;
};

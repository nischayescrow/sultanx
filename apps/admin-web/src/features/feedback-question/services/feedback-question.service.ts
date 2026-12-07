import api from "../../../lib/api";
import type {
  AddQuestionSchemaType,
  EditQuestionSchemaType,
} from "../schemas/feedback-question.schema";

export const searchQuestions = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchRes = await api.get(
    `/admin/feedback-question/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchRes;
};

export const fetchQuestionById = async (id: string) => {
  const fetchRes = await api.get(`/admin/feedback-question/find/${id}`);

  return fetchRes;
};

export const addQuestion = async (data: AddQuestionSchemaType) => {
  const addRes = await api.post(`/admin/feedback-question/create`, data);

  return addRes;
};

export const editQuestion = async (
  id: string,
  data: EditQuestionSchemaType,
) => {
  const editRes = await api.patch(`/admin/feedback-question/update/${id}`, data);

  return editRes;
};

export const deleteQuestion = async (id: string) => {
  const deleteRes = await api.delete(`/admin/feedback-question/delete/${id}`);

  return deleteRes;
};

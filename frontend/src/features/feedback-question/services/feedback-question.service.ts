import toast from "react-hot-toast";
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
  try {
    const searchLevelRes = await api.get(
      `/admin/feedback-question/search?text=${text}&limit=${limit}&page=${page}`,
    );

    return searchLevelRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchQuestionById = async (mode_id: string) => {
  try {
    const fetchLevelRes = await api.get(
      `/admin/feedback-question/find/${mode_id}?all=true`,
    );

    return fetchLevelRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addQuestion = async (data: AddQuestionSchemaType) => {
  try {
    const addRes = await api.post(`/admin/feedback-question/create`, data);

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editQuestion = async (
  level_id: string,
  data: EditQuestionSchemaType,
) => {
  try {
    const editLevelRes = await api.patch(
      `/admin/feedback-question/update/${level_id}`,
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

export const deleteQuestion = async (level_id: string) => {
  try {
    const deleteRes = await api.delete(
      `/admin/feedback-question/delete/${level_id}`,
    );

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

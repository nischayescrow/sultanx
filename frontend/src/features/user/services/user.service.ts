import api from "../../../lib/api";
import type { EmailSignUpPayloadType } from "../../auth/auth.type";
import type { EditUserSchemaType } from "../schemas/user.schema";

export const fetchAllUser = async (limit: number, page: number) => {
  const fetchAllUserRes = await api.get(
    `/admin/user/findAll?limit=${limit}&page=${page}`,
  );

  return fetchAllUserRes;
};

export const searchUsers = async (
  text: string,
  limit: number,
  page: number,
) => {
  const searchUserRes = await api.get(
    `/admin/user/search?text=${text}&limit=${limit}&page=${page}`,
  );

  return searchUserRes;
};

export const fetchUserById = async (userId: string) => {
  const fetchUserRes = await api.get(`/admin/user/find/${userId}`);

  return fetchUserRes;
};

/** Admin create user via email signup (EmailSignupDto is still snake_case). */
export const addUser = async (data: EmailSignUpPayloadType) => {
  const addRes = await api.post(`/admin/auth/signup/email`, data);

  return addRes;
};

export const editUser = async (userId: string, data: EditUserSchemaType) => {
  const editRes = await api.patch(`/admin/user/update/${userId}`, data);

  return editRes;
};

export const deleteUser = async (userId: string) => {
  const deleteRes = await api.delete(`/admin/user/delete/${userId}`);

  return deleteRes;
};

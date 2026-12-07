import api from "../../../lib/api";
import type { EditUserSchemaType } from "../schemas/user.schema";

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

/**
 * `reason` goes in the `X-Audit-Reason` header, not the body: UpdateUserDto takes no reason field
 * (the BFF refuses unknown keys), and the audit log (ADM-39) reads the header.
 */
export const editUser = async (
  userId: string,
  data: EditUserSchemaType,
  reason?: string,
) => {
  const editRes = await api.patch(`/admin/user/update/${userId}`, data, {
    headers: reason?.trim()
      ? { "X-Audit-Reason": encodeURIComponent(reason.trim().slice(0, 1000)) }
      : undefined,
  });

  return editRes;
};


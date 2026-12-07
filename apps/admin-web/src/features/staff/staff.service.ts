import api from "../../lib/api";

/** One staff account (ADM-47), shared role enum 1–7. */
export type StaffRow = {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  role: number;
  roleName: string;
  active: boolean;
  /** Start of the current session; null when signed out. */
  lastSignIn: string | null;
  /** Must set a new password at the next sign-in. */
  passwordReset: boolean;
};

export type NewStaff = {
  username: string;
  firstName: string;
  lastName: string;
  password: string;
  role: number;
};

export const fetchStaff = () => api.get<{ data: StaffRow[] }>("/admin/staff");

export const createStaff = (body: NewStaff) =>
  api.post<{ message: string }>("/admin/staff", body);

/** BF34b fix 25: name and sign-in username (audited). */
export const updateStaffProfile = (
  id: string,
  body: { firstName?: string; lastName?: string; username?: string },
) => api.patch<{ message: string }>(`/admin/staff/${id}`, body);

export const setStaffRole = (id: string, role: number) =>
  api.patch<{ message: string }>(`/admin/staff/${id}/role`, { role });

export const setStaffActive = (id: string, active: boolean) =>
  api.patch<{ message: string }>(`/admin/staff/${id}/status`, { active });

/** Returns a one-time password, shown once. */
export const resetStaffPassword = (id: string) =>
  api.post<{ message: string; data: { oneTimePassword: string } }>(
    `/admin/staff/${id}/reset-password`,
  );

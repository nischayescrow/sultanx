import api from "../../../lib/api";

export type SeasonDoc = {
  id: string;
  seasonId: number;
  name: string;
  startDate: string;
  endDate: string;
  timezone: string;
  weekDurationDays: number;
  totalWeeks: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type SeasonFullDoc = Omit<SeasonDoc, "name"> & {
  name: { en: string; ar?: string };
};

export const fetchAllSeasons = (limit: number, page: number) =>
  api.get(`/admin/season/findall?limit=${limit}&page=${page}`);

export const searchSeasons = (text: string, limit: number, page: number) =>
  api.get(
    `/admin/season/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );

export const fetchSeasonById = (id: string) =>
  api.get(`/admin/season/find/${id}`);

export const createSeason = (data: unknown) =>
  api.post(`/admin/season/create`, data);

export const updateSeason = (id: string, data: unknown) =>
  api.patch(`/admin/season/update/${id}`, data);

export const deleteSeason = (id: string) =>
  api.delete(`/admin/season/delete/${id}`);

export const activateSeason = (id: string) =>
  api.post(`/admin/season/activate/${id}`);

export const deactivateSeason = (id: string) =>
  api.post(`/admin/season/deactivate/${id}`);

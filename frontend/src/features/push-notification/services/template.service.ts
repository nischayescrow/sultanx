import api from "../../../lib/api";
import type { TemplateLocaleInput } from "../template.type";

export const fetchTemplateCatalog = () =>
  api.get(`/admin/push-notification/template/catalog`);

export const searchTemplates = (
  text: string,
  status: string,
  limit: number,
  page: number,
) =>
  api.get(
    `/admin/push-notification/template/search?text=${encodeURIComponent(text)}&status=${encodeURIComponent(status)}&limit=${limit}&page=${page}`,
  );

export const fetchReadyTemplates = () =>
  api.get(`/admin/push-notification/template/ready`);

export const fetchTemplate = (id: string) =>
  api.get(`/admin/push-notification/template/find/${id}`);

export const uploadTemplateImage = (file: File) => {
  const body = new FormData();
  body.append("file", file);
  return api.post(`/admin/push-notification/template/image`, body);
};

export const createTemplate = (data: {
  ntId: string;
  variant: string;
  locales: TemplateLocaleInput[];
}) => api.post(`/admin/push-notification/template/create`, data);

export const createTemplateVersion = (data: TemplateLocaleInput & {
  ntId: string;
  variant: string;
}) => api.post(`/admin/push-notification/template/version`, data);

export const submitTemplate = (data: { ntId: string; variant: string }) =>
  api.post(`/admin/push-notification/template/submit`, data);

export const archiveTemplate = (id: string) =>
  api.post(`/admin/push-notification/template/archive/${id}`);

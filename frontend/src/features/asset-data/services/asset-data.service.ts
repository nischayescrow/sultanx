import toast from "react-hot-toast";
import api from "../../../lib/api";
import type {
  AddAssetDataSchemaType,
  EditAssetDataSchemaType,
} from "../schemas/asset-data.schema";
import { toAssetDataPayload } from "../schemas/asset-data.schema";

export const fetchAllAssetData = async (limit: number, page: number) => {
  try {
    const fetchAllRes = await api.get(
      `/admin/asset-data/findall?limit=${limit}&page=${page}`,
    );

    return fetchAllRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const searchAssetData = async (data: {
  text?: string;
  limit?: number;
  page?: number;
  assetType?: string;
  currencyType?: number | string;
  rarity?: string;
  isActive?: boolean | string;
}) => {
  try {
    const params = new URLSearchParams();

    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined && value !== "all" && value !== "") {
        params.append(key, String(value));
      }
    });

    const query = params.toString();
    const searchUrl = query
      ? `/admin/asset-data/search?${query}`
      : `/admin/asset-data/search`;

    const searchRes = await api.get(searchUrl);

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const fetchAssetDataById = async (id: string) => {
  try {
    const fetchRes = await api.get(`/admin/asset-data/find/${id}`);

    return fetchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const addAssetData = async (data: AddAssetDataSchemaType) => {
  try {
    const addRes = await api.post(
      `/admin/asset-data/create`,
      toAssetDataPayload(data),
    );

    return addRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const editAssetData = async (
  id: string,
  data: EditAssetDataSchemaType,
) => {
  try {
    const editRes = await api.patch(
      `/admin/asset-data/update/${id}`,
      toAssetDataPayload(data),
    );

    return editRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

export const deleteAssetData = async (id: string) => {
  try {
    const deleteRes = await api.delete(`/admin/asset-data/delete/${id}`);

    return deleteRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error?.status !== 401 && error?.response?.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

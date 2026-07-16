import toast from "react-hot-toast";
import api from "../../../lib/api";

export const searchRooms = async (data: {
  limit?: number;
  page?: number;
  text?: string;
  gameMode?: string;
  status?: number;
  roomType?: number;
  isPrivateRoom?: boolean;
  finished?: boolean;
  startDate?: Date;
  endDate?: Date;
}) => {
  try {
    let searchUrl = `/admin/match-player-data/search-rooms`;

    Object.entries(data).map(([key, value], inx) => {
      if (value !== undefined && value !== "all" && value !== "") {
        searchUrl += inx == 0 ? `?${key}=${value}` : `&${key}=${value}`;
      }
    });

    console.log("searchUrl: ", searchUrl);

    const searchRes = await api.get(searchUrl);

    return searchRes;
  } catch (error: any) {
    console.log(error.status, error.response ? error.response.status : error);

    if (error.status !== 401 || error.response.status !== 401) {
      toast.error(error.response ? error.response.data.message : error.message);
    }
  }
};

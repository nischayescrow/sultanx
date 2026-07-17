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
  startDate?: Date | string;
  endDate?: Date | string;
}) => {
  const params = new URLSearchParams();

  Object.entries(data).forEach(([key, value]) => {
    if (value !== undefined && value !== "all" && value !== "") {
      params.append(key, String(value));
    }
  });

  const query = params.toString();
  const searchUrl = query
    ? `/admin/match-player-data/search-rooms?${query}`
    : `/admin/match-player-data/search-rooms`;

  const searchRes = await api.get(searchUrl);

  return searchRes;
};

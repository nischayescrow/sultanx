import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import SendNotification from "../features/push-notification/components/SendNotification";
import { fetchCampaign } from "../features/push-notification/services/push-notification.service";
import {
  apiError,
  type PushCampaign,
} from "../features/push-notification/push-notification.type";

const PushNotification = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const draftId = (location.state as { draftId?: string } | null)?.draftId;
  const [draft, setDraft] = useState<PushCampaign | null>(null);

  useEffect(() => {
    if (!draftId) return;
    fetchCampaign(draftId)
      .then((res) => setDraft(res.data.data))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
    navigate(".", { replace: true, state: null });
  }, [draftId, navigate]);

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Campaign builder</p>
        <p>
          Build a message from a submitted template for players, a group, a
          crew, all active users, or players who match a filter.
        </p>
      </div>
      <div className="px-6 pb-6">
        <SendNotification
          draft={draft}
          visible
          onQueued={() => navigate("/push-notifications/history")}
        />
      </div>
    </div>
  );
};

export default PushNotification;

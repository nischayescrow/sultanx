import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LuRefreshCcw } from "react-icons/lu";
import CampaignHistory from "../features/push-notification/components/CampaignHistory";
import type { PushCampaign } from "../features/push-notification/push-notification.type";

const NotificationHistory = () => {
  const navigate = useNavigate();
  const [refreshKey, setRefreshKey] = useState(0);

  const editDraft = (campaign: PushCampaign) => {
    navigate("/push-notifications", { state: { draftId: campaign.id } });
  };

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Campaign history</p>
          <p>Drafts, reviews, scheduled sends, and finished campaigns.</p>
        </div>
        <button
          type="button"
          className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
          onClick={() => setRefreshKey((value) => value + 1)}
        >
          <LuRefreshCcw />
          <span>Refresh</span>
        </button>
      </div>
      <div className="px-6 pb-6">
        <CampaignHistory refreshKey={refreshKey} onEditDraft={editDraft} />
      </div>
    </div>
  );
};

export default NotificationHistory;

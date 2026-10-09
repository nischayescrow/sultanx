import { useState } from "react";
import toast from "react-hot-toast";
import { LuRefreshCcw } from "react-icons/lu";
import CampaignHistory from "../features/push-notification/components/CampaignHistory";
import GroupManager from "../features/push-notification/components/GroupManager";
import SendNotification from "../features/push-notification/components/SendNotification";
import { fetchCampaign } from "../features/push-notification/services/push-notification.service";
import {
  apiError,
  type PushCampaign,
} from "../features/push-notification/push-notification.type";

const tabs = ["Send", "Groups", "History"];

const PushNotification = () => {
  const [tab, setTab] = useState(0);
  const [draft, setDraft] = useState<PushCampaign | null>(null);
  const [historyKey, setHistoryKey] = useState(0);

  const editDraft = async (campaign: PushCampaign) => {
    try {
      const res = await fetchCampaign(campaign.id);
      setDraft(res.data.data);
      setTab(0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Push notifications</p>
          <p>
            Send a message from a submitted template to players, a group, a
            crew, all active users, or players who match a filter
          </p>
        </div>
        <button
          type="button"
          className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
          onClick={() => setHistoryKey((value) => value + 1)}
        >
          <LuRefreshCcw />
          <span>Refresh</span>
        </button>
      </div>

      <div className="px-6 pb-6 flex flex-col gap-4">
        <div className="flex gap-2">
          {tabs.map((label, index) => (
            <button
              key={label}
              type="button"
              className={`px-4 py-2 rounded-md text-sm font-semibold ${
                tab === index ? "bg-primary text-white" : "bg-slate-100"
              }`}
              onClick={() => setTab(index)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={tab === 0 ? "" : "hidden"}>
          <SendNotification
            draft={draft}
            visible={tab === 0}
            onQueued={() => {
              setHistoryKey((value) => value + 1);
              setTab(2);
            }}
          />
        </div>
        {tab === 1 && <GroupManager key={historyKey} />}
        {tab === 2 && (
          <CampaignHistory
            refreshKey={historyKey}
            onEditDraft={(campaign) => void editDraft(campaign)}
          />
        )}
      </div>
    </div>
  );
};

export default PushNotification;

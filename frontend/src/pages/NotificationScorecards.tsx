import CampaignScorecards from "../features/push-notification/components/CampaignScorecards";

const NotificationScorecards = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Campaign scorecards</p>
        <p>Delivery and skip counts for a measured campaign.</p>
      </div>
      <div className="px-6 pb-6">
        <CampaignScorecards />
      </div>
    </div>
  );
};

export default NotificationScorecards;

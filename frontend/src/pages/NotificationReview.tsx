import CampaignReview from "../features/push-notification/components/CampaignReview";

const NotificationReview = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Review and approve</p>
          <p>
            Approval is what queues a campaign. A future time stays scheduled.
            An empty or past time starts sending.
          </p>
        </div>
      </div>
      <div className="px-6 pb-6">
        <CampaignReview />
      </div>
    </div>
  );
};

export default NotificationReview;

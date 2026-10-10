import RunningCampaigns from "../features/push-notification/components/RunningCampaigns";

const NotificationMonitor = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Running campaigns</p>
        <p>Pause a send or resume it after the kill switch is on.</p>
      </div>
      <div className="px-6 pb-6">
        <RunningCampaigns />
      </div>
    </div>
  );
};

export default NotificationMonitor;

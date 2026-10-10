import CampaignCalendar from "../features/push-notification/components/CampaignCalendar";

const NotificationCalendar = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Calendar</p>
        <p>Scheduled campaigns, Ramadan dates, drop night, and season end.</p>
      </div>
      <div className="px-6 pb-6">
        <CampaignCalendar />
      </div>
    </div>
  );
};

export default NotificationCalendar;

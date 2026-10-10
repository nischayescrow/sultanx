import EmergencyStop from "../features/push-notification/components/EmergencyStop";

const NotificationEmergency = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Emergency</p>
        <p>
          Stopping sends blocks every campaign, including tests. Turning it
          back on lets waiting campaigns continue. A reason is required.
        </p>
      </div>
      <div className="px-6 pb-6">
        <EmergencyStop />
      </div>
    </div>
  );
};

export default NotificationEmergency;

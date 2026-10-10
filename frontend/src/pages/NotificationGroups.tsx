import GroupManager from "../features/push-notification/components/GroupManager";

const NotificationGroups = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Player groups</p>
        <p>Named lists of players you can select in the campaign builder.</p>
      </div>
      <div className="px-6 pb-6">
        <GroupManager />
      </div>
    </div>
  );
};

export default NotificationGroups;

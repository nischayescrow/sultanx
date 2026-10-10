import CategoryHealth from "../features/push-notification/components/CategoryHealth";

const NotificationCategoryHealth = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Category health</p>
        <p>Sends, kill-switch state, and quiet-hour skips by category.</p>
      </div>
      <div className="px-6 pb-6">
        <CategoryHealth />
      </div>
    </div>
  );
};

export default NotificationCategoryHealth;

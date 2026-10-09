import TemplateLibrary from "../features/push-notification/components/TemplateLibrary";

const NotificationTemplates = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Notification templates</p>
          <p>
            Versioned English and Arabic copy for each notification type.
            Submit for review once both languages are drafts.
          </p>
        </div>
      </div>
      <div className="px-6 pb-6">
        <TemplateLibrary />
      </div>
    </div>
  );
};

export default NotificationTemplates;

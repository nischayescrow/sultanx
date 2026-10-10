import GuardrailConfig from "../features/push-notification/components/GuardrailConfig";

const NotificationGuardrails = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Guardrails</p>
        <p>
          Category stops take effect on the next batch. The worker applies the
          caps, quiet hours, and the Ramadan window.
        </p>
      </div>
      <div className="px-6 pb-6">
        <GuardrailConfig />
      </div>
    </div>
  );
};

export default NotificationGuardrails;

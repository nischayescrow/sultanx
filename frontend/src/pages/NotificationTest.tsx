import TestSend from "../features/push-notification/components/TestSend";

const NotificationTest = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Test and preview</p>
        <p>
          Fill the template, check the English and Arabic mock and the Firebase
          payload, then send to a team phone. A test is marked so it stays out
          of scorecards.
        </p>
      </div>
      <div className="px-6 pb-6">
        <TestSend />
      </div>
    </div>
  );
};

export default NotificationTest;

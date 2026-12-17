import AdminAuditLog from "../features/audit/components/AdminAuditLog";

const AuditLog = () => {
  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">Audit log</p>
        <p>
          Every staff change in the admin and the game server: who, when, why,
          and the old and new values.
        </p>
        <p className="text-sm text-slate-500">
          Kept permanently. Admin and Lead only (open and export).
        </p>
      </div>
      <div className="px-6 pb-6">
        <AdminAuditLog />
      </div>
    </div>
  );
};

export default AuditLog;

export const canPush = (role: number | null | undefined, action: string) => {
  if (role == null || role === 1) return true;
  const read = role === 2 || role === 3 || role === 4 || role === 5;
  if (action === "read") return read;
  if (action === "approve") return role === 5;
  if (action === "emergency" || action === "guardrailWrite") return false;
  if (action === "reschedule" || action === "pause") return role === 2;
  if (
    action === "writeCampaign" ||
    action === "writeTemplate" ||
    action === "groupWrite" ||
    action === "test"
  ) {
    return role === 2 || role === 3;
  }
  return false;
};

export const isPushOnlyRole = (role: number | null | undefined) =>
  role === 2 || role === 3 || role === 4 || role === 5;

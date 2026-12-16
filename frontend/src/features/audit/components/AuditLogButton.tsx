import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import type { RootState } from "../../../store/store";
import { canAccess } from "../../../lib/access/permissions";

/**
 * "Audit log" link at the top of a page. BF68 item 8: the audit log is Admin
 * and Lead only, so the button is not drawn for any other role (it would lead
 * to a refusal). The page and the API refuse them as well.
 */
const AuditLogButton = ({ size }: { size?: "small" }) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  if (!canAccess(role, "audit")) return null;
  return (
    <Button component={Link} to="/audit" variant="outlined" size={size}>
      Audit log
    </Button>
  );
};

export default AuditLogButton;

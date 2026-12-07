import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import type { RootState } from "../../../store/store";
import { canAccess } from "../../../lib/access/permissions";

/** Header link buttons the Admin canvas config boards draw (ADM-41–45, 49). */
export type HeaderLinkKey = "audit" | "season" | "catalog";

const LINKS: Record<HeaderLinkKey, { to: string; label: string; area?: "audit" }> = {
  audit: { to: "/audit", label: "Audit log", area: "audit" },
  season: { to: "/season-calendar", label: "Season calendar" },
  catalog: { to: "/item-catalog", label: "Item catalog" },
};

/** Row of outlined link buttons at the top of a config page. */
const HeaderLinks = ({ links }: { links: HeaderLinkKey[] }) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  return (
    <div className="flex flex-wrap gap-2 justify-end">
      {links
        .filter((key) => !LINKS[key].area || canAccess(role, LINKS[key].area))
        .map((key) => (
          <Button key={key} component={Link} to={LINKS[key].to} variant="outlined">
            {LINKS[key].label}
          </Button>
        ))}
    </div>
  );
};

export default HeaderLinks;

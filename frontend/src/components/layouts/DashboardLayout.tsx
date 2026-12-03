import { useEffect, useState, type ReactNode } from "react";
import { RxHamburgerMenu } from "react-icons/rx";
import { IoPersonOutline } from "react-icons/io5";
import { GoArrowRight } from "react-icons/go";
import MenuItem from "@mui/material/MenuItem";
import Menu from "@mui/material/Menu";
import Avatar from "@mui/material/Avatar";
import { IoIosArrowDown } from "react-icons/io";
import { IoLogOutOutline } from "react-icons/io5";
import { MdOutlineAdminPanelSettings } from "react-icons/md";
import { NavLink, matchPath, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "../../store/store";
import { removeUser } from "../../features/user/user.slice";
import { logout } from "../../features/auth/services/auth.service";
import { startLoading, stopLoading } from "../common/loader/loader.slice";
import toast from "react-hot-toast";
import Tooltip from "@mui/material/Tooltip";
import {
  firstPathFor,
  navForRole,
  type NavGroup,
  type NavItem,
} from "../../lib/navigation/nav.config";
import { STAFF_ROLE_LABELS, canAccess } from "../../lib/access/permissions";

/** Server clock line (boards: "Server clock · Asia/Riyadh · [DATE · TIME]"). */
const riyadhClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Riyadh",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const clockText = (d: Date) => {
  const parts = Object.fromEntries(riyadhClock.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.day} ${parts.month} ${parts.year} · ${parts.hour}:${parts.minute}`;
};

const ServerClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return <span className="sx-clock">Server clock · Asia/Riyadh · {clockText(now)}</span>;
};

const isOnPath = (pathname: string, item: NavItem) =>
  !!matchPath({ path: item.to, end: item.end ?? true }, pathname);

const groupHasPath = (group: NavGroup, pathname: string) =>
  group.items.some((item) => isOnPath(pathname, item));

// Below this width the menu opens over the page (tablet / phone) instead of pushing it.
const NARROW_QUERY = "(max-width: 900px)";
const isNarrow = () =>
  typeof window !== "undefined" && window.matchMedia(NARROW_QUERY).matches;

const DashboardLayout = ({ children }: { children: ReactNode }) => {
  // Redux user state
  const userData = useSelector((state: RootState) => state.user.data);

  //component state
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();
  const [narrow, setNarrow] = useState(isNarrow);
  const [openSideBar, setOpenSideBar] = useState(() => !isNarrow());
  const [userMenu, setUserMenu] = useState<null | HTMLElement>(null);
  // Sidebar only: items flagged `hidden` stay routable and protected (QA-011 / QA-017).
  const groups = navForRole(userData?.role)
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.hidden) }))
    .filter((group) => group.items.length > 0);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  // Open the group that holds the current page.
  const role = userData?.role;
  const roleLabel = role != null ? STAFF_ROLE_LABELS[role] : undefined;
  const fullName =
    [userData?.firstName, userData?.lastName].filter(Boolean).join(" ") || roleLabel || "Staff";
  useEffect(() => {
    const current = navForRole(role).find((group) =>
      groupHasPath(group, location.pathname),
    );
    if (current) setOpenGroups((prev) => ({ ...prev, [current.id]: true }));
  }, [location.pathname, role]);

  // Follow the screen width: wide = menu open beside the page, narrow = rail + overlay menu.
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = (e: MediaQueryListEvent) => {
      setNarrow(e.matches);
      setOpenSideBar(!e.matches);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // On a narrow screen, picking a page closes the overlay menu.
  useEffect(() => {
    if (isNarrow()) setOpenSideBar(false);
  }, [location.pathname]);

  const overlay = narrow && openSideBar;

  const toggleGroup = (id: string) => {
    if (!openSideBar) {
      setOpenSideBar(true);
      setOpenGroups((prev) => ({ ...prev, [id]: true }));
      return;
    }
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openUserMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    setUserMenu(event.currentTarget);
  };
  const closeUserMenu = () => {
    setUserMenu(null);
  };

  const toggleSideBar = () => {
    setOpenSideBar((prev) => !prev);
  };

  const handleLogout = async () => {
    try {
      dispatch(startLoading());
      await logout();
      closeUserMenu();
      dispatch(removeUser());
      navigate("/", { replace: true });
    } catch (error: any) {
      console.log(error);
      toast.error(error.response ? error.response.data.message : error.message);
    } finally {
      setTimeout(() => dispatch(stopLoading()), 500);
    }
  };

  const iconSize = {
    width: openSideBar ? "20px" : "24px",
    height: openSideBar ? "20px" : "24px",
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Top bar (adm.css .adm-top): brand, server clock, user + role */}
      <header className="sx-top">
        <button
          type="button"
          className="sx-iconbtn"
          aria-label={openSideBar ? "Collapse menu" : "Expand menu"}
          onClick={toggleSideBar}
        >
          {openSideBar ? <RxHamburgerMenu /> : <GoArrowRight />}
        </button>
        <NavLink to={firstPathFor(role)} className="sx-brand">
          <b>SULTAN X</b>
          <span>Admin</span>
        </NavLink>
        <span className="flex-1" />
        <ServerClock />
        <button
          type="button"
          id="basic-button"
          aria-controls={Boolean(userMenu) ? "basic-menu" : undefined}
          aria-haspopup="true"
          aria-expanded={Boolean(userMenu) ? "true" : undefined}
          onClick={openUserMenu}
          className="sx-user"
          aria-label={`Account: ${fullName}${roleLabel ? ` (${roleLabel})` : ""}`}
          title={`${fullName}${roleLabel ? ` · ${roleLabel}` : ""}`}
        >
          {/* User icon; the menu opens the profile card + Logout (Kanak, UX2). */}
          <Avatar
            alt="Admin photo"
            src={userData?.picture ?? undefined}
            sx={{ width: 36, height: 36 }}
          >
            <IoPersonOutline />
          </Avatar>
        </button>
        <Menu
          id="basic-menu"
          anchorEl={userMenu}
          open={Boolean(userMenu)}
          onClose={closeUserMenu}
          anchorOrigin={{
            vertical: "bottom",
            horizontal: "right",
          }}
          transformOrigin={{
            vertical: "top",
            horizontal: "right",
          }}
        >
          {/* Profile card: who is signed in and how the password works (ADM-01 / ADM-47). */}
          <div className="sx-prof" role="presentation">
            <div className="flex items-center gap-3">
              <Avatar alt="" src={userData?.picture ?? undefined} sx={{ width: 44, height: 44 }}>
                <IoPersonOutline />
              </Avatar>
              <div className="min-w-0">
                <p className="sx-prof-name">{fullName}</p>
                {roleLabel && <span className="sx-bdg">{roleLabel}</span>}
              </div>
            </div>
            <div className="sx-prof-row">
              <span>Password</span>
              <p>
                Asked again for kill switches and approvals. To change it, an Admin resets it in Staff and roles,
                then you choose a new one at your next sign-in.
              </p>
            </div>
          </div>
          {canAccess(role, "staff") && (
            <MenuItem
              onClick={() => {
                closeUserMenu();
                navigate("/staff");
              }}
              sx={{ gap: 1 }}
            >
              <MdOutlineAdminPanelSettings aria-hidden /> Staff and roles
            </MenuItem>
          )}
          <MenuItem onClick={handleLogout} sx={{ gap: 1 }}>
            <IoLogOutOutline aria-hidden /> Logout
          </MenuItem>
        </Menu>
      </header>

      <div className="flex-1 flex overflow-hidden relative">
        {overlay && (
          <div
            className="sx-scrim"
            aria-hidden="true"
            onClick={() => setOpenSideBar(false)}
          />
        )}
        {/* Nav (adm.css .adm-nav), grouped by GDD domain (lib/navigation/nav.config.ts) */}
        <nav
          aria-label="Admin sections"
          className={`sx-nav flex-none overflow-y-auto ${openSideBar ? "p-4" : "px-2 py-4"} ${overlay ? "sx-nav-over" : ""}`}
          style={{
            width: openSideBar ? "min(17.5rem, 85vw)" : "4rem",
            transition: "width 0.5s ease-in-out",
          }}
        >
          <ul className="flex flex-col gap-1">
            {groups.map((group) => {
              const active = groupHasPath(group, location.pathname);

              // Overview is a single page: show it as a plain link.
              if (group.id === "overview" && group.items.length === 1) {
                const item = group.items[0];
                const Icon = item.icon;
                return (
                  <li key={group.id}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) => `sx-grp ${isActive ? "open" : ""}`}
                    >
                      <Tooltip title={item.label} placement="right" arrow>
                        <Icon className="min-w-5 min-h-5" style={iconSize} />
                      </Tooltip>
                      {openSideBar && <span>{item.label}</span>}
                    </NavLink>
                  </li>
                );
              }

              const GroupIcon = group.icon;
              const open = openSideBar && !!openGroups[group.id];
              return (
                <li key={group.id}>
                  <Tooltip title={group.label} placement="right" arrow>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggleGroup(group.id)}
                      className={`sx-grp w-full ${active ? "open" : ""} ${active && !openSideBar ? "cur" : ""}`}
                    >
                      <GroupIcon className="min-w-5 min-h-5" style={iconSize} />
                      {openSideBar && (
                        <>
                          <span className="flex-1 text-left">{group.label}</span>
                          <IoIosArrowDown
                            className={`sx-c transition-transform ${open ? "rotate-180" : ""}`}
                          />
                        </>
                      )}
                    </button>
                  </Tooltip>
                  {open && (
                    <ul className="mt-1 mb-2 flex flex-col gap-1">
                      {group.items.map((item) => (
                        <li key={item.to}>
                          <NavLink
                            to={item.to}
                            end={item.end}
                            className={({ isActive }) => `sx-it ${isActive ? "on" : ""}`}
                          >
                            {item.label}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Main */}
        <main className="sx-main flex-1 overflow-y-auto flex flex-col relative">{children}</main>
      </div>
    </div>
  );
};

export default DashboardLayout;

import { useEffect, useState, type ReactNode } from "react";
import { RxHamburgerMenu } from "react-icons/rx";
import { IoCarSport, IoSearch } from "react-icons/io5";
import { GoArrowRight } from "react-icons/go";
import MenuItem from "@mui/material/MenuItem";
import Menu from "@mui/material/Menu";
import Avatar from "@mui/material/Avatar";
import { IoIosArrowDown } from "react-icons/io";
import { NavLink, matchPath, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "../../store/store";
import { removeUser } from "../../features/user/user.slice";
import { logout } from "../../features/auth/services/auth.service";
import { startLoading, stopLoading } from "../common/loader/loader.slice";
import toast from "react-hot-toast";
import Tooltip from "@mui/material/Tooltip";
import {
  navForRole,
  type NavGroup,
  type NavItem,
} from "../../lib/navigation/nav.config";

const isOnPath = (pathname: string, item: NavItem) =>
  !!matchPath({ path: item.to, end: item.end ?? true }, pathname);

const groupHasPath = (group: NavGroup, pathname: string) =>
  group.items.some((item) => isOnPath(pathname, item));

const DashboardLayout = ({ children }: { children: ReactNode }) => {
  // Redux user state
  const userData = useSelector((state: RootState) => state.user.data);

  //component state
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();
  const [openSideBar, setOpenSideBar] = useState(true);
  const [userMenu, setUserMenu] = useState<null | HTMLElement>(null);
  const groups = navForRole(userData?.role);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  // Open the group that holds the current page.
  const role = userData?.role;
  useEffect(() => {
    const current = navForRole(role).find((group) =>
      groupHasPath(group, location.pathname),
    );
    if (current) setOpenGroups((prev) => ({ ...prev, [current.id]: true }));
  }, [location.pathname, role]);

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

  const handleDefaultSearch = () => {};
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
    <div className={`flex-1 flex overflow-y-auto`}>
      {/* Sidebar */}
      <div className="border-r border-r-slate-200 flex flex-col">
        {/* Logo */}
        <div
          className="h-17 border-b border-b-slate-200 flex justify-center items-center overflow-hidden text-primary"
          style={{
            width: openSideBar ? "auto" : "64px",
            transition: "width 0.5s ease",
          }}
        >
          {openSideBar ? (
            <p className="font-bold text-2xl flex items-center gap-2">
              <IoCarSport className="w-9 h-9" />
              <span>Sultan X</span>
            </p>
          ) : (
            <p className="font-bold text-2xl text-center">SX</p>
          )}
        </div>

        {/* Links, grouped by GDD domain (lib/navigation/nav.config.ts) */}
        <div
          className={`flex-1 overflow-y-auto ${openSideBar ? "p-4" : "px-3 py-4"}`}
          style={{
            width: openSideBar ? "255px" : "64px",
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
                      className={({ isActive }) =>
                        `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                      }
                    >
                      <Tooltip title={item.label} placement="right" arrow>
                        <Icon className="text-xl min-w-5 min-h-5" style={iconSize} />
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
                      className={`w-full p-2 flex gap-2 items-center rounded-md text-sm font-semibold ${
                        active && !openSideBar
                          ? "bg-primary text-white"
                          : active
                            ? "text-primary"
                            : "text-black"
                      }`}
                    >
                      <GroupIcon className="text-xl min-w-5 min-h-5" style={iconSize} />
                      {openSideBar && (
                        <>
                          <span className="flex-1 text-left">{group.label}</span>
                          <IoIosArrowDown
                            className={`transition-transform ${open ? "rotate-180" : ""}`}
                          />
                        </>
                      )}
                    </button>
                  </Tooltip>
                  {open && (
                    <ul className="mt-1 flex flex-col gap-1 border-l border-slate-200 ml-4 pl-2">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.to}>
                            <NavLink
                              to={item.to}
                              end={item.end}
                              className={({ isActive }) =>
                                `w-full p-2 flex gap-2 items-center rounded-md text-sm font-semibold ${
                                  isActive ? "bg-primary text-white" : "text-black"
                                }`
                              }
                            >
                              <Icon className="text-lg min-w-4 min-h-4" />
                              <span>{item.label}</span>
                            </NavLink>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Dashboard main */}
      <div className="flex-1 overflow-y-auto flex flex-col relative">
        {/* Navbar */}
        <div
          className="sticky top-0 right-0 left-0 z-10 bg-white  min-h-17 max-h-17 flex justify-between px-4 border-b 
        border-b-slate-200"
        >
          {/* Search */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              className="p-2 rounded-sm cursor-pointer text-2xl hover:scale-110"
              onClick={toggleSideBar}
            >
              {openSideBar ? <RxHamburgerMenu /> : <GoArrowRight />}
            </button>

            <form>
              <div className="">
                <div className="relative">
                  <input
                    type="text"
                    onChange={handleDefaultSearch}
                    className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
                    placeholder="Search..."
                  />

                  <button
                    type="button"
                    className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
                  >
                    <IoSearch className="text-lg" />
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* User dropdown */}
          <div className="">
            <button
              type="button"
              id="basic-button"
              aria-controls={Boolean(userMenu) ? "basic-menu" : undefined}
              aria-haspopup="true"
              aria-expanded={Boolean(userMenu) ? "true" : undefined}
              onClick={openUserMenu}
              className="h-full px-2 cursor-pointer flex items-center gap-2 text-sm"
            >
              <Avatar
                alt="Admin photo"
                src={userData?.picture ?? undefined}
                sx={{ width: 30, height: 30 }}
              />
              <p className="font-semibold flex items-center gap-1">
                <span className="capitalize">
                  {userData?.firstName ?? "Admin"}
                </span>
              </p>
              <IoIosArrowDown className="" />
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
                horizontal: "left",
              }}
            >
              <MenuItem onClick={handleLogout}>Logout</MenuItem>
            </Menu>
          </div>
        </div>

        {children}

        <div className="min-h-17 max-h-17 flex justify-between items-center px-6 border-t border-t-slate-200">
          <p>2026 &copy; Sultan X.</p>
          <p>Developed by Escrow infotech ltd.</p>
        </div>
      </div>
    </div>
  );
};

export default DashboardLayout;

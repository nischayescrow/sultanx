import { useEffect, useState, type ReactNode } from "react";
import { RxHamburgerMenu } from "react-icons/rx";
import { IoCarSport, IoGameController, IoSearch } from "react-icons/io5";
import { GoArrowRight } from "react-icons/go";
import MenuItem from "@mui/material/MenuItem";
import Menu from "@mui/material/Menu";
import Avatar from "@mui/material/Avatar";
import { IoIosArrowDown, IoMdSettings } from "react-icons/io";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { LuLayoutDashboard } from "react-icons/lu";
import { HiUserGroup, HiUsers } from "react-icons/hi";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "../../store/store";
import { removeUser } from "../../features/user/user.slice";
import { isPushOnlyRole } from "../../features/push-notification/push-access";
import { logout } from "../../features/auth/services/auth.service";
import { startLoading, stopLoading } from "../common/loader/loader.slice";
import toast from "react-hot-toast";
import Tooltip from "@mui/material/Tooltip";
import { RiPoliceBadgeFill } from "react-icons/ri";
import { FaCubes, FaGift, FaStore } from "react-icons/fa";
import {
  MdOutlineAssessment,
  MdOutlineCalendarMonth,
  MdOutlineGroups,
  MdOutlineHealthAndSafety,
  MdOutlineSpeed,
  MdDirectionsCar,
  MdFeedback,
  MdGavel,
  MdInventory2,
  MdLeaderboard,
  MdNotifications,
  MdOutlinePeople,
  MdOutlineSend,
  MdOutlineViewList,
  MdOutlineAssignment,
  MdOutlineFactCheck,
  MdOutlineHistory,
  MdOutlinePhoneAndroid,
  MdOutlinePolicy,
  MdOutlineWarningAmber,
  MdOutlineMeetingRoom,
  MdTune,
  MdOutlineQuiz,
} from "react-icons/md";
import { GiAchievement, GiPodiumWinner, GiTrophy } from "react-icons/gi";
import { TbCalendarEvent, TbLicense } from "react-icons/tb";
import type { IconType } from "react-icons";

const pushPages: { to: string; label: string; end?: boolean; icon: IconType }[] = [
  { to: "/push-notifications", label: "Campaign builder", end: true, icon: MdOutlineSend },
  { to: "/push-notifications/groups", label: "Player groups", icon: MdOutlinePeople },
  { to: "/push-notifications/history", label: "Campaign history", icon: MdOutlineViewList },
  { to: "/push-notifications/templates", label: "Template library", icon: MdOutlineAssignment },
  { to: "/push-notifications/review", label: "Review", icon: MdOutlineFactCheck },
  { to: "/push-notifications/test", label: "Test send", icon: MdOutlinePhoneAndroid },
  { to: "/push-notifications/emergency", label: "Emergency stop", icon: MdOutlineWarningAmber },
  { to: "/push-notifications/guardrails", label: "Guardrails", icon: MdOutlinePolicy },
  { to: "/push-notifications/audit", label: "Audit log", icon: MdOutlineHistory },
  { to: "/push-notifications/segments", label: "Segments", icon: MdOutlineGroups },
  { to: "/push-notifications/calendar", label: "Calendar", icon: MdOutlineCalendarMonth },
  { to: "/push-notifications/monitor", label: "Monitor", icon: MdOutlineSpeed },
  { to: "/push-notifications/scorecards", label: "Scorecards", icon: MdOutlineAssessment },
  { to: "/push-notifications/category-health", label: "Category health", icon: MdOutlineHealthAndSafety },
];

const DashboardLayout = ({ children }: { children: ReactNode }) => {
  // Redux user state
  const userData = useSelector((state: RootState) => state.user.data);

  //component state
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();
  const [openSideBar, setOpenSideBar] = useState(true);
  const [userMenu, setUserMenu] = useState<null | HTMLElement>(null);
  const onPushPage = location.pathname.startsWith("/push-notifications");
  const pushOnly = isPushOnlyRole(userData?.role);
  const [pushOpen, setPushOpen] = useState(onPushPage);

  useEffect(() => {
    if (onPushPage) setPushOpen(true);
  }, [onPushPage]);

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
      const logoutRes = await logout();

      console.log("logoutRes: ", logoutRes);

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
              <span>DriftKing</span>
            </p>
          ) : (
            <p className="font-bold text-2xl text-center">DK</p>
          )}
        </div>

        {/* Links */}
        <div
          className={`flex-1 overflow-y-auto ${openSideBar ? "p-4" : "px-3 py-4"}`}
          style={{
            width: openSideBar ? "255px" : "64px",
            transition: "width 0.5s ease-in-out",
          }}
        >
          <ul className="flex flex-col gap-1">
            {!pushOnly && (
            <>
            {/* Dashboard */}
            <li>
              <NavLink
                to="/dashboard"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm 
                font-semibold`
                }
              >
                <Tooltip title="Dashboard" placement="right" arrow>
                  <LuLayoutDashboard
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>

                {openSideBar && <span>Dashboard</span>}
              </NavLink>
            </li>
            {/* Achievement */}
            <li>
              <NavLink
                to="/achievement"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Achievement" placement="right" arrow>
                  <GiAchievement
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Achievements</span>}
              </NavLink>
            </li>
            {/* Cars */}
            <li>
              <NavLink
                to="/cars"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Cars" placement="right" arrow>
                  <IoCarSport
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Cars</span>}
              </NavLink>
            </li>
            {/* Client config */}
            <li>
              <NavLink
                to="/client-config"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm 
                font-semibold`
                }
              >
                <Tooltip title="Client config" placement="right" arrow>
                  <IoMdSettings
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>

                {openSideBar && <span>Client Config</span>}
              </NavLink>
            </li>
            {/* Custom Rooms */}
            <li>
              <NavLink
                to="/custom-room"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Custom Rooms" placement="right" arrow>
                  <MdOutlineMeetingRoom
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Custom Rooms</span>}
              </NavLink>
            </li>
            {/* Daily Rewards */}
            <li>
              <NavLink
                to="/daily-reward"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Daily Rewards" placement="right" arrow>
                  <FaGift
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Daily Rewards</span>}
              </NavLink>
            </li>
            {/* Feedback questions */}
            <li>
              <NavLink
                to="/feedback-question"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Feedback questions" placement="right" arrow>
                  <MdOutlineQuiz
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Feedback Questions</span>}
              </NavLink>
            </li>
            {/* Game modes */}
            <li>
              <NavLink
                to="/gamemodes"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Game modes" placement="right" arrow>
                  <IoGameController
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Game Modes</span>}
              </NavLink>
            </li>
            {/* Player levels */}
            <li>
              <NavLink
                to="/playerlevels"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Player levels" placement="right" arrow>
                  <RiPoliceBadgeFill
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Player Levels</span>}
              </NavLink>
            </li>
            {/* Player Rank */}
            <li>
              <NavLink
                to="/playerranks"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Player Ranks" placement="right" arrow>
                  <MdLeaderboard
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Player Ranks</span>}
              </NavLink>
            </li>
            {/* Game Data */}
            <li>
              <NavLink
                to="/game-data"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Game Data" placement="right" arrow>
                  <MdInventory2
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Game Data</span>}
              </NavLink>
            </li>
            {/* Asset Data */}
            <li>
              <NavLink
                to="/asset-data"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Asset Data" placement="right" arrow>
                  <FaCubes
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Asset Data</span>}
              </NavLink>
            </li>
            {/* Score Config */}
            <li>
              <NavLink
                to="/score-config"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Score Config" placement="right" arrow>
                  <GiTrophy
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Score Config</span>}
              </NavLink>
            </li>
            {/* Rank Config */}
            <li>
              <NavLink
                to="/rank-config"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Rank Config" placement="right" arrow>
                  <RiPoliceBadgeFill
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Rank Config</span>}
              </NavLink>
            </li>
            {/* Challenges */}
            <li>
              <NavLink
                to="/challenges"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Challenges" placement="right" arrow>
                  <GiPodiumWinner
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Challenges</span>}
              </NavLink>
            </li>
            {/* Car Grab Config */}
            <li>
              <NavLink
                to="/car-grab-config"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Car Grab Config" placement="right" arrow>
                  <MdDirectionsCar
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Car Grab Config</span>}
              </NavLink>
            </li>
            {/* Missions */}
            <li>
              <NavLink
                to="/missions"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Missions" placement="right" arrow>
                  <MdOutlineAssignment
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Missions</span>}
              </NavLink>
            </li>
            {/* Store */}
            <li>
              <NavLink
                to="/store"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Store" placement="right" arrow>
                  <FaStore
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Store</span>}
              </NavLink>
            </li>
            {/* Seasons */}
            <li>
              <NavLink
                to="/seasons"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Seasons" placement="right" arrow>
                  <TbCalendarEvent
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Seasons</span>}
              </NavLink>
            </li>
            {/* Plate Auction */}
            <li>
              <NavLink
                to="/plate-auction"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Plate Auction" placement="right" arrow>
                  <MdGavel
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Plate Auction</span>}
              </NavLink>
            </li>
            {/* Plate Lease */}
            <li>
              <NavLink
                to="/plate-lease"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Plate Leases" placement="right" arrow>
                  <TbLicense
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Plate Leases</span>}
              </NavLink>
            </li>
            {/* User Feedback */}
            <li>
              <NavLink
                to="/user-feedback"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="User Feedbacks" placement="right" arrow>
                  <MdFeedback
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>User Feedbacks</span>}
              </NavLink>
            </li>
            {/* Users */}
            <li>
              <NavLink
                to="/users"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm 
                font-semibold`
                }
              >
                <Tooltip title="Users" placement="right" arrow>
                  <HiUsers
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>

                {openSideBar && <span>Users</span>}
              </NavLink>
            </li>
            </>
            )}
            <li>
              <Tooltip title="Push notifications" placement="right" arrow>
                <button
                  type="button"
                  aria-expanded={openSideBar && pushOpen}
                  onClick={() => {
                    if (!openSideBar) {
                      setOpenSideBar(true);
                      setPushOpen(true);
                      return;
                    }
                    setPushOpen((open) => !open);
                  }}
                  className={`w-full p-2 flex gap-2 items-center rounded-md text-sm font-semibold ${
                    onPushPage && !openSideBar
                      ? "bg-primary text-white"
                      : onPushPage
                        ? "text-primary"
                        : "text-black"
                  }`}
                >
                  <MdNotifications
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                  {openSideBar && (
                    <>
                      <span className="flex-1 text-left">Push notifications</span>
                      <IoIosArrowDown
                        className={`transition-transform ${pushOpen ? "rotate-180" : ""}`}
                      />
                    </>
                  )}
                </button>
              </Tooltip>
              {openSideBar && pushOpen && (
                <ul className="mt-1 flex flex-col gap-1 border-l border-slate-200 ml-4 pl-2">
                  {pushPages.map((page) => {
                    const Icon = page.icon;
                    return (
                      <li key={page.to}>
                        <NavLink
                          to={page.to}
                          end={page.end}
                          className={({ isActive }) =>
                            `w-full p-2 flex gap-2 items-center rounded-md text-sm font-semibold ${
                              isActive ? "bg-primary text-white" : "text-black"
                            }`
                          }
                        >
                          <Icon className="text-lg min-w-4 min-h-4" />
                          <span>{page.label}</span>
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
            {!pushOnly && (
            <>
            <li>
              <NavLink
                to="/crews"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Crews" placement="right" arrow>
                  <HiUserGroup
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Crews</span>}
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/crew-config"
                className={({ isActive }) =>
                  `w-full p-2 flex gap-2 items-center ${isActive ? "bg-primary text-white" : "text-black"} rounded-md text-sm font-semibold`
                }
              >
                <Tooltip title="Crew Config" placement="right" arrow>
                  <MdTune
                    className="text-xl min-w-5 min-h-5"
                    style={{
                      width: openSideBar ? "20px" : "24px",
                      height: openSideBar ? "20px" : "24px",
                    }}
                  />
                </Tooltip>
                {openSideBar && <span>Crew Config</span>}
              </NavLink>
            </li>
            </>
            )}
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
          <p>2026 &copy; DriftKing.</p>
          <p>Developed by Escrow infotech ltd.</p>
        </div>
      </div>
    </div>
  );
};

export default DashboardLayout;

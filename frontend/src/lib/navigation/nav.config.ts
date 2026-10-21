import type { IconType } from "react-icons";
import { FaCubes, FaGift, FaStore } from "react-icons/fa";
import { GiAchievement, GiPodiumWinner, GiTrophy } from "react-icons/gi";
import { HiUserGroup, HiUsers } from "react-icons/hi";
import { IoMdSettings } from "react-icons/io";
import { IoCarSport, IoGameController } from "react-icons/io5";
import { LuLayoutDashboard } from "react-icons/lu";
import {
  MdDirectionsCar,
  MdFeedback,
  MdGavel,
  MdInventory2,
  MdLeaderboard,
  MdNotifications,
  MdOutlineAssessment,
  MdOutlineAssignment,
  MdOutlineGppMaybe,
  MdOutlinePersonSearch,
  MdOutlineBuild,
  MdOutlineFlag,
  MdOutlineTrendingUp,
  MdOutlineCalendarMonth,
  MdOutlineFactCheck,
  MdOutlineGroups,
  MdOutlineHealthAndSafety,
  MdOutlineHistory,
  MdOutlineMeetingRoom,
  MdOutlinePeople,
  MdOutlinePhoneAndroid,
  MdOutlinePolicy,
  MdOutlineQuiz,
  MdOutlineSend,
  MdOutlineSpeed,
  MdOutlineViewList,
  MdOutlineWarningAmber,
  MdTune,
} from "react-icons/md";
import { RiPoliceBadgeFill } from "react-icons/ri";
import { TbCalendarEvent, TbLicense } from "react-icons/tb";
import { canAccess, type AdminArea } from "../access/permissions";

export type NavItem = {
  to: string;
  label: string;
  icon: IconType;
  /** Area the role needs (read) to see the page. */
  area: AdminArea;
  /** Match the path exactly (for a page that is a prefix of others). */
  end?: boolean;
};

export type NavGroup = {
  id: string;
  label: string;
  icon: IconType;
  items: NavItem[];
};

/**
 * The admin menu, grouped by GDD domain. Routes, the protected-route list and
 * the sidebar all come from here, so a page cannot be added to one and missed
 * in another.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    icon: LuLayoutDashboard,
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LuLayoutDashboard, area: "dashboard" },
    ],
  },
  {
    id: "liveops",
    label: "Live Ops",
    icon: IoMdSettings,
    items: [
      { to: "/lobby-config", label: "Lobby Config", icon: MdTune, area: "liveops" },
      { to: "/maintenance-version", label: "Maintenance & Version", icon: MdOutlineBuild, area: "liveops" },
      { to: "/feature-flags", label: "Feature Flags", icon: MdOutlineFlag, area: "liveops" },
      { to: "/prosperity", label: "Prosperity Index", icon: MdOutlineTrendingUp, area: "liveops" },
      { to: "/gamemodes", label: "Game Modes", icon: IoGameController, area: "liveops" },
      { to: "/client-config", label: "Client Config", icon: IoMdSettings, area: "liveops" },
      { to: "/car-grab-config", label: "Car Grab (legacy)", icon: MdDirectionsCar, area: "liveops" },
      { to: "/feedback-question", label: "Feedback Questions", icon: MdOutlineQuiz, area: "liveops" },
    ],
  },
  {
    id: "design",
    label: "Game Design",
    icon: GiTrophy,
    items: [
      { to: "/scoring-constants", label: "Drift Scoring", icon: MdOutlineSpeed, area: "design" },
      { to: "/score-config", label: "Score Config", icon: GiTrophy, area: "design" },
      { to: "/rank-config", label: "Rank Config", icon: RiPoliceBadgeFill, area: "design" },
      { to: "/rank-season-rules", label: "Rank Season Rules", icon: MdLeaderboard, area: "design" },
      { to: "/challenges", label: "Challenges", icon: GiPodiumWinner, area: "design" },
    ],
  },
  {
    id: "progression",
    label: "Season & Pass",
    icon: TbCalendarEvent,
    items: [
      { to: "/seasons", label: "Seasons", icon: TbCalendarEvent, area: "progression" },
      { to: "/season-calendar", label: "Season Calendar", icon: MdOutlineCalendarMonth, area: "progression" },
      { to: "/missions", label: "Missions", icon: MdOutlineAssignment, area: "progression" },
      { to: "/daily-reward-calendar", label: "Daily Reward Calendar", icon: FaGift, area: "progression" },
      { to: "/daily-reward", label: "Daily Rewards (legacy)", icon: FaGift, area: "progression" },
      { to: "/playerlevels", label: "Player Levels", icon: RiPoliceBadgeFill, area: "progression" },
      { to: "/playerranks", label: "Player Ranks", icon: MdLeaderboard, area: "progression" },
      { to: "/achievement", label: "Achievements", icon: GiAchievement, area: "progression" },
    ],
  },
  {
    id: "catalog",
    label: "Catalog & Store",
    icon: FaStore,
    items: [
      { to: "/asset-data", label: "Asset Data", icon: FaCubes, area: "catalog" },
      { to: "/game-data", label: "Game Data", icon: MdInventory2, area: "catalog" },
      { to: "/cars", label: "Cars", icon: IoCarSport, area: "catalog" },
      { to: "/store", label: "Store", icon: FaStore, area: "store" },
      { to: "/plate-auction", label: "Plate Auction", icon: MdGavel, area: "store" },
      { to: "/plate-lease", label: "Plate Leases", icon: TbLicense, area: "store" },
    ],
  },
  {
    id: "players",
    label: "Players & Support",
    icon: HiUsers,
    items: [
      { to: "/player-lookup", label: "Player Lookup", icon: MdOutlinePersonSearch, area: "players" },
      { to: "/users", label: "Users", icon: HiUsers, area: "players" },
      { to: "/anti-cheat", label: "Anti-cheat Review", icon: MdOutlineGppMaybe, area: "players" },
      { to: "/custom-room", label: "Custom Rooms", icon: MdOutlineMeetingRoom, area: "players" },
      { to: "/user-feedback", label: "User Feedbacks", icon: MdFeedback, area: "players" },
    ],
  },
  {
    id: "social",
    label: "Social",
    icon: HiUserGroup,
    items: [
      { to: "/crews", label: "Crews", icon: HiUserGroup, area: "social" },
      { to: "/crew-config", label: "Crew Config", icon: MdTune, area: "social" },
    ],
  },
  {
    id: "notifications",
    label: "Notifications",
    icon: MdNotifications,
    items: [
      { to: "/push-notifications", label: "Campaign builder", icon: MdOutlineSend, area: "notifications", end: true },
      { to: "/push-notifications/groups", label: "Player groups", icon: MdOutlinePeople, area: "notifications" },
      { to: "/push-notifications/history", label: "Campaign history", icon: MdOutlineViewList, area: "notifications" },
      { to: "/push-notifications/templates", label: "Template library", icon: MdOutlineAssignment, area: "notifications" },
      { to: "/push-notifications/review", label: "Review", icon: MdOutlineFactCheck, area: "notifications" },
      { to: "/push-notifications/test", label: "Test send", icon: MdOutlinePhoneAndroid, area: "notifications" },
      { to: "/push-notifications/emergency", label: "Emergency stop", icon: MdOutlineWarningAmber, area: "notifications" },
      { to: "/push-notifications/guardrails", label: "Guardrails", icon: MdOutlinePolicy, area: "notifications" },
      { to: "/push-notifications/audit", label: "Audit log", icon: MdOutlineHistory, area: "notifications" },
      { to: "/push-notifications/segments", label: "Segments", icon: MdOutlineGroups, area: "notifications" },
      { to: "/push-notifications/calendar", label: "Calendar", icon: MdOutlineCalendarMonth, area: "notifications" },
      { to: "/push-notifications/monitor", label: "Monitor", icon: MdOutlineSpeed, area: "notifications" },
      { to: "/push-notifications/scorecards", label: "Scorecards", icon: MdOutlineAssessment, area: "notifications" },
      { to: "/push-notifications/category-health", label: "Category health", icon: MdOutlineHealthAndSafety, area: "notifications" },
    ],
  },
  {
    id: "system",
    label: "System",
    icon: MdOutlineHistory,
    items: [
      { to: "/audit", label: "Audit Log", icon: MdOutlineHistory, area: "audit" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** Menu groups trimmed to what `role` may open; empty groups are dropped. */
export const navForRole = (role: number | null | undefined): NavGroup[] =>
  NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canAccess(role, item.area)),
  })).filter((group) => group.items.length > 0);

export const canOpenPath = (role: number | null | undefined, path: string) => {
  const item = NAV_ITEMS.find((entry) => entry.to === path);
  return !item || canAccess(role, item.area);
};

/** Where to land after sign-in, or when a page is not allowed. */
export const firstPathFor = (role: number | null | undefined): string =>
  NAV_ITEMS.find((item) => canAccess(role, item.area))?.to ?? "/dashboard";

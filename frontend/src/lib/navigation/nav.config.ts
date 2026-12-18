import type { IconType } from "react-icons";
import { FaCubes, FaGift, FaStore } from "react-icons/fa";
import { GiAchievement, GiPodiumWinner, GiTrophy } from "react-icons/gi";
import { HiUserGroup, HiUsers } from "react-icons/hi";
import { IoMdSettings } from "react-icons/io";
import { IoCarSport, IoGameController } from "react-icons/io5";
import { LuLayoutDashboard } from "react-icons/lu";
import {
  MdFeedback,
  MdGavel,
  MdInventory2,
  MdLeaderboard,
  MdNotifications,
  MdOutlineAssessment,
  MdOutlineAdminPanelSettings,
  MdOutlineAssignment,
  MdOutlineWallpaper,
  MdOutlineGppMaybe,
  MdOutlineGavel,
  MdOutlineHelpOutline,
  MdOutlineSupportAgent,
  MdOutlinePersonSearch,
  MdOutlineBuild,
  MdOutlineTrendingUp,
  MdOutlineCalendarMonth,
  MdOutlineEvent,
  MdOutlineFactCheck,
  MdOutlineGroups,
  MdOutlineHistory,
  MdOutlineMeetingRoom,
  MdOutlinePayments,
  MdOutlinePolicy,
  MdOutlineQuiz,
  MdOutlineSend,
  MdOutlineSpeed,
  MdOutlineWarningAmber,
  MdOutlineWorkspacePremium,
  MdOutlineVerified,
  MdTune,
  MdOutlineCampaign,
  MdOutlineFlag,
  MdOutlineScience,
  MdOutlineLayers,
  MdOutlineStopCircle,
  MdOutlineRocketLaunch,
  MdOutlineBallot,
  MdOutlineEditNote,
  MdOutlineLocalOffer,
  MdOutlineViewCarousel,
  MdOutlineStorefront,
} from "react-icons/md";
import { RiPoliceBadgeFill } from "react-icons/ri";
import { TbCalendarEvent } from "react-icons/tb";
import { canAccess, StaffRole, type AdminArea } from "../access/permissions";
import {
  PUSH_CAMPAIGN_READERS,
  PUSH_KILL_SWITCH_READERS,
} from "../../features/push-notification/push-access";

export type NavItem = {
  to: string;
  label: string;
  icon: IconType;
  /** Area the role needs (read) to see the page. */
  area: AdminArea;
  /** Match the path exactly (for a page that is a prefix of others). */
  end?: boolean;
  /** Narrows the page to these roles (ADMIN always) where the game's API does. */
  roles?: number[];
  /**
   * Left out of the sidebar only (QA-011 / QA-017). The page, its route, route protection and
   * `canOpenPath()` stay as they are; remove the flag to show it again.
   */
  hidden?: boolean;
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
      // ADM-04 (BF34b NEW-2): game read roles LIVE_OPS, DESIGN, LEAD; activate LEAD.
      { to: "/ranked-activation", label: "Ranked activation", icon: MdOutlineVerified, area: "liveops", roles: [StaffRole.LIVE_OPS, StaffRole.DESIGN, StaffRole.LEAD] },
      { to: "/lobby-popups", label: "Lobby popups", icon: MdOutlineCampaign, area: "liveops" },
      { to: "/lobby-background", label: "Lobby background", icon: MdOutlineWallpaper, area: "liveops" },
      { to: "/maintenance-version", label: "Maintenance & Version", icon: MdOutlineBuild, area: "liveops" },
      { to: "/prosperity", label: "Prosperity Index", icon: MdOutlineTrendingUp, area: "liveops" },
      // Admin canvas "Live ops" nav order (ADM-10a … ADM-48); Official Cups (ADM-16) is post-launch.
      { to: "/live-events", label: "Events calendar", icon: MdOutlineEvent, area: "liveops" },
      { to: "/store-drops", label: "Store drops", icon: MdOutlineStorefront, area: "liveops" },
      { to: "/deals", label: "Deals & bundles", icon: MdOutlineLocalOffer, area: "liveops" },
      { to: "/surfacing-retro", label: "Surfacing retro", icon: MdOutlineViewCarousel, area: "liveops" },
      // DriftGame `plate-auction/admin` allows ADMIN + LIVE_OPS only (DESIGN has `store` but gets 403).
      { to: "/plate-auction", label: "Plate auctions", icon: MdGavel, area: "store", roles: [StaffRole.LIVE_OPS] },
      { to: "/item-catalog", label: "Item catalog", icon: MdInventory2, area: "liveops" },
      { to: "/battle-passes", label: "Battle Passes", icon: MdOutlineWorkspacePremium, area: "liveops" },
      { to: "/mission-boards", label: "Missions", icon: MdOutlineAssignment, area: "progression" },
      { to: "/gamemodes", label: "Game Modes", icon: IoGameController, area: "liveops" },
      { to: "/feedback-question", label: "Feedback Questions", icon: MdOutlineQuiz, area: "liveops", hidden: true },
    ],
  },
  {
    // Admin canvas "Experiments" nav: ADM-30…38 (DriftGame `ab` key).
    id: "experiments",
    label: "Experiments",
    icon: MdOutlineScience,
    items: [
      { to: "/experiments/builder", label: "Experiment builder", icon: MdOutlineEditNote, area: "liveops" },
      { to: "/experiments/review", label: "Review queue", icon: MdOutlineFactCheck, area: "liveops" },
      { to: "/experiments/layers", label: "Layers", icon: MdOutlineLayers, area: "liveops" },
      { to: "/experiments/monitor", label: "Live monitor", icon: MdOutlineSpeed, area: "liveops" },
      { to: "/experiments/autostop", label: "Auto-stop", icon: MdOutlineStopCircle, area: "liveops" },
      { to: "/experiments/results", label: "Results", icon: MdOutlineAssessment, area: "liveops" },
      { to: "/experiments/rollout", label: "Rollout", icon: MdOutlineRocketLaunch, area: "liveops" },
      { to: "/experiments/decisions", label: "Decision log", icon: MdOutlineBallot, area: "liveops" },
      { to: "/experiments/calendar", label: "Calendar", icon: MdOutlineCalendarMonth, area: "liveops" },
    ],
  },
  {
    // Admin canvas "Design config" nav: ADM-41…46, ADM-49, ADM-50.
    id: "design",
    label: "Design config",
    icon: GiTrophy,
    items: [
      { to: "/season-calendar", label: "Season calendar", icon: MdOutlineCalendarMonth, area: "progression" },
      { to: "/economy", label: "Economy values", icon: MdOutlinePayments, area: "design" },
      { to: "/rank-season-rules", label: "Rank rules", icon: MdLeaderboard, area: "design" },
      { to: "/daily-reward-calendar", label: "Daily Reward calendar", icon: FaGift, area: "progression" },
      { to: "/achievements", label: "Achievements", icon: GiAchievement, area: "design" },
      { to: "/level-rewards", label: "Level rewards", icon: RiPoliceBadgeFill, area: "design" },
      { to: "/leaderboard-settings", label: "Leaderboard", icon: MdLeaderboard, area: "design" },
      { to: "/scoring-constants", label: "Scoring constants", icon: MdOutlineSpeed, area: "design" },
      { to: "/challenges", label: "Challenges", icon: GiPodiumWinner, area: "design" },
      // DriftGame `analytics_attribution` editors: ADMIN only (M25).
      { to: "/analytics-attribution", label: "Install attribution", icon: MdOutlineCampaign, area: "design", roles: [] },
    ],
  },
  {
    id: "progression",
    label: "Season & Pass",
    icon: TbCalendarEvent,
    items: [
      { to: "/missions", label: "Missions (legacy board)", icon: MdOutlineAssignment, area: "progression" },
      { to: "/playerranks", label: "Player Ranks", icon: MdLeaderboard, area: "progression" },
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
    ],
  },
  {
    id: "players",
    label: "Players & Support",
    icon: HiUsers,
    items: [
      { to: "/player-lookup", label: "Player Lookup", icon: MdOutlinePersonSearch, area: "players" },
      // ADM-18: the game allows Support and Admin only (M10).
      { to: "/reports", label: "Reports", icon: MdOutlineFlag, area: "players", roles: [StaffRole.SUPPORT] },
      // ADM-19: the game reads flags for Support and Admin only (anti-cheat/admin @AdminRead(SUPPORT)).
      { to: "/anti-cheat", label: "Anti-cheat Review", icon: MdOutlineGppMaybe, area: "players", roles: [StaffRole.SUPPORT] },
      // ADM-20 / ADM-21: the game allows Support and Admin only (M13).
      { to: "/ban-appeals", label: "Ban Appeals", icon: MdOutlineGavel, area: "players", roles: [StaffRole.SUPPORT] },
      { to: "/support-tickets", label: "Support Tickets", icon: MdOutlineSupportAgent, area: "players", roles: [StaffRole.SUPPORT] },
      // BF85: DriftGame `help_centre` editors: ADMIN only.
      { to: "/help-centre", label: "Help Centre", icon: MdOutlineHelpOutline, area: "players", roles: [] },
      { to: "/custom-room", label: "Custom Rooms", icon: MdOutlineMeetingRoom, area: "players" },
      { to: "/user-feedback", label: "User Feedbacks", icon: MdFeedback, area: "players", hidden: true },
    ],
  },
  {
    id: "social",
    label: "Social",
    icon: HiUserGroup,
    items: [
      { to: "/crews", label: "Crews", icon: HiUserGroup, area: "social" },
      // Game config, not moderation: ADMIN, DESIGN, LIVE_OPS only (TC-736 / TC-743).
      { to: "/crew-config", label: "Crew Config", icon: MdTune, area: "crewConfig" },
    ],
  },
  {
    id: "notifications",
    label: "Notifications",
    icon: MdNotifications,
    items: [
      { to: "/push-notifications", label: "Campaigns", icon: MdOutlineSend, area: "notifications", end: true, roles: PUSH_CAMPAIGN_READERS },
      { to: "/push-notifications/templates", label: "Templates", icon: MdOutlineAssignment, area: "notifications", roles: PUSH_CAMPAIGN_READERS },
      { to: "/push-notifications/scheduler", label: "Scheduler", icon: MdOutlineCalendarMonth, area: "notifications" },
      { to: "/push-notifications/monitor", label: "Live monitor", icon: MdOutlineSpeed, area: "notifications" },
      { to: "/push-notifications/kill-switch", label: "Kill switch", icon: MdOutlineWarningAmber, area: "notifications", roles: PUSH_KILL_SWITCH_READERS },
      { to: "/push-notifications/segments", label: "Segments", icon: MdOutlineGroups, area: "notifications" },
      // The campaign picker reads the campaign list, which DESIGN cannot.
      { to: "/push-notifications/scorecards", label: "Analytics", icon: MdOutlineAssessment, area: "notifications", roles: PUSH_CAMPAIGN_READERS },
      { to: "/push-notifications/guardrails", label: "Guardrails", icon: MdOutlinePolicy, area: "notifications" },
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
  {
    id: "staff",
    label: "Staff",
    icon: MdOutlineAdminPanelSettings,
    items: [
      { to: "/staff", label: "Staff and roles", icon: MdOutlineAdminPanelSettings, area: "staff" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** Pages opened from another page, not from the menu (same access rule, no menu entry). */
export const SUB_PAGES: Pick<NavItem, "to" | "area" | "roles">[] = [
  { to: "/battle-passes/edit", area: "liveops" },
  { to: "/live-events/edit", area: "liveops" },
  // M26c ADM-15b item editor + ADM-15c price change sign-off
  { to: "/item-catalog/edit", area: "liveops" },
  { to: "/item-catalog/price-changes", area: "liveops" },
  // Admin canvas Notifications nav has 8 items; these open from Submit, the
  // Templates page and the Analytics tabs (audit N-22).
  { to: "/push-notifications/review", area: "notifications", roles: PUSH_CAMPAIGN_READERS },
  { to: "/push-notifications/test", area: "notifications", roles: PUSH_CAMPAIGN_READERS },
  { to: "/push-notifications/category-health", area: "notifications" },
];

/** QA (M26d, ADM-47) opens a player to give to test accounts; nothing else. */
const QA_PAGES = ["/player-lookup"];

const canOpenItem = (
  role: number | null | undefined,
  item: Pick<NavItem, "to" | "area" | "roles">,
) =>
  (role !== StaffRole.QA || QA_PAGES.includes(item.to)) &&
  canAccess(role, item.area) &&
  (!item.roles || role === StaffRole.ADMIN || item.roles.includes(role ?? -1));

/** Menu groups trimmed to what `role` may open; empty groups are dropped. */
export const navForRole = (role: number | null | undefined): NavGroup[] =>
  NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canOpenItem(role, item)),
  })).filter((group) => group.items.length > 0);

export const canOpenPath = (role: number | null | undefined, path: string) => {
  const item = [...NAV_ITEMS, ...SUB_PAGES].find((entry) => entry.to === path);
  return !item || canOpenItem(role, item);
};

/** Where to land after sign-in, or when a page is not allowed. */
export const firstPathFor = (role: number | null | undefined): string =>
  NAV_ITEMS.find((item) => canOpenItem(role, item))?.to ?? "/dashboard";

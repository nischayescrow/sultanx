import { createBrowserRouter } from "react-router-dom";
import Login from "../pages/Login";
import App from "../App";
import AuthLayout from "../components/layouts/AuthLayout";
import DashboardLayout from "../components/layouts/DashboardLayout";
import Dashboard from "../pages/Dashboard";
import StoreDrops from "../pages/StoreDrops";
import GameMode from "../pages/GameMode";
import Car from "../pages/Car";
import FeedbackQuestion from "../pages/FeedbackQuestion";
import UserFeedback from "../pages/UserFeedback";
import GameData from "../pages/GameData";
import PlayerRank from "../pages/PlayerRank";
import AssetData from "../pages/AssetData";
import CustomRoom from "../pages/CustomRoom";
import Challenge from "../pages/Challenge";
import Mission from "../pages/Mission";
import Crew from "../pages/Crew";
import CrewConfig from "../pages/CrewConfig";
import PlateAuction from "../pages/PlateAuction";
import AuditLog from "../pages/AuditLog";
import LobbyConfig from "../pages/LobbyConfig";
import LobbyPopups from "../pages/LobbyPopups";
import LobbyBackground from "../pages/LobbyBackground";
import RankedActivation from "../pages/RankedActivation";
import MaintenanceVersion from "../pages/MaintenanceVersion";
import Prosperity from "../pages/Prosperity";
import ScoringConstants from "../pages/ScoringConstants";
import LeaderboardSettings from "../pages/LeaderboardSettings";
import RankSeasonRules from "../pages/RankSeasonRules";
import SeasonCalendar from "../pages/SeasonCalendar";
import DailyRewardCalendar from "../pages/DailyRewardCalendar";
import PlayerLookup from "../pages/PlayerLookup";
import Reports from "../pages/Reports";
import AntiCheatQueue from "../pages/AntiCheatQueue";
import BanAppeals from "../pages/BanAppeals";
import SupportTickets from "../pages/SupportTickets";
import Economy from "../pages/Economy";
import AnalyticsAttribution from "../pages/AnalyticsAttribution";
import HelpCentre from "../pages/HelpCentre";
import Achievements from "../pages/Achievements";
import MissionBoards from "../pages/MissionBoards";
import BattlePasses from "../pages/BattlePasses";
import BattlePassEdit from "../pages/BattlePassEdit";
import LiveEvents from "../pages/LiveEvents";
import LiveEventEdit from "../pages/LiveEventEdit";
import Deals from "../pages/Deals";
import ItemCatalog from "../pages/ItemCatalog";
import ItemEdit from "../pages/ItemEdit";
import PriceChanges from "../pages/PriceChanges";
import SurfacingRetro from "../pages/SurfacingRetro";
import LevelRewards from "../pages/LevelRewards";
import Staff from "../pages/Staff";
import NotifCampaign from "../pages/notif/NotifCampaign";
import NotifReview from "../pages/notif/NotifReview";
import NotifTemplates from "../pages/notif/NotifTemplates";
import NotifTestSend from "../pages/notif/NotifTestSend";
import NotifScheduler from "../pages/notif/NotifScheduler";
import NotifMonitor from "../pages/notif/NotifMonitor";
import NotifKillSwitch from "../pages/notif/NotifKillSwitch";
import NotifSegments from "../pages/notif/NotifSegments";
import NotifScorecards from "../pages/notif/NotifScorecards";
import NotifCategoryHealth from "../pages/notif/NotifCategoryHealth";
import NotifGuardrails from "../pages/notif/NotifGuardrails";
import ExpBuilder from "../pages/experiments/ExpBuilder";
import ExpReview from "../pages/experiments/ExpReview";
import ExpLayers from "../pages/experiments/ExpLayers";
import ExpMonitor from "../pages/experiments/ExpMonitor";
import ExpAutostop from "../pages/experiments/ExpAutostop";
import ExpResults from "../pages/experiments/ExpResults";
import ExpRollout from "../pages/experiments/ExpRollout";
import ExpDecisions from "../pages/experiments/ExpDecisions";
import ExpCalendar from "../pages/experiments/ExpCalendar";
import NotFound, { RouteError } from "../pages/NotFound";
import type { ReactNode } from "react";

/** A page inside the dashboard shell. */
const dashboardRoute = (path: string, page: ReactNode) => ({
  path,
  element: <DashboardLayout>{page}</DashboardLayout>,
});

const AppRouter = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    // SX-83: route errors show the styled page, not React Router's raw one.
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        element: (
          <AuthLayout>
            <Login />
          </AuthLayout>
        ),
      },
      {
        path: "/dashboard",
        element: (
          <DashboardLayout>
            <Dashboard />
          </DashboardLayout>
        ),
      },
      {
        path: "/crews",
        element: (
          <DashboardLayout>
            <Crew />
          </DashboardLayout>
        ),
      },
      {
        path: "/crew-config",
        element: (
          <DashboardLayout>
            <CrewConfig />
          </DashboardLayout>
        ),
      },
      // ADM-22…29 Notifications (M07): pages on DriftGame's notification admin API.
      dashboardRoute("/push-notifications", <NotifCampaign />),
      dashboardRoute("/push-notifications/review", <NotifReview />),
      dashboardRoute("/push-notifications/templates", <NotifTemplates />),
      dashboardRoute("/push-notifications/test", <NotifTestSend />),
      dashboardRoute("/push-notifications/scheduler", <NotifScheduler />),
      dashboardRoute("/push-notifications/monitor", <NotifMonitor />),
      dashboardRoute("/push-notifications/kill-switch", <NotifKillSwitch />),
      dashboardRoute("/push-notifications/segments", <NotifSegments />),
      dashboardRoute("/push-notifications/scorecards", <NotifScorecards />),
      dashboardRoute("/push-notifications/category-health", <NotifCategoryHealth />),
      dashboardRoute("/push-notifications/guardrails", <NotifGuardrails />),
      {
        path: "/gamemodes",
        element: (
          <DashboardLayout>
            <GameMode />
          </DashboardLayout>
        ),
      },
      {
        path: "/cars",
        element: (
          <DashboardLayout>
            <Car />
          </DashboardLayout>
        ),
      },
      {
        path: "/feedback-question",
        element: (
          <DashboardLayout>
            <FeedbackQuestion />
          </DashboardLayout>
        ),
      },
      {
        path: "/user-feedback",
        element: (
          <DashboardLayout>
            <UserFeedback />
          </DashboardLayout>
        ),
      },
      {
        path: "/asset-data",
        element: (
          <DashboardLayout>
            <AssetData />
          </DashboardLayout>
        ),
      },
      {
        path: "/game-data",
        element: (
          <DashboardLayout>
            <GameData />
          </DashboardLayout>
        ),
      },
      {
        path: "/challenges",
        element: (
          <DashboardLayout>
            <Challenge />
          </DashboardLayout>
        ),
      },
      {
        path: "/missions",
        element: (
          <DashboardLayout>
            <Mission />
          </DashboardLayout>
        ),
      },
      {
        path: "/playerranks",
        element: (
          <DashboardLayout>
            <PlayerRank />
          </DashboardLayout>
        ),
      },
      {
        path: "/custom-room",
        element: (
          <DashboardLayout>
            <CustomRoom />
          </DashboardLayout>
        ),
      },
      {
        path: "/plate-auction",
        element: (
          <DashboardLayout>
            <PlateAuction />
          </DashboardLayout>
        ),
      },
      // ADM-11 Store drops (launch screen, Ashish 2026-11-30 Q9).
      dashboardRoute("/store-drops", <StoreDrops />),
      dashboardRoute("/lobby-config", <LobbyConfig />),
      dashboardRoute("/lobby-popups", <LobbyPopups />),
      // ADM-51 Lobby background (BF42, Lobby Config #33–35).
      dashboardRoute("/lobby-background", <LobbyBackground />),
      // ADM-04 Ranked activation (BF34b NEW-2).
      dashboardRoute("/ranked-activation", <RankedActivation />),
      dashboardRoute("/maintenance-version", <MaintenanceVersion />),
      dashboardRoute("/prosperity", <Prosperity />),
      dashboardRoute("/leaderboard-settings", <LeaderboardSettings />),
      dashboardRoute("/scoring-constants", <ScoringConstants />),
      dashboardRoute("/rank-season-rules", <RankSeasonRules />),
      dashboardRoute("/season-calendar", <SeasonCalendar />),
      dashboardRoute("/daily-reward-calendar", <DailyRewardCalendar />),
      dashboardRoute("/player-lookup", <PlayerLookup />),
      dashboardRoute("/reports", <Reports />),
      dashboardRoute("/anti-cheat", <AntiCheatQueue />),
      dashboardRoute("/ban-appeals", <BanAppeals />),
      dashboardRoute("/support-tickets", <SupportTickets />),
      dashboardRoute("/help-centre", <HelpCentre />),
      dashboardRoute("/economy", <Economy />),
      dashboardRoute("/analytics-attribution", <AnalyticsAttribution />),
      dashboardRoute("/achievements", <Achievements />),
      dashboardRoute("/battle-passes", <BattlePasses />),
      dashboardRoute("/battle-passes/edit", <BattlePassEdit />),
      dashboardRoute("/live-events", <LiveEvents />),
      dashboardRoute("/live-events/edit", <LiveEventEdit />),
      dashboardRoute("/deals", <Deals />),
      dashboardRoute("/surfacing-retro", <SurfacingRetro />),
      dashboardRoute("/item-catalog", <ItemCatalog />),
      dashboardRoute("/item-catalog/edit", <ItemEdit />),
      dashboardRoute("/item-catalog/price-changes", <PriceChanges />),
      dashboardRoute("/experiments/builder", <ExpBuilder />),
      dashboardRoute("/experiments/review", <ExpReview />),
      dashboardRoute("/experiments/layers", <ExpLayers />),
      dashboardRoute("/experiments/monitor", <ExpMonitor />),
      dashboardRoute("/experiments/autostop", <ExpAutostop />),
      dashboardRoute("/experiments/results", <ExpResults />),
      dashboardRoute("/experiments/rollout", <ExpRollout />),
      dashboardRoute("/experiments/decisions", <ExpDecisions />),
      dashboardRoute("/experiments/calendar", <ExpCalendar />),
      dashboardRoute("/mission-boards", <MissionBoards />),
      dashboardRoute("/level-rewards", <LevelRewards />),
      dashboardRoute("/staff", <Staff />),
      {
        path: "/audit",
        element: (
          <DashboardLayout>
            <AuditLog />
          </DashboardLayout>
        ),
      },
      // SX-83: any other address (e.g. /signup, /official-cups). Public: no permission needed.
      { path: "*", element: <NotFound /> },
    ],
  },
]);

export default AppRouter;

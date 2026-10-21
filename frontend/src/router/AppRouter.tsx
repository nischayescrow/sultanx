import { createBrowserRouter } from "react-router-dom";
import Login from "../pages/Login";
import App from "../App";
import AuthLayout from "../components/layouts/AuthLayout";
import DashboardLayout from "../components/layouts/DashboardLayout";
import Dashboard from "../pages/Dashboard";
import Users from "../pages/Users";
import GameMode from "../pages/GameMode";
import PlayerLevel from "../pages/PlayerLevel";
import Car from "../pages/Car";
import ClientConfig from "../pages/ClientConfig";
import DailyReward from "../pages/DailyRewards";
import FeedbackQuestion from "../pages/FeedbackQuestion";
import UserFeedback from "../pages/UserFeedback";
import GameData from "../pages/GameData";
import PlayerRank from "../pages/PlayerRank";
import Achievement from "../pages/Achievement";
import AssetData from "../pages/AssetData";
import CustomRoom from "../pages/CustomRoom";
import Store from "../pages/Store";
import ScoreConfig from "../pages/ScoreConfig";
import RankConfig from "../pages/RankConfig";
import Challenge from "../pages/Challenge";
import CarGrabConfig from "../pages/CarGrabConfig";
import Mission from "../pages/Mission";
import Crew from "../pages/Crew";
import CrewConfig from "../pages/CrewConfig";
import NotificationAudit from "../pages/NotificationAudit";
import NotificationCalendar from "../pages/NotificationCalendar";
import NotificationCategoryHealth from "../pages/NotificationCategoryHealth";
import NotificationEmergency from "../pages/NotificationEmergency";
import NotificationGroups from "../pages/NotificationGroups";
import NotificationGuardrails from "../pages/NotificationGuardrails";
import NotificationHistory from "../pages/NotificationHistory";
import NotificationMonitor from "../pages/NotificationMonitor";
import NotificationReview from "../pages/NotificationReview";
import NotificationScorecards from "../pages/NotificationScorecards";
import NotificationSegments from "../pages/NotificationSegments";
import NotificationTemplates from "../pages/NotificationTemplates";
import NotificationTest from "../pages/NotificationTest";
import PushNotification from "../pages/PushNotification";
import Season from "../pages/Season";
import PlateAuction from "../pages/PlateAuction";
import PlateLease from "../pages/PlateLease";
import AuditLog from "../pages/AuditLog";
import LobbyConfig from "../pages/LobbyConfig";
import MaintenanceVersion from "../pages/MaintenanceVersion";
import FeatureFlags from "../pages/FeatureFlags";
import Prosperity from "../pages/Prosperity";
import ScoringConstants from "../pages/ScoringConstants";
import RankSeasonRules from "../pages/RankSeasonRules";
import SeasonCalendar from "../pages/SeasonCalendar";
import DailyRewardCalendar from "../pages/DailyRewardCalendar";
import PlayerLookup from "../pages/PlayerLookup";
import AntiCheatQueue from "../pages/AntiCheatQueue";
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
      {
        path: "/users",
        element: (
          <DashboardLayout>
            <Users />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications",
        element: (
          <DashboardLayout>
            <PushNotification />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/groups",
        element: (
          <DashboardLayout>
            <NotificationGroups />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/history",
        element: (
          <DashboardLayout>
            <NotificationHistory />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/templates",
        element: (
          <DashboardLayout>
            <NotificationTemplates />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/review",
        element: (
          <DashboardLayout>
            <NotificationReview />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/test",
        element: (
          <DashboardLayout>
            <NotificationTest />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/emergency",
        element: (
          <DashboardLayout>
            <NotificationEmergency />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/guardrails",
        element: (
          <DashboardLayout>
            <NotificationGuardrails />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/audit",
        element: (
          <DashboardLayout>
            <NotificationAudit />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/segments",
        element: (
          <DashboardLayout>
            <NotificationSegments />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/calendar",
        element: (
          <DashboardLayout>
            <NotificationCalendar />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/monitor",
        element: (
          <DashboardLayout>
            <NotificationMonitor />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/scorecards",
        element: (
          <DashboardLayout>
            <NotificationScorecards />
          </DashboardLayout>
        ),
      },
      {
        path: "/push-notifications/category-health",
        element: (
          <DashboardLayout>
            <NotificationCategoryHealth />
          </DashboardLayout>
        ),
      },
      {
        path: "/gamemodes",
        element: (
          <DashboardLayout>
            <GameMode />
          </DashboardLayout>
        ),
      },
      {
        path: "/playerlevels",
        element: (
          <DashboardLayout>
            <PlayerLevel />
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
        path: "/client-config",
        element: (
          <DashboardLayout>
            <ClientConfig />
          </DashboardLayout>
        ),
      },
      {
        path: "/daily-reward",
        element: (
          <DashboardLayout>
            <DailyReward />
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
        path: "/store",
        element: (
          <DashboardLayout>
            <Store />
          </DashboardLayout>
        ),
      },
      {
        path: "/score-config",
        element: (
          <DashboardLayout>
            <ScoreConfig />
          </DashboardLayout>
        ),
      },
      {
        path: "/rank-config",
        element: (
          <DashboardLayout>
            <RankConfig />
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
        path: "/car-grab-config",
        element: (
          <DashboardLayout>
            <CarGrabConfig />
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
        path: "/achievement",
        element: (
          <DashboardLayout>
            <Achievement />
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
        path: "/seasons",
        element: (
          <DashboardLayout>
            <Season />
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
      {
        path: "/plate-lease",
        element: (
          <DashboardLayout>
            <PlateLease />
          </DashboardLayout>
        ),
      },
      dashboardRoute("/lobby-config", <LobbyConfig />),
      dashboardRoute("/maintenance-version", <MaintenanceVersion />),
      dashboardRoute("/feature-flags", <FeatureFlags />),
      dashboardRoute("/prosperity", <Prosperity />),
      dashboardRoute("/scoring-constants", <ScoringConstants />),
      dashboardRoute("/rank-season-rules", <RankSeasonRules />),
      dashboardRoute("/season-calendar", <SeasonCalendar />),
      dashboardRoute("/daily-reward-calendar", <DailyRewardCalendar />),
      dashboardRoute("/player-lookup", <PlayerLookup />),
      dashboardRoute("/anti-cheat", <AntiCheatQueue />),
      {
        path: "/audit",
        element: (
          <DashboardLayout>
            <AuditLog />
          </DashboardLayout>
        ),
      },
    ],
  },
]);

export default AppRouter;

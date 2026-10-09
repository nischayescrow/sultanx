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
import NotificationReview from "../pages/NotificationReview";
import NotificationTemplates from "../pages/NotificationTemplates";
import PushNotification from "../pages/PushNotification";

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
    ],
  },
]);

export default AppRouter;

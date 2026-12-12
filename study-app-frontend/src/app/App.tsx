import React, { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Sidebar } from "../components/Sidebar";
import WaitingScreen from "../components/WaitingScreen";
import { ToastHost } from "../components/ToastHost";
import { SafetyModal } from "../components/SafetyModal";
import {
  getBackendStatus,
  startBackendWatcher,
  subscribeBackendStatus,
  type BackendStatus,
} from "../lib/backendStatus";
import CreateTest from "../pages/CreateTest";
import Dashboard from "../pages/Dashboard";
import Flashcards from "../pages/Flashcards";
import LearningModes from "../pages/LearningModes";
import LearningModuleLesson from "../pages/LearningModuleLesson";
import LearningModulesPage from "../pages/LearningModulesPage";
import EpisodePlayer from "../pages/EpisodePlayer";
import Matching from "../pages/Matching";
import GamesHub from "../pages/GamesHub";
import TowerDefense from "../pages/TowerDefense";
import TDWardrobe from "../pages/TDWardrobe";
import FlashcardsManage from "../pages/FlashcardsManage";
import FolderDetail from "../pages/FolderDetail";
import Folders from "../pages/Folders";
import Landing from "../pages/Landing";
import SignIn from "../pages/SignIn";
import ConnectAuthorize from "../pages/ConnectAuthorize";
import KojoMode from "../pages/KojoMode";
import LeetCodeMode from "../pages/LeetCodeMode";
import PatternTrails from "../pages/PatternTrails";
import PatternTrailGate from "../pages/PatternTrailGate";
import PatternTrailPath from "../pages/PatternTrailPath";
import { isAuthenticated, isGuestSession, scopeKey } from "../lib/api";
import MockInterviewSetup from "../pages/MockInterviewSetup";
import MockInterviewResume from "../pages/MockInterviewResume";
import MockInterviewStage1 from "../pages/MockInterviewStage1";
import MockInterviewStage2 from "../pages/MockInterviewStage2";
import MockInterviewAiCoding from "../pages/MockInterviewAiCoding";
import MockInterviewSysDesign from "../pages/MockInterviewSysDesign";
import MockInterviewStage3 from "../pages/MockInterviewStage3";
import MockInterviewStage1Results from "../pages/MockInterviewStage1Results";
import MockInterviewSummary from "../pages/MockInterviewSummary";
import MockInterviewHistory from "../pages/MockInterviewHistory";
import QuestionEditor from "../pages/QuestionEditor";
import Results from "../pages/Results";
// Dev-only icon review sheet (custom icon set); tree-shaken from prod builds.
const IconReviewSheet = import.meta.env.DEV ? lazy(() => import("../icons/IconReviewSheet")) : null;
import TakeTest from "../pages/TakeTest";
import AdminPanel from "../pages/AdminPanel";
import Settings from "../pages/Settings";
import SystemDesign from "../pages/SystemDesign";
import SystemDesignConcept from "../pages/SystemDesignConcept";
import SystemDesignWorkspace from "../pages/SystemDesignWorkspace";

// Dependency imports for tracking the last visited path
import { useLocation } from "react-router-dom";

function SignedInRoute({ children }: { children: React.ReactNode }) {
  if (isGuestSession()) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

// Gate for the app's protected routes. Anonymous visitors (no signed-in user
// and no guest session) are sent to the landing/login page so they can make an
// account or start as a guest, instead of auto-loading the dashboard.
function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!isAuthenticated()) return <Navigate to="/" replace />;
  return <>{children}</>;
}

// Saves user last visted page
function PathTracker() {
  const location = useLocation();

  useEffect(() => {
    localStorage.setItem(scopeKey("lastVisitedPath"), location.pathname);
  }, [location.pathname]);

  return null;
}

// The backendStatus module tracks reachability of the Render backend. While it
// reports down (or recovered-but-unconfirmed), this gate replaces the whole
// app with the waiting screen: the game, the elapsed timer, and the explainer.
// Everything renders from static assets, so it works with zero backend.
function BackendGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<BackendStatus>(getBackendStatus());

  useEffect(() => {
    startBackendWatcher();
    return subscribeBackendStatus(setStatus);
  }, []);

  if (status === "down" || status === "recovered") {
    return <WaitingScreen />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastHost />
      <SafetyModal />
      <BackendGate>
        <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/connect/authorize" element={<ConnectAuthorize />} />
        <Route element={<RequireAuth><Sidebar /></RequireAuth>}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/folders" element={<Folders />} />
          <Route path="/folders/:folderId" element={<FolderDetail />} />
          <Route path="/create-test" element={<CreateTest />} />
          <Route path="/test/:testId" element={<TakeTest />} />
          <Route path="/test/:testId/edit" element={<QuestionEditor />} />
          <Route path="/results/:attemptId" element={<Results />} />
          {IconReviewSheet ? <Route path="/__icons" element={<Suspense fallback={null}><IconReviewSheet /></Suspense>} /> : null}
          <Route path="/flashcards" element={<LearningModes />} />
          <Route path="/flashcards/:folderId" element={<LearningModes />} />
          <Route path="/flashcards/:folderId/review" element={<Flashcards />} />
          <Route path="/flashcards/:folderId/matching" element={<Matching />} />
          <Route path="/flashcards/:folderId/games" element={<GamesHub />} />
          <Route path="/flashcards/:folderId/games/tower-defense" element={<TowerDefense />} />
          <Route path="/flashcards/:folderId/games/tower-defense/wardrobe" element={<TDWardrobe />} />
          <Route path="/flashcards/:folderId/modules" element={<LearningModulesPage />} />
          <Route path="/flashcards/:folderId/modules/:moduleId" element={<LearningModuleLesson />} />
          <Route path="/flashcards/:folderId/episode/:moduleId" element={<EpisodePlayer />} />
          <Route path="/folders/:folderId/flashcards/manage" element={<FlashcardsManage />} />
          <Route path="/leetcode" element={<SignedInRoute><LeetCodeMode /></SignedInRoute>} />
          <Route path="/pattern-trails" element={<SignedInRoute><PatternTrails /></SignedInRoute>} />
          <Route path="/pattern-trails/gate/:topicSlug" element={<SignedInRoute><PatternTrailGate /></SignedInRoute>} />
          <Route path="/pattern-trails/:subtopicSlug" element={<SignedInRoute><PatternTrailPath /></SignedInRoute>} />
          <Route path="/system-design" element={<SignedInRoute><SystemDesign /></SignedInRoute>} />
          <Route path="/system-design/:conceptId" element={<SignedInRoute><SystemDesignConcept /></SignedInRoute>} />
          <Route
            path="/system-design/:conceptId/:exerciseKind"
            element={<SignedInRoute><SystemDesignWorkspace /></SignedInRoute>}
          />
          <Route path="/mock-interview" element={<MockInterviewSetup />} />
          <Route path="/mock-interview/history" element={<MockInterviewHistory />} />
          <Route path="/mock-interview/:sessionId/resume" element={<MockInterviewResume />} />
          <Route path="/mock-interview/:sessionId/stage1" element={<MockInterviewStage1 />} />
          <Route path="/mock-interview/:sessionId/stage1-results" element={<MockInterviewStage1Results />} />
          <Route path="/mock-interview/:sessionId/stage2" element={<MockInterviewStage2 />} />
          <Route path="/mock-interview/:sessionId/aicoding" element={<MockInterviewAiCoding />} />
          <Route path="/mock-interview/:sessionId/sysdesign" element={<MockInterviewSysDesign />} />
          <Route path="/mock-interview/:sessionId/stage3" element={<MockInterviewStage3 />} />
          <Route path="/mock-interview/:sessionId/summary" element={<MockInterviewSummary />} />
          <Route path="/kojo/chat" element={<KojoMode />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={<AdminPanel />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </BackendGate>
    </BrowserRouter>
  );
}

import { Toaster, TooltipProvider } from "@helloji/ui";
import { MotionConfig } from "framer-motion";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "./index.css";
import { Site } from "./layouts/Site";
import { Home } from "./pages/Home";
import { Notice, TextChat, VideoChat, VoiceChat } from "./pages/Chat";
import { useSession } from "./stores/session";

const from = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) => lazy(async () => ({ default: (await load())[name] }));
const account = () => import("./pages/Account"), info = () => import("./pages/Info"), room = () => import("./pages/PrivateRoom");
const pages: [string, React.ComponentType][] = [
  ["/rooms", from(room, "PrivateRooms")], ["/room/:code", from(room, "PrivateRoom")], ["/profile", from(() => import("./pages/Profile"), "Profile")], ["/age-check", from(() => import("./components/safety/Gate"), "AgeReturn")],
  ["/login", from(account, "Login")], ["/register", from(account, "Register")], ["/forgot-password", from(account, "ForgotPassword")], ["/reset-password", from(account, "ResetPassword")], ["/verify-email", from(account, "VerifyEmail")],
  ["/how-it-works", from(info, "HowItWorks")], ["/guidelines", from(info, "Guidelines")], ["/safety", from(info, "Safety")], ["/about", from(info, "About")], ["/contact", from(info, "Contact")], ["/terms", from(info, "Terms")], ["/privacy", from(info, "Privacy")],
];
function App() {
  const load = useSession((s) => s.load);
  useEffect(() => { void load(); }, [load]);
  return (
    <Routes>
      <Route element={<Site />}>
        <Route index element={<Home />} />
        <Route path="/video" element={<VideoChat />} /><Route path="/voice" element={<VoiceChat />} /><Route path="/text" element={<TextChat />} />
        {pages.map(([path, Page]) => <Route key={path} path={path} element={<Suspense fallback={<div className="mx-auto w-full max-w-3xl px-5 py-20"><div className="skeleton h-48" /></div>}><Page /></Suspense>} />)}
        <Route path="*" element={<Notice title="There's nothing at this address" text="The link may be old or mistyped." />} />
      </Route>
    </Routes>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><MotionConfig reducedMotion="user"><TooltipProvider><BrowserRouter><App /></BrowserRouter><Toaster /></TooltipProvider></MotionConfig></StrictMode>);

"use client";

import React, { useEffect, useState } from "react";
import ChatbotView from "./ChatbotView";
import AdminView from "./AdminView";
import LoginModal from "./LoginModal";

type LoggedInStaff = { id: string; name: string; email: string; role: string };

interface AppShellProps {
  initialAdmin?: boolean;
}

export default function AppShell({ initialAdmin = false }: AppShellProps) {
  const [isAdminView, setIsAdminView] = useState(initialAdmin);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loggedInStaff, setLoggedInStaff] = useState<LoggedInStaff | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      setIsAdminView(window.location.pathname.startsWith("/admin"));
    };
    syncRoute();
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  const handleAdminLoginSuccess = (staff: LoggedInStaff) => {
    setLoggedInStaff(staff);
    setShowLoginModal(false);
    window.history.pushState({}, "", "/admin");
    setIsAdminView(true);
  };

  if (isAdminView) {
    return (
      <AdminView
        loggedInStaff={loggedInStaff}
        onLogout={() => {
          setLoggedInStaff(null);
          window.history.pushState({}, "", "/");
          setIsAdminView(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-slate-100">
      <ChatbotView onAdminLoginClick={() => setShowLoginModal(true)} />

      {showLoginModal && (
        <LoginModal
          onClose={() => setShowLoginModal(false)}
          onLoginSuccess={handleAdminLoginSuccess}
        />
      )}
    </div>
  );
}

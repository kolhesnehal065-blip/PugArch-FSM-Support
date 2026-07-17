import React, { useState } from "react";
import ChatbotView from "./components/ChatbotView";
import AdminView from "./components/AdminView";
import LoginModal from "./components/LoginModal";

type LoggedInStaff = { id: string; name: string; email: string; role: string };

export default function App() {
  const [isAdminView, setIsAdminView] = useState(() => window.location.pathname.startsWith("/admin"));
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loggedInStaff, setLoggedInStaff] = useState<LoggedInStaff | null>(null);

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
      <ChatbotView
        onAdminLoginClick={() => setShowLoginModal(true)}
      />

      {showLoginModal && (
        <LoginModal
          onClose={() => setShowLoginModal(false)}
          onLoginSuccess={handleAdminLoginSuccess}
        />
      )}
    </div>
  );
}

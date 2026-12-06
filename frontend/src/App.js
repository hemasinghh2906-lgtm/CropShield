import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider, useAuth } from "@/lib/auth";
import { LangProvider } from "@/lib/i18n";
import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import PilotFarmers from "@/pages/PilotFarmers";
import AdminPage from "@/pages/AdminPage";
import ProfilePage from "@/pages/ProfilePage";
import MembershipPage from "@/pages/MembershipPage";
import Shell from "@/components/Shell";
import NotifyCenter from "@/components/NotifyCenter";
import { PageHeader } from "@/components/kit";
import InsOverview from "@/pages/insurance/Overview";
import InsFarmers from "@/pages/insurance/Farmers";
import FarmMapping from "@/pages/insurance/FarmMapping";
import Satellite from "@/pages/insurance/Satellite";
import Alerts from "@/pages/insurance/Alerts";
import Claims from "@/pages/insurance/Claims";
import { BankActive, BankLoans, BankOverview, BankVerification } from "@/pages/bank/BankPages";
import GovOverview from "@/pages/gov/GovOverview";
import { GovLand, GovRegistration } from "@/pages/gov/GovForms";
import { GovNotifications, GovVillage } from "@/pages/gov/GovVillage";
import { FarmerFarm, FarmerHealth, FarmerInsurance, FarmerLoan, FarmerNotifications, FarmerOverview } from "@/pages/farmer/FarmerPages";

function Guard({ role }) {
  const { user } = useAuth();
  if (!user) return <Navigate to={`/login/${role}`} replace />;
  if (user.role !== role) return <Navigate to="/" replace />;
  if (role !== "farmer" && !user.institution_id) return <Navigate to="/profile" replace />;
  return <Shell role={role} />;
}

function AdminGuard() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login/admin" replace />;
  if (user.role !== "super_admin") return <Navigate to="/" replace />;
  return <AdminPage />;
}

function ProfileGuard() {
  const { user } = useAuth();
  return user ? <ProfilePage /> : <Navigate to="/" replace />;
}

const Notif = ({ role, alertsUrl }) => (
  <div><PageHeader title="Notifications" subtitle="Farmer communication centre · SMS and prerecorded Hindi / Marathi voice calls" /><NotifyCenter role={role} alertsUrl={alertsUrl} /></div>
);

export default function App() {
  return (
    <AuthProvider>
      <LangProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login/:portal" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/admin" element={<AdminGuard />} />
            <Route path="/profile" element={<ProfileGuard />} />
            <Route path="/insurance" element={<Guard role="insurance" />}>
              <Route index element={<InsOverview />} />
              <Route path="farmers" element={<InsFarmers />} />
              <Route path="mapping" element={<FarmMapping />} />
              <Route path="satellite" element={<Satellite />} />
              <Route path="alerts" element={<Alerts />} />
              <Route path="claims" element={<Claims />} />
              <Route path="pilot" element={<PilotFarmers />} />
              <Route path="membership" element={<MembershipPage />} />
              <Route path="notifications" element={<Notif role="insurance" alertsUrl="/insurance/alerts" />} />
            </Route>
            <Route path="/bank" element={<Guard role="bank" />}>
              <Route index element={<BankOverview />} />
              <Route path="loans" element={<BankLoans />} />
              <Route path="verification" element={<BankVerification />} />
              <Route path="active" element={<BankActive />} />
              <Route path="membership" element={<MembershipPage />} />
              <Route path="notifications" element={<Notif role="bank" />} />
            </Route>
            <Route path="/gov" element={<Guard role="government" />}>
              <Route index element={<GovOverview />} />
              <Route path="registration" element={<GovRegistration />} />
              <Route path="land" element={<GovLand />} />
              <Route path="village" element={<GovVillage />} />
              <Route path="membership" element={<MembershipPage />} />
              <Route path="pilot" element={<PilotFarmers />} />
              <Route path="notifications" element={<GovNotifications />} />
            </Route>
            <Route path="/farmer" element={<Guard role="farmer" />}>
              <Route index element={<FarmerOverview />} />
              <Route path="farm" element={<FarmerFarm />} />
              <Route path="insurance" element={<FarmerInsurance />} />
              <Route path="loan" element={<FarmerLoan />} />
              <Route path="health" element={<FarmerHealth />} />
              <Route path="notifications" element={<FarmerNotifications />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </LangProvider>
    </AuthProvider>
  );
}

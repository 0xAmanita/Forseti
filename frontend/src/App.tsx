import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { useAuth } from './contexts/AuthHook';
import LoginPage from './pages/LoginPage';
import AcceptInvitationPage from './pages/AcceptInvitationPage';
import DashboardPage from './pages/DashboardPage';
import UsersPage from './pages/UsersPage';
import AuditLogPage from './pages/AuditLogPage';
import InvoicesPage from './pages/InvoicesPage';
import SalesInvoicePdfPage from './pages/SalesInvoicePdfPage';
import SalesReportPage from './pages/SalesReportPage';
import PurchaseReportPage from './pages/PurchaseReportPage';
import SlspPage from './pages/SlspPage';
import PurchaseInvoicesPage from './pages/PurchaseInvoicesPage';
import PurchaseInvoiceCreatePage from './pages/PurchaseInvoiceCreatePage';
import PurchaseInvoiceDetailPage from './pages/PurchaseInvoiceDetailPage';
import Bir2307CertificatesPage from './pages/Bir2307CertificatesPage';
import Bir2307DetailPage from './pages/Bir2307DetailPage';
import Vat2550QPage from './pages/Vat2550QPage';
import ArAgingReportPage from './pages/ArAgingReportPage';
import ApAgingReportPage from './pages/ApAgingReportPage';
import WithholdingWorksheetPage from './pages/WithholdingWorksheetPage';
import AccountingPeriodsPage from './pages/AccountingPeriodsPage';
import InvoiceSeriesPage from './pages/InvoiceSeriesPage';
import SellerProfilePage from './pages/SellerProfilePage';
import CustomersPage from './pages/CustomersPage';
import SuppliersPage from './pages/SuppliersPage';
import TaxRatesPage from './pages/TaxRatesPage';
import TaxRegisterPage from './pages/TaxRegisterPage';
import Layout from './components/Layout';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <div style={{ color: '#fff', padding: 40 }}>Loading...</div>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/accept-invite" element={<PublicRoute><AcceptInvitationPage /></PublicRoute>} />
          <Route path="/" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/customers" element={<ProtectedRoute><CustomersPage /></ProtectedRoute>} />
          <Route path="/suppliers" element={<ProtectedRoute><SuppliersPage /></ProtectedRoute>} />
          <Route path="/invoice-series" element={<ProtectedRoute><InvoiceSeriesPage /></ProtectedRoute>} />
          <Route path="/seller-profile" element={<ProtectedRoute><SellerProfilePage /></ProtectedRoute>} />
          <Route path="/users" element={<ProtectedRoute><UsersPage /></ProtectedRoute>} />
          <Route path="/audit-logs" element={<ProtectedRoute><AuditLogPage /></ProtectedRoute>} />
          <Route path="/tax-rates" element={<ProtectedRoute><TaxRatesPage /></ProtectedRoute>} />
          <Route path="/invoices" element={<ProtectedRoute><InvoicesPage /></ProtectedRoute>} />
          <Route path="/invoices/:id/pdf" element={<ProtectedRoute><SalesInvoicePdfPage /></ProtectedRoute>} />
          <Route path="/reports/sales" element={<ProtectedRoute><SalesReportPage /></ProtectedRoute>} />
          <Route path="/reports/purchases" element={<ProtectedRoute><PurchaseReportPage /></ProtectedRoute>} />
          <Route path="/reports/ar-aging" element={<ProtectedRoute><ArAgingReportPage /></ProtectedRoute>} />
          <Route path="/reports/ap-aging" element={<ProtectedRoute><ApAgingReportPage /></ProtectedRoute>} />
          <Route path="/tax/withholding" element={<ProtectedRoute><WithholdingWorksheetPage /></ProtectedRoute>} />
          <Route path="/reports/tax-register" element={<ProtectedRoute><TaxRegisterPage /></ProtectedRoute>} />
          <Route path="/tax/slsp" element={<ProtectedRoute><SlspPage /></ProtectedRoute>} />
          <Route path="/periods" element={<ProtectedRoute><AccountingPeriodsPage /></ProtectedRoute>} />
          <Route path="/purchase-invoices" element={<ProtectedRoute><PurchaseInvoicesPage /></ProtectedRoute>} />
          <Route path="/purchase-invoices/new" element={<ProtectedRoute><PurchaseInvoiceCreatePage /></ProtectedRoute>} />
          <Route path="/purchase-invoices/:id" element={<ProtectedRoute><PurchaseInvoiceDetailPage /></ProtectedRoute>} />
          <Route path="/withholding-tax/2307" element={<ProtectedRoute><Bir2307CertificatesPage /></ProtectedRoute>} />
          <Route path="/withholding-tax/2307/:id" element={<ProtectedRoute><Bir2307DetailPage /></ProtectedRoute>} />
          <Route path="/tax/vat/2550q" element={<ProtectedRoute><Vat2550QPage /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

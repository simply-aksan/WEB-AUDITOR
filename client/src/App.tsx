import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuditLivePage } from './pages/AuditLivePage';
import { NewAuditPage } from './pages/NewAuditPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { ReportPage } from './pages/ReportPage';
import { SettingsPage } from './pages/SettingsPage';
import { WorkspacePage } from './pages/WorkspacePage';

export function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<WorkspacePage />} />
          <Route path="/projects/:id" element={<ProjectDetailPage />} />
          <Route path="/audit/new" element={<NewAuditPage />} />
          <Route path="/audits/:runId/live" element={<AuditLivePage />} />
          <Route path="/audits/:runId" element={<ReportPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

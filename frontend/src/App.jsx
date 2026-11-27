import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { ProtectedRoute } from './routes/ProtectedRoute.jsx';
import { PublicOnlyRoute } from './routes/PublicOnlyRoute.jsx';
import { AppLayout } from './components/layout/AppLayout.jsx';
import { Dashboard } from './pages/Dashboard.jsx';
import { DocumentAnalysis } from './pages/DocumentAnalysis.jsx';
import { KnowledgeMap } from './pages/KnowledgeMap.jsx';
import { LearningPath } from './pages/LearningPath.jsx';
import { AiChat } from './pages/AiChat.jsx';
import { QuizPractice } from './pages/QuizPractice.jsx';
import { AnswerPaperAnalyzer } from './pages/AnswerPaperAnalyzer.jsx';
import { KeyInsights } from './pages/KeyInsights.jsx';
import { Evaluation } from './pages/Evaluation.jsx';
import { Library } from './pages/Library.jsx';
import { ComingSoon } from './pages/ComingSoon.jsx';
import { Login } from './pages/Login.jsx';
import { Register } from './pages/Register.jsx';
import { NotFound } from './pages/NotFound.jsx';
import { FUTURE_SIDEBAR_ITEMS } from './utils/navigation.js';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <Login />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnlyRoute>
                <Register />
              </PublicOnlyRoute>
            }
          />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/document-analysis" element={<DocumentAnalysis />} />
            <Route path="/knowledge-map" element={<KnowledgeMap />} />
            <Route path="/learning-path" element={<LearningPath />} />
            <Route path="/ai-chat" element={<AiChat />} />
            <Route path="/quiz-practice" element={<QuizPractice />} />
            <Route path="/answer-paper-analyzer" element={<AnswerPaperAnalyzer />} />
            <Route path="/key-insights" element={<KeyInsights />} />
            <Route path="/evaluation" element={<Evaluation />} />
            <Route path="/library" element={<Library />} />
            {FUTURE_SIDEBAR_ITEMS.map((feature) => (
              <Route
                key={feature.key}
                path={feature.path}
                element={<ComingSoon feature={feature} />}
              />
            ))}
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

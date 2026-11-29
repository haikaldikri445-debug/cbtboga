import { useCallback, useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
import { AdminDashboardPage } from '@/src/pages/AdminDashboardPage';
import { AdminLoginPage } from '@/src/pages/AdminLoginPage';
import { ExamResultPage } from '@/src/pages/ExamResultPage';
import { ExamWorkspacePage } from '@/src/pages/ExamWorkspacePage';
import { StudentLoginPage } from '@/src/pages/StudentLoginPage';
import {
  ActiveExamPayload,
  ExamItem,
  ExamResultSummary,
  InstitutionProfile,
} from '@/src/types/cbt';

type ViewRoute =
  | 'student_login'
  | 'exam_workspace'
  | 'exam_result'
  | 'admin_login'
  | 'admin_dashboard';

export default function App() {
  const [route, setRoute] = useState<ViewRoute>('student_login');
  const [institution, setInstitution] = useState<InstitutionProfile | null>(null);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [isDark, setIsDark] = useState<boolean>(false);

  // Active Student Exam Session
  const [activeSession, setActiveSession] = useState<ActiveExamPayload | null>(null);
  const [examResult, setExamResult] = useState<ExamResultSummary | null>(null);

  // Admin Auth State (strictly in React memory, never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>('');

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const resp = await fetch('/api/public/bootstrap');
      if (resp.ok) {
        const data = await resp.json();
        setInstitution(data.institution);
        setExams(data.exams || []);
      }
    } catch {
      // handled gracefully
    } finally {
      setLoadingBootstrap(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleAdminLogout = useCallback(() => {
    setAdminToken(null);
    setAdminEmail('');
    void signOut(auth).catch(() => {});
    setRoute('student_login');
  }, []);

  if (loadingBootstrap) {
    return (
      <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-700 dark:text-slate-300 flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-semibold text-[#0F2447] dark:text-white">
            BOGACBT
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Menyiapkan ruang ujian...
          </p>
        </div>
      </div>
    );
  }

  if (route === 'exam_workspace' && activeSession) {
    return (
      <ExamWorkspacePage
        institution={institution}
        sessionData={activeSession}
        onFinished={(result) => {
          setExamResult(result);
          setActiveSession(null);
          setRoute('exam_result');
        }}
      />
    );
  }

  if (route === 'exam_result' && examResult) {
    return (
      <ExamResultPage
        institution={institution}
        result={examResult}
        onLogout={() => {
          setExamResult(null);
          void loadBootstrap();
          setRoute('student_login');
        }}
      />
    );
  }

  if (route === 'admin_login') {
    return (
      <AdminLoginPage
        institution={institution}
        onAuthenticated={(token, email) => {
          setAdminToken(token);
          setAdminEmail(email);
          setRoute('admin_dashboard');
        }}
        onBackToStudent={() => setRoute('student_login')}
      />
    );
  }

  if (route === 'admin_dashboard' && adminToken) {
    return (
      <AdminDashboardPage
        adminToken={adminToken}
        adminEmail={adminEmail}
        onLogout={handleAdminLogout}
        onInstitutionUpdated={() => void loadBootstrap()}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <StudentLoginPage
      institution={institution}
      exams={exams}
      isDark={isDark}
      onToggleTheme={toggleTheme}
      onLoginSuccess={(payload) => {
        setActiveSession(payload);
        setRoute('exam_workspace');
      }}
      onNavigateAdmin={() => {
        if (adminToken) {
          setRoute('admin_dashboard');
        } else {
          setRoute('admin_login');
        }
      }}
    />
  );
}

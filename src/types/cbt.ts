export interface InstitutionProfile {
  id: number;
  schoolName: string;
  logoUrl: string;
  academicYear: string;
  examEventName: string;
  passingScore: number;
  maxViolations?: number;
}

export type ExamDisplayMode = 'native' | 'iframe';

export interface ExamItem {
  id: number;
  title: string;
  subjectName: string;
  examUrl: string;
  displayMode?: ExamDisplayMode;
  openAt?: string | null;
  closeAt?: string | null;
  durationMinutes: number;
  examDate: string;
  examTime?: string;
  passingScore: number;
  isActive: boolean;
  randomizeQuestions: boolean;
  questionCount?: number;
}

export interface ParticipantItem {
  id: number;
  examNumber: string;
  fullName: string;
  nisn: string;
  className: string;
  isActive: boolean;
}

export type GoogleFormItemType =
  | 'short_text'
  | 'long_text'
  | 'single_choice'
  | 'dropdown'
  | 'multiple_choice'
  | 'linear_scale'
  | 'date'
  | 'time'
  | 'section_header'
  | 'title_desc'
  | 'image';

export interface GoogleFormOption {
  label: string;
  value?: string;
  isOther?: boolean;
  imageUrl?: string | null;
}

export interface GoogleFormItem {
  id: number;
  questionNumber: number | null;
  isIdentity?: boolean;
  type: GoogleFormItemType;
  title: string;
  description?: string;
  entryId?: string;
  required?: boolean;
  options?: GoogleFormOption[];
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  imageUrl?: string | null;
}

export interface NativeGoogleFormSchema {
  title: string;
  description: string;
  hasEmailField: boolean;
  pageCount: number;
  hasUnreachableImages?: boolean;
  items: GoogleFormItem[];
}

export interface ActiveExamPayload {
  sessionToken: string;
  sessionId: number;
  remainingSeconds: number;
  violationsCount: number;
  isLocked?: boolean;
  maxViolations?: number;
  participant: ParticipantItem;
  exam: {
    id: number;
    title: string;
    subjectName: string;
    examUrl: string;
    displayMode: ExamDisplayMode;
    openAt?: string | null;
    closeAt?: string | null;
    durationMinutes: number;
    passingScore: number;
  };
  nativeForm?: NativeGoogleFormSchema | null;
}

export interface ExamResultSummary {
  id: number;
  examId: number;
  participantId: number;
  totalCorrect: number;
  totalWrong: number;
  totalEmpty: number;
  finalScore: number;
  passingStatus: string;
  integrityStatus: string;
  completedAt: string;
  totalQuestions: number;
  passingScoreThreshold: number;
  examTitle: string;
  subjectName: string;
  participantName: string;
  examNumber: string;
  className: string;
  violationsCount: number;
}

export interface AdminResultRow {
  id: number;
  examId: number;
  participantId: number;
  totalCorrect: number;
  totalWrong: number;
  totalEmpty: number;
  finalScore: number;
  passingStatus: string;
  integrityStatus: string;
  completedAt: string;
  examNumber: string;
  fullName: string;
  nisn: string;
  className: string;
  examTitle: string;
  subjectName: string;
}

export interface AdminSessionRow {
  id: number;
  examId: number;
  participantId: number;
  startTime: string;
  endTime: string | null;
  remainingSeconds: number;
  isCompleted: boolean;
  isLocked?: boolean;
  violationsCount: number;
  statusNote: string;
  ipAddress: string | null;
  examNumber: string;
  fullName: string;
  className: string;
  subjectName: string;
}

export interface AdminOverviewData {
  institution: InstitutionProfile;
  metrics: {
    totalParticipants: number;
    totalExams: number;
    totalCompleted: number;
    notStartedCount: number;
    activeSessionsCount: number;
    flaggedCount: number;
    averageScore: number;
  };
  exams: ExamItem[];
  participants: ParticipantItem[];
  results: AdminResultRow[];
  sessions: AdminSessionRow[];
}

export interface SupabaseConfigView {
  supabaseUrl: string;
  storageBucket: string;
  isEnabled: boolean;
  envOverrideActive: boolean;
  hasAnonKey: boolean;
  hasServiceKey: boolean;
  anonKeyPreview: string | null;
  serviceKeyPreview: string | null;
  lastTestStatus: string | null;
  lastTestedAt: string | null;
}

export interface SupabaseTableCheck {
  table: string;
  exists: boolean;
  status: number;
}

export interface SupabaseTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  tables: SupabaseTableCheck[];
}

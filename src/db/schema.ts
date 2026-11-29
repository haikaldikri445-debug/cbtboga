import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Linked Firebase Auth Admin Users (required by Cloud SQL setup)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow(),
});

// Institution Profile & Global Exam Event Configuration
export const institutionSettings = pgTable('institution_settings', {
  id: serial('id').primaryKey(),
  schoolName: text('school_name').notNull().default('SMP NEGERI 3 BOJONG'),
  logoUrl: text('logo_url').notNull().default('/api/media/1'),
  academicYear: text('academic_year').notNull().default('2026/2027'),
  examEventName: text('exam_event_name')
    .notNull()
    .default('UJIAN CBT & ANDORID BOGA'),
  passingScore: integer('passing_score').notNull().default(75),
  maxViolations: integer('max_violations').notNull().default(3),
  adminPinHash: text('admin_pin_hash'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// Exams / Google Form Sessions Schedule
export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  subjectName: text('subject_name').notNull(),
  examUrl: text('exam_url').notNull().default(''),
  displayMode: text('display_mode').notNull().default('native'),
  openAt: timestamp('open_at'),
  closeAt: timestamp('close_at'),
  durationMinutes: integer('duration_minutes').notNull().default(90),
  examDate: text('exam_date').notNull().default('2026-11-27'),
  examTime: text('exam_time').notNull().default('07:30 - 09:00'),
  passingScore: integer('passing_score').notNull().default(75),
  isActive: boolean('is_active').notNull().default(true),
  randomizeQuestions: boolean('randomize_questions').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// Registered Students / Exam Participants
export const participants = pgTable('participants', {
  id: serial('id').primaryKey(),
  examNumber: text('exam_number').notNull().unique(),
  fullName: text('full_name').notNull(),
  nisn: text('nisn').notNull().default(''),
  className: text('class_name').notNull().default('IX A'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

// Question Bank (Supports Pilihan Ganda, PG Kompleks >1 Jawaban, Menjodohkan, KaTeX, & Images)
export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  questionNumber: integer('question_number').notNull(),
  questionType: text('question_type').notNull().default('single_choice'),
  questionText: text('question_text').notNull(),
  imageUrl: text('image_url'),
  optionA: text('option_a').notNull().default(''),
  optionB: text('option_b').notNull().default(''),
  optionC: text('option_c').notNull().default(''),
  optionD: text('option_d').notNull().default(''),
  optionE: text('option_e').notNull().default(''),
  optionAImage: text('option_a_image'),
  optionBImage: text('option_b_image'),
  optionCImage: text('option_c_image'),
  optionDImage: text('option_d_image'),
  optionEImage: text('option_e_image'),
  matchingPairsJson: text('matching_pairs_json').notNull().default('[]'),
  correctAnswer: text('correct_answer').notNull(),
  scoreWeight: integer('score_weight').notNull().default(1),
});

// Active & Completed Exam Sessions
export const examSessions = pgTable(
  'exam_sessions',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    sessionToken: text('session_token').notNull().unique(),
    questionOrderJson: text('question_order_json').notNull().default('[]'),
    startTime: timestamp('start_time').defaultNow().notNull(),
    endTime: timestamp('end_time'),
    remainingSeconds: integer('remaining_seconds').notNull(),
    isCompleted: boolean('is_completed').notNull().default(false),
    isLocked: boolean('is_locked').notNull().default(false),
    violationsCount: integer('violations_count').notNull().default(0),
    statusNote: text('status_note').notNull().default('Normal'),
    ipAddress: text('ip_address'),
  },
  (table) => [
    uniqueIndex('exam_sessions_exam_participant_idx').on(
      table.examId,
      table.participantId
    ),
  ]
);

// Per-Item Student Answers with Doubtful Flag
export const studentAnswers = pgTable(
  'student_answers',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => examSessions.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    selectedOption: text('selected_option'),
    isDoubtful: boolean('is_doubtful').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('student_answers_session_question_idx').on(
      table.sessionId,
      table.questionId
    ),
  ]
);

// Final Graded Exam Results
export const examResults = pgTable(
  'exam_results',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    totalCorrect: integer('total_correct').notNull().default(0),
    totalWrong: integer('total_wrong').notNull().default(0),
    totalEmpty: integer('total_empty').notNull().default(0),
    finalScore: integer('final_score').notNull().default(0),
    passingStatus: text('passing_status').notNull().default('Belum Lulus'),
    integrityStatus: text('integrity_status').notNull().default('Normal'),
    completedAt: timestamp('completed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('exam_results_exam_participant_idx').on(
      table.examId,
      table.participantId
    ),
  ]
);

// Persistent Media Assets (Stimulus & Option Images uploaded by Admin)
export const mediaAssets = pgTable('media_assets', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  dataBase64: text('data_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Admin-configured Supabase API Integration (Keys encrypted server-side)
export const supabaseIntegrations = pgTable('supabase_integrations', {
  id: serial('id').primaryKey(),
  supabaseUrl: text('supabase_url').notNull().default(''),
  anonKeyEnc: text('anon_key_enc'),
  serviceKeyEnc: text('service_key_enc'),
  storageBucket: text('storage_bucket').notNull().default('cbt-media'),
  isEnabled: boolean('is_enabled').notNull().default(false),
  lastTestStatus: text('last_test_status'),
  lastTestedAt: timestamp('last_tested_at'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// Drizzle Relations
export const examsRelations = relations(exams, ({ many }) => ({
  questions: many(questions),
  sessions: many(examSessions),
  results: many(examResults),
}));

export const questionsRelations = relations(questions, ({ one }) => ({
  exam: one(exams, {
    fields: [questions.examId],
    references: [exams.id],
  }),
}));

export const participantsRelations = relations(participants, ({ many }) => ({
  sessions: many(examSessions),
  results: many(examResults),
}));

export const examSessionsRelations = relations(examSessions, ({ one, many }) => ({
  exam: one(exams, {
    fields: [examSessions.examId],
    references: [exams.id],
  }),
  participant: one(participants, {
    fields: [examSessions.participantId],
    references: [participants.id],
  }),
  answers: many(studentAnswers),
}));

export const studentAnswersRelations = relations(studentAnswers, ({ one }) => ({
  session: one(examSessions, {
    fields: [studentAnswers.sessionId],
    references: [examSessions.id],
  }),
  question: one(questions, {
    fields: [studentAnswers.questionId],
    references: [questions.id],
  }),
}));

export const examResultsRelations = relations(examResults, ({ one }) => ({
  exam: one(exams, {
    fields: [examResults.examId],
    references: [exams.id],
  }),
  participant: one(participants, {
    fields: [examResults.participantId],
    references: [participants.id],
  }),
}));

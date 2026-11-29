import crypto from 'crypto';
import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  examResults,
  examSessions,
  exams,
  institutionSettings,
  participants,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureInitialSeed(): Promise<void> {
  if (seedPromise) {
    return seedPromise;
  }

  seedPromise = (async () => {
    try {
      const [{ value: settingsCount }] = await db
        .select({ value: count() })
        .from(institutionSettings);

      if (Number(settingsCount) > 0) {
        return;
      }

      // 1. Institution Settings
      await db.insert(institutionSettings).values({
        schoolName: 'SMP Negeri 3 Bojong',
        logoUrl: '/src/assets/images/logo_madrasah_crest_1795798867966.jpg',
        academicYear: '2026/2027',
        examEventName: 'UJIAN CBT & ANDORID BOGA',
        passingScore: 75,
        adminPinHash: null, // Claimed on first-run admin setup or overridden by process.env.ADMIN_PIN
      });

      // 2. Sample Google Form Exam (admin updates examUrl with real Google Form link)
      const insertedExams = await db
        .insert(exams)
        .values([
          {
            title: 'Penilaian Akhir Semester',
            subjectName: 'Penilaian Akhir Semester',
            examUrl: 'https://docs.google.com/forms/d/e/1FAIpQLSfDummyExample/viewform',
            durationMinutes: 90,
            examDate: '2026-11-28',
            examTime: '07:30 - 09:00',
            passingScore: 75,
            isActive: true,
            randomizeQuestions: false,
          },
        ])
        .returning();

      const sampleExam = insertedExams[0];

      // 3. Participants
      const insertedParticipants = await db
        .insert(participants)
        .values([
          {
            examNumber: '2026-001',
            fullName: 'Ahmad Fauzan',
            nisn: '0091234501',
            className: 'IX A',
            isActive: true,
          },
          {
            examNumber: '2026-002',
            fullName: 'Siti Aisyah Rahma',
            nisn: '0091234502',
            className: 'IX A',
            isActive: true,
          },
          {
            examNumber: '2026-003',
            fullName: 'Muhammad Rizky Pratama',
            nisn: '0091234503',
            className: 'IX B',
            isActive: true,
          },
        ])
        .returning();

      const p2 = insertedParticipants[1];
      await db.insert(examSessions).values([
        {
          examId: sampleExam.id,
          participantId: p2.id,
          sessionToken: crypto.randomBytes(24).toString('hex'),
          questionOrderJson: '[]',
          remainingSeconds: 1840,
          isCompleted: true,
          violationsCount: 0,
          statusNote: 'Selesai',
          ipAddress: '10.24.1.12',
        },
      ]);

      await db.insert(examResults).values([
        {
          examId: sampleExam.id,
          participantId: p2.id,
          totalCorrect: 0,
          totalWrong: 0,
          totalEmpty: 0,
          finalScore: 0,
          passingStatus: 'Terkirim via Google Form',
          integrityStatus: 'Normal',
        },
      ]);
    } catch (error) {
      console.error('Initial seed error:', error);
      seedPromise = null;
      throw error;
    }
  })();

  return seedPromise;
}

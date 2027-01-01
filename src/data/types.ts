export type Skill = 'meaning' | 'listening' | 'pinyin-tone' | 'writing';

export interface DictEntry {
  dictId: string; syllabusNo?: number; hanzi: string; pinyin: string;
  pinyinPlain: string; pos?: string; senses: string[]; hskLevel: number;
  hskStandard: 'HSK3.0-2025'; characters: string[];
  exampleZh?: string | null; exampleEn?: string | null;
  audioId?: string | null; introducedIn?: string | null;
}

export interface CharacterEntry {
  char: string; pinyin: string[]; radical?: string | null;
  components: string[]; meaningHint?: string | null;
  strokeCount?: number | null;
  /** Merged stroke file + Unicode hex key, ASCII only. */
  strokesRef: string;
  isWritingChar: boolean; hskLevel: number;
}

export interface FsrsCard {
  cardId: string; dictId: string; skill: Skill;
  source: 'lesson' | 'favorite' | 'mistake';
  introducedIn?: string | null;
  due: string; stability: number; difficulty: number;
  elapsedDays: number; scheduledDays: number;
  reps: number; lapses: number; state: number;
  lastReview?: string | null; suspended?: boolean;
  /** ts-fsrs learning_steps, persisted verbatim (M1.3). */
  learningSteps?: number;
  createdAt?: string;
  /** First time any card of this word was actually studied (M1 quota:
   *  daily new-word allowance counts from here, not createdAt). */
  firstReviewedAt?: string | null;
}

export interface Mistake {
  mistakeId: string; dictId: string; lessonId?: string | null;
  kind: string; detailEn?: string;
  count: number; correctStreak: number; resolved: boolean;
  lastAt: string; resolvedAt?: string | null;
  /** Idempotency marker for quiz-answer recording (review6 #2):
   *  retrying the same attempt must not double-count. */
  lastQuizAttemptId?: string | null;
}

export interface ReviewLogEntry {
  cardId: string; dictId: string; skill: Skill;
  rating: number; // 1 Again 2 Hard 3 Good 4 Easy
  stateBefore: number; reviewedAt: string; dueAfter: string;
  source?: 'review' | 'quiz' | 'listening';
}

export interface StrokeData {
  strokes: string[];
  medians: number[][][];
}

export interface Settings {
  dailyNewWords: number;        // default 6 (range 5-6 recommended)
  writingReinforcement: boolean; // writing cards only when on, or after tracing
  pinyinMode: 'always' | 'tap' | 'hidden';
  speechRate: number;
  theme: 'light' | 'dark' | 'system';
  /** Gentle haptic taps at two moments only (writing complete,
   *  review queue cleared). Default on, very light. */
  haptics: boolean;
  /** Dictionary word pronunciation voice (v0.3.0). */
  wordVoice: 'female' | 'male';
}

export const DEFAULT_SETTINGS: Settings = {
  dailyNewWords: 6,
  writingReinforcement: false,
  pinyinMode: 'always',
  speechRate: 1,
  theme: 'system',
  haptics: true,
  wordVoice: 'female',
};

// ---- Lesson content types (mirror schema/lesson.schema.json) ----
export interface Token {
  t: string; dictId?: string; pinyin?: string; gloss?: string;
  spokenPinyin?: string; sandhiNote?: string; tone: number[];
}
export interface Sentence {
  id: string; zh: string; tokens: Token[]; en: string;
  audioId?: string | null; speaker?: string;
}
export interface QuizItem {
  id: string; kind: string; promptEn?: string; options?: string[];
  answer: string; dictId?: string; explainEn?: string;
  audioId?: string | null; sentence?: Sentence;
}
export interface RoleplayNode {
  id: string; speaker: 'npc' | 'learner' | 'system';
  sentence?: Sentence; next?: string; promptEn?: string; summaryEn?: string;
  speakMode?: string;
  choices?: { id: string; sentence: Sentence; correct: boolean; feedbackEn?: string; next: string }[];
}
export interface Block {
  id: string; type: string; titleEn?: string; noteEn?: string; sceneEn?: string;
  sentences?: Sentence[]; examples?: Sentence[]; wordIds?: string[];
  grammarPointId?: string; explainEn?: string; pattern?: string;
  rows?: { label: string; cells: string[] }[];
  items?: QuizItem[]; nodes?: RoleplayNode[]; startNodeId?: string;
  sentenceIds?: string[]; charIds?: string[]; mode?: string;
  paragraphs?: Sentence[][];
}
export interface Lesson {
  schemaVersion: number; contentVersion: string; lessonId: string;
  stage: string; order: number; titleEn: string; titleZh?: string;
  canDoEn: string; newWordIds: string[]; newCharIds: string[];
  grammarPointIds?: string[]; blocks: Block[];
  /** Optional 20-40 word English culture note (M2 spec), shown as a
   *  minimal card at the bottom of the lesson/dialogue page. */
  cultureNote?: string;
}
export interface LessonProgress {
  lessonId: string;
  status: 'not-started' | 'in-progress' | 'completed';
  currentBlockIndex: number;
  completedBlockIds: string[];
  updatedAt: string;
  completedAt?: string | null;
  /** M1.2: per-block roleplay state + speaking self-ratings (resumable). */
  roleplay?: Record<string, unknown>;
  speaking?: Record<string, string>;
  /** M1.3: characters actually traced/recalled, char -> completion record. */
  writing?: Record<string, { mode: 'trace' | 'recall'; completedAt: string; errors: number }>;
}

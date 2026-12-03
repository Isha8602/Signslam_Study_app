import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { LEARNING_LESSON_IDS, LEARNING_LESSONS } from '../config/learningLessons';
import type { DrillStatus } from '../types';
import type { AcceptEvidence } from './acceptTypes';
import { useGlobalStore } from './globalStore';
import { readLegacyProgress } from './legacyProgress';
import { getAcceptBlockReason } from '../recognition/acceptRule';

export type LessonProgress = { completedItems: string[]; completed: boolean };
type LearningState = {
  currentLessonId: string;
  currentLetterIndex: number;
  currentWord: string;
  currentWordIndex: number;
  activeWordLesson: boolean;
  progress: Record<string, LessonProgress>;
  masteredLetters: string[];
  completedWords: string[];
  completedLessonNotice: string;
  lastCompletedWord: string;
  lastLessonXpEarned: number;
  lessonXpSoFar: number;
  status: DrillStatus;
  lastAcceptedAt: number;
  lastIndexAdvanceAt: number;
  lastAcceptedLetter: string;
  poseReleased: boolean;
  accuracy: number;
  selectLesson: (id: string) => void;
  selectLessonItem: (lessonId: string, index: number) => void;
  setLetterIndex: (index: number) => void;
  rewindLetter: () => void;
  advanceLetter: (expectedIndex?: number) => void;
  setStatus: (status: DrillStatus) => void;
  pauseSession: () => void;
  resetTargetSession: () => void;
  setAccuracy: (value: number) => void;
  releasePose: () => void;
  startWordLesson: (word: string) => void;
  stopWordLesson: () => void;
  setWordIndex: (index: number) => void;
  clearCompletedLessonNotice: () => void;
  acceptLetter: (evidence: AcceptEvidence, onAccepted?: () => void) => boolean;
};

const lessonById = (id: string) => LEARNING_LESSONS.find(lesson => lesson.id === id) ?? LEARNING_LESSONS[0]!;
const emptyProgress = (): Record<string, LessonProgress> => Object.fromEntries(LEARNING_LESSONS.map(lesson => [lesson.id, { completedItems: [], completed: false }]));
const learningWords = new Set(LEARNING_LESSONS.filter(lesson => lesson.type === 'words').flatMap(lesson => lesson.items));
const legacyLearning = readLegacyProgress();
let lastLearningAcceptedFrameAt = -1;

function migrateProgress(value: unknown): Record<string, LessonProgress> {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result = emptyProgress();
  for (const lesson of LEARNING_LESSONS) {
    const old = source[lesson.id] as Partial<LessonProgress> | undefined;
    if (!old || !Array.isArray(old.completedItems)) continue;
    const completedItems = old.completedItems.filter((item): item is string => typeof item === 'string' && lesson.items.includes(item));
    if (old.completed === true && completedItems.length === 0) continue;
    result[lesson.id] = { completedItems: [...new Set(completedItems)], completed: completedItems.length === lesson.items.length };
  }
  return result;
}

const initialLessonId = LEARNING_LESSON_IDS[0]!;
const migratedState = (persisted: unknown) => {
  const old = (persisted ?? {}) as Record<string, unknown>;
  const progress = migrateProgress(old.progress);
  const currentLessonId = LEARNING_LESSON_IDS.includes(old.currentLessonId as string) ? old.currentLessonId as string : initialLessonId;
  const active = lessonById(currentLessonId);
  const currentLetterIndex = Math.max(0, Math.min(active.items.length - 1, Number(old.currentLetterIndex) || 0));
  const currentWord = active.type === 'words' && active.items[currentLetterIndex] ? active.items[currentLetterIndex]! : '';
  return {
    currentLessonId, currentLetterIndex, currentWord,
    currentWordIndex: Math.max(0, Math.min(Math.max(0, currentWord.length - 1), Number(old.currentWordIndex) || 0)),
    activeWordLesson: active.type === 'words' && old.activeWordLesson === true,
    progress,
    masteredLetters: Array.isArray(old.masteredLetters) ? old.masteredLetters.filter((letter): letter is string => typeof letter === 'string' && /^[A-Z]$/i.test(letter)) : [],
    completedWords: Array.isArray(old.completedWords) ? old.completedWords.filter((word): word is string => typeof word === 'string' && learningWords.has(word)) : [],
    completedLessonNotice: '', lastCompletedWord: '', lastLessonXpEarned: 0, lessonXpSoFar: Number(old.lessonXpSoFar) || 0, status: 'idle' as DrillStatus, lastAcceptedAt: 0, lastIndexAdvanceAt: 0,
    lastAcceptedLetter: '', poseReleased: true, accuracy: 0,
  };
};

const initial = migratedState({
  currentLessonId: legacyLearning.currentLessonId,
  currentLetterIndex: legacyLearning.currentIndex,
  progress: undefined,
});

export const useLearningStore = create<LearningState>()(persist((set, get) => ({
  ...initial,
  selectLesson: id => set(state => {
    const nextIndex = LEARNING_LESSON_IDS.indexOf(id);
    if (nextIndex < 0 || (nextIndex > 0 && !state.progress[LEARNING_LESSONS[nextIndex - 1]!.id]?.completed)) return state;
    const lesson = lessonById(id); const itemIndex = lesson.items.findIndex(item => !state.progress[id]?.completedItems.includes(item));
    const nextItemIndex = itemIndex < 0 ? 0 : itemIndex; const word = lesson.type === 'words' ? lesson.items[nextItemIndex]! : '';
    return { currentLessonId: id, currentLetterIndex: nextItemIndex, currentWord: word, currentWordIndex: 0, activeWordLesson: false, status: 'idle', lastAcceptedAt: 0, lastIndexAdvanceAt: 0, lastAcceptedLetter: '', poseReleased: true, completedLessonNotice: '', lastCompletedWord: '', lastLessonXpEarned: 0, lessonXpSoFar: 0 };
  }),
  selectLessonItem: (lessonId, index) => set(state => {
    const lesson = lessonById(lessonId); const lessonIndex = LEARNING_LESSON_IDS.indexOf(lessonId);
    if (lessonIndex < 0 || (lessonIndex > 0 && !state.progress[LEARNING_LESSONS[lessonIndex - 1]!.id]?.completed) || index < 0 || index >= lesson.items.length) return state;
    return { currentLessonId: lessonId, currentLetterIndex: index, currentWord: lesson.type === 'words' ? lesson.items[index]! : '', currentWordIndex: 0, activeWordLesson: lesson.type === 'words', status: lesson.type === 'words' ? 'waiting' : 'idle', lastAcceptedAt: 0, lastIndexAdvanceAt: 0, lastAcceptedLetter: '', poseReleased: true, completedLessonNotice: '', lastCompletedWord: '', lessonXpSoFar: 0 };
  }),
  setLetterIndex: index => set(state => { const lesson = lessonById(state.currentLessonId); const currentLetterIndex = Math.max(0, Math.min(lesson.items.length - 1, index)); return { currentLetterIndex, currentWord: lesson.type === 'words' ? lesson.items[currentLetterIndex]! : '', currentWordIndex: 0, activeWordLesson: lesson.type === 'words', status: 'waiting', lastAcceptedAt: 0, lastIndexAdvanceAt: performance.now(), lastAcceptedLetter: '', poseReleased: true }; }),
  rewindLetter: () => set(state => { const currentLetterIndex = Math.max(0, state.currentLetterIndex - 1); const lesson = lessonById(state.currentLessonId); return { currentLetterIndex, currentWord: lesson.type === 'words' ? lesson.items[currentLetterIndex]! : '', currentWordIndex: 0, activeWordLesson: lesson.type === 'words', lastIndexAdvanceAt: performance.now(), lastAcceptedAt: 0, lastAcceptedLetter: '', poseReleased: true, status: 'waiting' }; }),
  advanceLetter: expectedIndex => set(state => { if (state.currentLetterIndex !== expectedIndex) return state; const lesson = lessonById(state.currentLessonId); const currentLetterIndex = Math.min(lesson.items.length - 1, state.currentLetterIndex + 1); return { currentLetterIndex, currentWord: lesson.type === 'words' ? lesson.items[currentLetterIndex]! : '', currentWordIndex: 0, activeWordLesson: lesson.type === 'words', lastIndexAdvanceAt: performance.now(), lastAcceptedAt: 0, lastAcceptedLetter: '', poseReleased: true, status: 'waiting' }; }),
  setStatus: status => set({ status }),
  pauseSession: () => set({ status: 'idle', lastAcceptedAt: 0, lastIndexAdvanceAt: 0, lastAcceptedLetter: '', poseReleased: true }),
  resetTargetSession: () => set({ lastIndexAdvanceAt: 0 }),
  setAccuracy: accuracy => set({ accuracy }),
  releasePose: () => set({ poseReleased: true }),
  startWordLesson: word => {
    const state = get();
    const found = LEARNING_LESSONS.find(lesson => lesson.type === 'words' && lesson.items.includes(word));
    if (!found) return;
    const lessonIndex = LEARNING_LESSON_IDS.indexOf(found.id);
    if (lessonIndex > 0 && !state.progress[LEARNING_LESSONS[lessonIndex - 1]!.id]?.completed) return;
    const index = found.items.indexOf(word);
    set({ currentLessonId: found.id, currentLetterIndex: index, currentWord: word, currentWordIndex: 0, activeWordLesson: true, status: 'waiting', lastAcceptedAt: 0, lastAcceptedLetter: '', poseReleased: true, lastCompletedWord: '' });
  },
  stopWordLesson: () => set({ activeWordLesson: false, currentWord: '', currentWordIndex: 0, status: 'idle', lastAcceptedAt: 0, lastAcceptedLetter: '', poseReleased: true }),
  setWordIndex: index => set(state => ({ currentWordIndex: Math.max(0, Math.min(state.currentWord.length - 1, index)), status: 'waiting', lastIndexAdvanceAt: performance.now(), lastAcceptedAt: 0, lastAcceptedLetter: '', poseReleased: true })),
  clearCompletedLessonNotice: () => set({ completedLessonNotice: '' }),
  acceptLetter: (evidence, onAccepted) => {
    const state = get(); const lesson = lessonById(state.currentLessonId); const item = lesson.items[state.currentLetterIndex];
    const isWord = lesson.type === 'words'; const characterIndex = isWord ? state.currentWordIndex : 0;
    const target = item?.[characterIndex]?.toUpperCase(); const now = performance.now();
    const reason = getAcceptBlockReason(evidence, { expectedTarget: target, status: state.status, lastIndexAdvanceAt: state.lastIndexAdvanceAt, lastAcceptedLetter: state.lastAcceptedLetter, poseReleased: state.poseReleased, lastAcceptedFrameAt: lastLearningAcceptedFrameAt }, now);
    if (reason) { console.info('[SignSlam] ACCEPT_BLOCKED', { source: 'learning', reason, target: evidence.target, lessonId: lesson.id, item, index: state.currentLetterIndex, holdMs: evidence.holdMs }); return false; }
    const wordComplete = !isWord || characterIndex + 1 >= item!.length;
    const nextWordIndex = wordComplete ? 0 : characterIndex + 1;
    const nextItemIndex = wordComplete ? state.currentLetterIndex + 1 : state.currentLetterIndex;
    const lessonComplete = wordComplete && nextItemIndex >= lesson.items.length;
    const previousProgress = state.progress[lesson.id] ?? { completedItems: [], completed: false };
    const alreadyDone = previousProgress.completedItems.includes(item!);
    const completedItems = wordComplete && !alreadyDone ? [...previousProgress.completedItems, item!] : previousProgress.completedItems;
    const completed = lessonComplete ? completedItems.length === lesson.items.length : previousProgress.completed;
    const nextProgress = { completedItems, completed };
    const nextItem = lesson.items[nextItemIndex]; const nextCurrentWord = isWord && !lessonComplete ? nextItem ?? item! : '';
    const nextTarget = isWord ? (wordComplete ? nextItem?.[0]?.toUpperCase() : item?.[nextWordIndex]?.toUpperCase()) : lesson.items[nextItemIndex]?.toUpperCase();
    const poseReleased = nextTarget !== target;
    const masteredLetters = !isWord && !state.masteredLetters.includes(item!.toLowerCase()) ? [...state.masteredLetters, item!.toLowerCase()] : state.masteredLetters;
    const completedWords = isWord && wordComplete && !state.completedWords.includes(item!) ? [...state.completedWords, item!] : state.completedWords;
    const lessonBonus = lessonComplete && !previousProgress.completed ? 50 : 0;
    const xp = alreadyDone ? 0 : 10 + lessonBonus;
    const lessonXpEarned = state.lessonXpSoFar + xp;
    onAccepted?.();
    lastLearningAcceptedFrameAt = evidence.frameAt;
    if (xp) useGlobalStore.getState().addXP('learning', xp);
    set({
      progress: { ...state.progress, [lesson.id]: nextProgress }, currentLetterIndex: lessonComplete ? state.currentLetterIndex : nextItemIndex,
      currentWord: nextCurrentWord, currentWordIndex: nextWordIndex, activeWordLesson: isWord && !lessonComplete,
      masteredLetters, completedWords, completedLessonNotice: lessonComplete && !previousProgress.completed ? lesson.id : '', lastCompletedWord: isWord && wordComplete ? item! : '', lastLessonXpEarned: lessonComplete ? lessonXpEarned : 0, lessonXpSoFar: lessonComplete ? 0 : lessonXpEarned,
      status: lessonComplete ? 'passed' : 'waiting', lastAcceptedAt: now, lastIndexAdvanceAt: now,
      lastAcceptedLetter: target!, poseReleased,
    });
    console.info('[SignSlam] LEARNING_ADVANCED', { lessonId: lesson.id, item, characterIndex, wordComplete, lessonComplete, xp, holdMs: evidence.holdMs });
    return true;
  },
}), {
  name: 'signslam-learning', version: 3, storage: createJSONStorage(() => localStorage),
  migrate: (persisted: unknown) => migratedState(persisted),
  partialize: state => ({ currentLessonId: state.currentLessonId, currentLetterIndex: state.currentLetterIndex, currentWord: state.currentWord, currentWordIndex: state.currentWordIndex, activeWordLesson: state.activeWordLesson, progress: state.progress, masteredLetters: state.masteredLetters, completedWords: state.completedWords, lessonXpSoFar: state.lessonXpSoFar }),
}));

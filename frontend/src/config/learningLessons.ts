export type LearningLesson = { id: string; title: string; type: 'letters' | 'words'; items: string[] };

export const LEARNING_LESSONS: LearningLesson[] = [
  { id: 'alphabet-1', title: 'Alphabet 1', type: 'letters', items: ['A', 'B', 'C', 'D', 'E'] },
  { id: 'alphabet-2', title: 'Alphabet 2', type: 'letters', items: ['F', 'G', 'H', 'I', 'J'] },
  { id: 'alphabet-3', title: 'Alphabet 3', type: 'letters', items: ['K', 'L', 'M', 'N', 'O'] },
  { id: 'alphabet-4', title: 'Alphabet 4', type: 'letters', items: ['P', 'Q', 'R', 'S', 'T'] },
  { id: 'alphabet-5', title: 'Alphabet 5', type: 'letters', items: ['U', 'V', 'W', 'X', 'Y'] },
  { id: 'alphabet-6', title: 'Alphabet 6', type: 'letters', items: ['Z', 'A', 'E', 'I', 'O', 'U'] },
  { id: 'easy-words-1', title: 'Easy words 1', type: 'words', items: ['HI', 'NO', 'YES', 'OK', 'UP', 'GO', 'ME'] },
  { id: 'easy-words-2', title: 'Easy words 2', type: 'words', items: ['WE', 'CAT', 'DOG', 'SUN', 'BED', 'CUP', 'HAT'] },
  { id: 'easy-words-3', title: 'Easy words 3', type: 'words', items: ['MAP', 'PEN', 'BOX', 'KEY', 'BAG', 'EGG', 'ICE', 'FUN'] },
];

export const LEARNING_LESSON_IDS = LEARNING_LESSONS.map(lesson => lesson.id);
export const LEARNING_TOTAL_ITEMS = LEARNING_LESSONS.reduce((sum, lesson) => sum + lesson.items.length, 0);

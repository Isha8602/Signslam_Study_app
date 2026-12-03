import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Lock, Sparkles } from 'lucide-react';
import CameraStage from './CameraStage';
import { Icon } from './Icons';
import { useLearningStore } from '../lib/learningStore';
import { useGlobalStore } from '../lib/globalStore';
import { LEARNING_LESSONS, LEARNING_TOTAL_ITEMS } from '../config/learningLessons';

const fingerTips = [[12, 8],[19, 5],[31, 5],[40, 8],[44, 14],[41, 22],[36, 29],[31, 31],[26, 29],[23, 22],[20, 17],[17, 21],[15, 25],[13, 22],[14, 16],[16, 13],[12, 17],[10, 20],[9, 17],[10, 13],[12, 12]];

export default function Curriculum() {
  const currentLessonId = useLearningStore(s => s.currentLessonId);
  const currentItemIndex = useLearningStore(s => s.currentLetterIndex);
  const currentWord = useLearningStore(s => s.currentWord);
  const currentWordIndex = useLearningStore(s => s.currentWordIndex);
  const activeWordLesson = useLearningStore(s => s.activeWordLesson);
  const progressByLesson = useLearningStore(s => s.progress);
  const masteredLetters = useLearningStore(s => s.masteredLetters);
  const status = useLearningStore(s => s.status);
  const completedLessonNotice = useLearningStore(s => s.completedLessonNotice);
  const lastCompletedWord = useLearningStore(s => s.lastCompletedWord);
  const lastLessonXpEarned = useLearningStore(s => s.lastLessonXpEarned);
  const selectLesson = useLearningStore(s => s.selectLesson);
  const selectLessonItem = useLearningStore(s => s.selectLessonItem);
  const startWordLesson = useLearningStore(s => s.startWordLesson);
  const stopWordLesson = useLearningStore(s => s.stopWordLesson);
  const clearCompletedLessonNotice = useLearningStore(s => s.clearCompletedLessonNotice);
  const points = useGlobalStore(s => s.totalXP);
  const reduceMotion = useReducedMotion();
  const [imageFailed, setImageFailed] = useState(false);
  const [toast, setToast] = useState('');
  const spokenWordRef = useRef('');
  const lessonIndex = Math.max(0, LEARNING_LESSONS.findIndex(item => item.id === currentLessonId));
  const currentLesson = LEARNING_LESSONS[lessonIndex]!;
  const progress = progressByLesson[currentLesson.id] ?? { completedItems: [], completed: false };
  const currentItem = currentLesson.items[currentItemIndex] ?? currentLesson.items[0]!;
  const currentTarget = currentLesson.type === 'words' ? currentWord[currentWordIndex] ?? currentWord[0] ?? '' : currentItem;
  const completedLessons = LEARNING_LESSONS.filter(lesson => progressByLesson[lesson.id]?.completed).length;
  const completedItems = LEARNING_LESSONS.reduce((sum, lesson) => sum + (progressByLesson[lesson.id]?.completedItems.length ?? 0), 0);
  const progressPercent = Math.round(completedLessons / LEARNING_LESSONS.length * 100);
  const completedSigns = Math.min(26, masteredLetters.length);
  const totalSignsLeft = Math.max(0, LEARNING_TOTAL_ITEMS - completedItems);
  const completedLesson = LEARNING_LESSONS.find(lesson => lesson.id === completedLessonNotice);
  const nextLesson = completedLesson ? LEARNING_LESSONS[LEARNING_LESSONS.findIndex(lesson => lesson.id === completedLesson.id) + 1] : null;
  const srcFor = (letter: string) => ['j', 'z'].includes(letter.toLowerCase()) ? `/reference/${letter.toLowerCase()}.svg` : `/reference/${letter.toLowerCase()}.jpg`;
  const referenceTarget = currentTarget.toLowerCase();
  const lessonIsComplete = progress.completed;
  useEffect(() => { setImageFailed(false); }, [currentLessonId, currentItemIndex, currentWordIndex]);
  useEffect(() => {
    const nextTarget = currentLesson.type === 'words' ? currentWord[currentWordIndex + 1] ?? currentLesson.items[currentItemIndex + 1]?.[0] ?? '' : currentLesson.items[currentItemIndex + 1] ?? '';
    for (const letter of [currentTarget, nextTarget]) {
      if (!/^[A-Z]$/.test(letter)) continue;
      const image = new Image(); image.src = srcFor(letter);
    }
  }, [currentLesson, currentItemIndex, currentTarget, currentWord, currentWordIndex]);
  useEffect(() => {
    if (!lastCompletedWord) { spokenWordRef.current = ''; return; }
    if (lastCompletedWord === spokenWordRef.current) return;
    spokenWordRef.current = lastCompletedWord;
    if ('speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(lastCompletedWord));
    }
  }, [lastCompletedWord]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const lessonSubtitle = (lesson: typeof LEARNING_LESSONS[number]) => lesson.type === 'words'
    ? `${lesson.items.length} words`
    : `${lesson.id === 'alphabet-6' ? 'Z + review' : `${lesson.items[0]}-${lesson.items[lesson.items.length - 1]}`} · ${lesson.items.length} signs`;
  const locked = (index: number) => index > 0 && !progressByLesson[LEARNING_LESSONS[index - 1]!.id]?.completed;
  const openLesson = (index: number) => {
    const lesson = LEARNING_LESSONS[index]!;
    if (locked(index)) { setToast(`Complete lesson ${index} first`); return; }
    selectLesson(lesson.id);
  };
  const activeLetter = currentLesson.type === 'letters';

  return <main className="page-grid curriculum-grid">
    <section className="left-column">
      <div className="section-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>YOUR LEARNING SPACE</div><h1>Ready to <span className="text-blue">sign?</span></h1><p>One sign at a time. You're doing great.</p></div><div className="heading-streak"><span className="streak-flame"><Icon name="book"/></span><div><strong>{completedSigns} signs learned</strong><small>Keep building your alphabet</small></div></div></div>
      <div className="drill-card card-surface">
        <div className="drill-card-header"><div><div className="eyebrow small-eyebrow">UP NEXT <span className="current-badge">{lessonIsComplete ? 'LESSON COMPLETE' : 'CURRENT SIGN'}</span></div><h2>{activeLetter ? <>TARGET SIGN: <span>Letter {currentTarget}</span></> : <>WORD LESSON: <span>{currentWord || currentItem}</span></>}</h2></div></div>
        {activeLetter && !completedLessonNotice
          ? <CameraStage letter={currentTarget} roundKey={`${currentLesson.id}-${currentItemIndex}`} showTick showNextImage nextImageTarget={currentLesson.items[currentItemIndex + 1] ?? ''}/>
          : <div className="lesson-word-launch"><p>{completedLessonNotice ? 'Lesson completed! Continue when you are ready.' : activeWordLesson ? 'Continue signing this word in the lesson panel.' : 'Choose a word chip in Lesson progression to begin.'}</p>{!completedLessonNotice && !activeWordLesson && !activeLetter && <button type="button" className="primary-button" onClick={() => startWordLesson(currentItem)}>Start {currentItem}<Icon name="play"/></button>}</div>}
        <div className="drill-hint"><span className="hint-spark"><Icon name="spark"/></span><p>Place your hand in frame and match the sign. <strong>We will guide you along the way.</strong></p></div>
      </div>      <div className="below-stats"><div className="mini-stat card-surface"><div className="mini-stat-icon blue-soft"><Icon name="target"/></div><div><small>SIGNS LEARNED</small><strong>{completedSigns}<span> / 26</span></strong></div></div><div className="mini-stat card-surface"><div className="mini-stat-icon amber-soft"><Icon name="bolt"/></div><div><small>TOTAL XP</small><strong>{points}<span> XP</span></strong></div></div></div>
    </section>

    <aside className="right-column">
      <div className="profile-card"><div className="profile-card-shine"/><div className="profile-top"><div className="profile-avatar"><span>D</span><i/></div><div className="profile-copy"><small>YOUR PROFILE</small><h2>Diya Dave</h2></div><span className="active-pill"><i/>Active</span></div><div className="profile-divider"/><div className="profile-foot"><div><span className="profile-foot-icon"><Icon name="spark"/></span><span><small>LEARNING SINCE</small><strong>Today</strong></span></div><span className="profile-rank">Rising star <b><Sparkles size={12} aria-hidden="true"/></b></span></div><div className="profile-decoration" aria-hidden="true"><Sparkles size={20}/><Sparkles size={10}/></div></div>
      <section className="progress-card card-surface"><div className="card-heading"><div><div className="eyebrow small-eyebrow">YOUR JOURNEY</div><h2>Lesson progression</h2></div><div className="progress-ring-mini" style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}><span>{progressPercent}%</span></div></div>
        <div className="lesson-list">{LEARNING_LESSONS.map((lesson, index) => {
          const lessonProgress = progressByLesson[lesson.id] ?? { completedItems: [], completed: false };
          const isLocked = locked(index); const isCurrent = lesson.id === currentLesson.id;
          const itemProgress = `${lessonProgress.completedItems.length}/${lesson.items.length}`;
          return <article key={lesson.id} className={`lesson-item ${isCurrent ? 'lesson-current' : ''} ${lessonProgress.completed ? 'lesson-completed' : ''} ${isLocked ? 'lesson-locked' : ''}`}>
            <button type="button" className="lesson-item-main" onClick={event => { if (!event.isTrusted) return; openLesson(index); }} aria-label={`${lesson.title}, ${lessonProgress.completed ? 'completed' : isLocked ? 'locked' : isCurrent ? 'current' : 'available'}`}><span className="lesson-index">{lessonProgress.completed ? <Icon name="check"/> : isLocked ? <Lock size={15}/> : `0${index + 1}`}</span><span className="lesson-content"><strong>{lesson.title}</strong><small>{lessonSubtitle(lesson)}{lesson.type === 'words' && <i className="lesson-difficulty">Easy</i>}</small></span><span className="lesson-item-count">{itemProgress}</span></button>
            <div className="lesson-letters" aria-label={`${lesson.title} items`}>{lesson.items.map((item, itemIndex) => {
              const done = lessonProgress.completedItems.includes(item); const current = isCurrent && !done && itemIndex === currentItemIndex; const state = isLocked ? 'locked' : done ? 'done' : current ? 'current' : 'todo';
              return <button key={`${item}-${itemIndex}`} type="button" className={`lesson-item-chip chip-${state}`} disabled={isLocked} aria-current={current ? 'step' : undefined} onClick={event => { if (!event.isTrusted) return; if (isLocked) { setToast(`Complete lesson ${index} first`); return; } if (lesson.type === 'words') startWordLesson(item); else selectLessonItem(lesson.id, itemIndex); }} aria-label={`${item}, ${state}`}>{done ? <><Icon name="check"/><span>{item}</span></> : <span>{item}</span>}</button>;
            })}</div>
          </article>;
        })}</div>
        <div className="lesson-footer"><span>{completedLessons} of {LEARNING_LESSONS.length} lessons complete</span><span>{totalSignsLeft} signs to go</span></div>
      </section>
      {activeLetter && <section className="reference-card card-surface"><div className="reference-card-header"><div><div className="eyebrow small-eyebrow">QUICK REFERENCE</div><h2>Lesson item</h2></div><span className="reference-pill">ASL ALPHABET</span></div>
        <div className="lesson-counter"><span>ITEM {currentItemIndex + 1} OF {currentLesson.items.length}</span><span>{currentTarget}</span></div>
        <div className="lesson-progress-track" role="progressbar" aria-label="Lesson progress" aria-valuemin={0} aria-valuemax={currentLesson.items.length} aria-valuenow={progress.completedItems.length}><i style={{ width: `${progress.completedItems.length / currentLesson.items.length * 100}%` }}/></div>
        <div className="sign-reference"><div className="dataset-image-frame"><AnimatePresence mode="wait" initial={false}><motion.div key={`${currentLesson.id}-${currentTarget}`} className="dataset-image-swap" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduceMotion ? undefined : { opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .18 }}>
          {imageFailed ? <div className="dataset-image-fallback" role="img" aria-label={`Reference image unavailable for letter ${currentTarget}`}>{currentTarget}</div> : <img className="dataset-sign-image" src={srcFor(referenceTarget)} alt={`Dataset reference photo for ASL letter ${currentTarget}`} onError={() => setImageFailed(true)}/>}
        </motion.div></AnimatePresence></div><div className="reference-letter"><strong>{currentTarget}<span>{currentTarget.toLowerCase()}</span></strong><small>ASL fingerspelling {'\u00b7'} training set</small></div><div className="reference-progress" aria-hidden="true">{fingerTips.map(([x, y], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%` }}/>)}</div></div>
        <div className="reference-controls"><button type="button" className="secondary-button" onClick={() => useLearningStore.getState().setLetterIndex(Math.max(0, currentItemIndex - 1))} disabled={currentItemIndex === 0}><Icon name="chevron" className="chevron-back"/>Previous</button><button type="button" className="primary-button" onClick={() => { if (currentItemIndex < currentLesson.items.length - 1) useLearningStore.getState().setLetterIndex(currentItemIndex + 1); }}>{currentItemIndex === currentLesson.items.length - 1 ? 'Finish' : 'Next'}<Icon name="chevron"/></button></div>
        <div className="reference-note"><span className="reference-note-icon">i</span><p>Reference image from your fingerspelling dataset.</p></div>
      </section>}
    </aside>

    <AnimatePresence>{activeWordLesson && currentWord && !completedLessonNotice && status !== 'idle' && <motion.div className="challenge-drill-modal" role="dialog" aria-modal="true" aria-label="Learning word lesson" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .2 }}><motion.div className="challenge-drill-panel" initial={reduceMotion ? false : { y: 12, scale: .98 }} animate={{ y: 0, scale: 1 }} exit={reduceMotion ? undefined : { y: 8, scale: .98 }} transition={{ duration: reduceMotion ? 0 : .22 }}><div className="modal-top"><div><div className="eyebrow small-eyebrow">{currentLesson.title.toUpperCase()} {'\u00b7'} {currentWord}</div><h2>Sign letter {currentWord[currentWordIndex]?.toUpperCase() ?? ''}</h2><p>Letter {Math.min(currentWordIndex + 1, currentWord.length)} of {currentWord.length}</p></div><button type="button" className="icon-button" onClick={stopWordLesson} aria-label="Close camera"><Icon name="close"/></button></div><div className="modal-word-chips" aria-label="Current word">{currentWord.split('').map((char, index) => <span key={`${currentWord}-${index}`} className={index < currentWordIndex ? 'modal-word-done' : index === currentWordIndex ? 'modal-word-current' : ''}>{char}</span>)}</div>{lastCompletedWord && <p className="completed-word-feedback" aria-live="polite"><Icon name="check"/> Completed {lastCompletedWord}</p>}<CameraStage autoStart learningWordMode letter={currentWord[currentWordIndex] ?? ''} roundKey={`learning-${currentLesson.id}-${currentWord}-${currentWordIndex}`} showTick showNextImage/></motion.div></motion.div>}</AnimatePresence>

    <AnimatePresence>{completedLesson && <motion.div className="reward-overlay" role="dialog" aria-modal="true" aria-label="Lesson completed" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .22 }}><motion.section className="reward-modal lesson-completed-modal" initial={reduceMotion ? false : { opacity: 0, y: 12, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, y: 8 }} transition={{ duration: reduceMotion ? 0 : .25 }}><div className="eyebrow small-eyebrow">LESSON COMPLETED</div><h2>Completed!</h2><p>{completedLesson.title}</p><div className="completed-lesson-items">{completedLesson.items.map((item, index) => <span key={`${item}-${index}`}><Icon name="check"/>{item}</span>)}</div><strong className="lesson-xp-earned">+{lastLessonXpEarned} XP earned</strong><div className="lesson-completion-actions">{nextLesson ? <button type="button" className="primary-button" onClick={() => { clearCompletedLessonNotice(); selectLesson(nextLesson.id); }}>Next lesson: {nextLesson.title}</button> : <button type="button" className="primary-button" onClick={clearCompletedLessonNotice}>Close</button>}<button type="button" className="secondary-button" onClick={clearCompletedLessonNotice}>Back to lessons</button></div></motion.section></motion.div>}</AnimatePresence>
    {toast && <div className="lesson-toast" role="status">{toast}</div>}
  </main>;
}

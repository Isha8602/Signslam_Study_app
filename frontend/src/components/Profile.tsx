import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from './Icons';
import { useGlobalStore } from '../lib/globalStore';
import { useDailyStore } from '../lib/dailyStore';
import { useLearningStore } from '../lib/learningStore';
import { LEARNING_LESSONS } from '../config/learningLessons';

type BadgeProgress = { streak: number; totalWords: string[]; accuracySamples: number; accuracyTotal: number; completedToday: number; badges: string[] };
type User = { name: string; username: string; email: string; bio: string; avatar: string; joined: string };
const DEFAULT_USER: User = { name: 'Diya Dave', username: 'diya.dave', email: 'jamie@example.com', bio: '', avatar: '', joined: new Date().toISOString() };
const BADGES = [
  { id: 'wildfire', title: 'Wildfire', description: 'Reach a 3 day streak', icon: 'flame' as const, target: 3, value: (s: BadgeProgress) => s.streak, level: 1 },
  { id: 'first-word', title: 'First Word', description: 'Sign your first word', icon: 'hand' as const, target: 1, value: (s: BadgeProgress) => s.totalWords.length, level: 1, storeId: 'first-word' },
  { id: 'perfect-day', title: 'Perfect Day', description: 'Complete all 5 daily words without hints', icon: 'spark' as const, target: 5, value: (s: BadgeProgress) => s.badges.includes('perfect-day') ? 5 : Math.min(s.completedToday, 4), level: 1, storeId: 'perfect-day' },
  { id: 'sharp-eye', title: 'Sharp Eye', description: 'Reach 90% signing accuracy', icon: 'eye' as const, target: 90, value: (s: BadgeProgress) => s.accuracySamples ? Math.round(s.accuracyTotal / s.accuracySamples) : 0, level: 1, storeId: 'sharp-eye' },
  { id: 'scholar', title: 'Scholar', description: 'Sign 5 words in one session', icon: 'book' as const, target: 5, value: (s: BadgeProgress) => s.completedToday, level: 1 },
  { id: 'three-words', title: 'Word Collector', description: 'Sign 3 words in one day', icon: 'trophy' as const, target: 3, value: (s: BadgeProgress) => s.completedToday, level: 1, storeId: 'three-words' },
];

function readUser(): User {
  try { const saved = JSON.parse(localStorage.getItem('signslam-user') ?? 'null') as Partial<User> | null; return { ...DEFAULT_USER, ...saved, name: saved?.name || DEFAULT_USER.name, username: saved?.username || (saved?.name ? saved.name.toLowerCase().replace(/[^a-z0-9]+/g, '.') : DEFAULT_USER.username) }; } catch { return DEFAULT_USER; }
}

function SigningHands() {
  return <svg className="profile-hands" viewBox="0 0 176 120" role="img" aria-label="Illustration of hands signing"><path d="M33 91c-4-4-4-10 0-14l20-20c4-4 10-4 14 0l7 7-20 23c-6 7-15 8-21 4Z" fill="#dce8ff" stroke="#2563ff" strokeWidth="3" strokeLinejoin="round"/><path d="m54 58 21-21a7 7 0 0 1 10 10L69 65M65 70l25-28a7 7 0 0 1 11 9L81 75M76 80l24-24a7 7 0 0 1 10 10L91 87" fill="none" stroke="#2563ff" strokeWidth="9" strokeLinecap="round"/><path d="M91 87 109 69a7 7 0 0 1 10 10l-20 24c-10 12-27 14-39 4" fill="#dce8ff" stroke="#2563ff" strokeWidth="3" strokeLinejoin="round"/><path d="M129 27v12m-6-6h12M36 30v10m-5-5h10m101 31v8m-4-4h8" stroke="#f3b82e" strokeWidth="3" strokeLinecap="round"/></svg>;
}

export default function Profile() {
  const reduceMotion = useReducedMotion();
  const setScreen = useGlobalStore(s => s.setScreen); const streak = useDailyStore(s => s.streak); const points = useGlobalStore(s => s.totalXP); const learningProgress = useLearningStore(s => s.progress); const completedLessons = LEARNING_LESSONS.filter(lesson => learningProgress[lesson.id]?.completed); const completedLearningWords = LEARNING_LESSONS.filter(lesson => lesson.type === 'words').flatMap(lesson => learningProgress[lesson.id]?.completedItems ?? []); const completedToday = useDailyStore(s => s.completedToday); const totalWords = useDailyStore(s => s.totalWords); const accuracySamples = useGlobalStore(s => s.accuracySamples); const accuracyTotal = useGlobalStore(s => s.accuracyTotal); const dailyBadges = useDailyStore(s => s.badges); const globalBadges = useGlobalStore(s => s.badges); const store: BadgeProgress = { streak, totalWords, accuracySamples, accuracyTotal, completedToday, badges: [...globalBadges, ...dailyBadges] };
  const [user, setUser] = useState<User>(DEFAULT_USER); const [draft, setDraft] = useState<User>(DEFAULT_USER); const [editing, setEditing] = useState(false); const [showAll, setShowAll] = useState(false); const [tab, setTab] = useState<'learning' | 'reference'>('learning'); const [loading, setLoading] = useState(true);
  useEffect(() => { setUser(readUser()); setLoading(false); }, []);
  const badges = useMemo(() => BADGES.map(badge => { const progress = Math.min(badge.target, badge.value(store)); const earned = badge.storeId ? store.badges.includes(badge.storeId) : progress >= badge.target; return { ...badge, progress, earned }; }), [streak, totalWords, accuracyTotal, accuracySamples, completedToday, dailyBadges, globalBadges]);
  const save = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const next = { ...draft, name: draft.name.trim() || user.name, username: draft.username.trim().replace(/^@/, '') || user.username }; setUser(next); localStorage.setItem('signslam-user', JSON.stringify(next)); setEditing(false); };
  const startEdit = () => { setDraft(user); setEditing(true); };
  const joined = new Date(user.joined).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const visibleBadges = showAll ? badges : badges.slice(0, 5);
  return <main className="profile-layout">
    <nav className="profile-sidebar" aria-label="Main navigation">
      <button className="profile-brand" aria-label="SignSlam home" onClick={() => setScreen('curriculum')}><span className="brand-mark"><span/><span/><span/></span><span>sign<span>slam</span><i>.</i></span></button>
      <div className="profile-sidebar-links">
        <button onClick={() => setScreen('curriculum')}><Icon name="book"/><span>Learn</span></button>
        <button onClick={() => setScreen('challenge')}><Icon name="calendar"/><span>Daily Challenge</span></button>
        <button onClick={() => setScreen('curriculum')}><Icon name="trophy"/><span>Leaderboard / Progress</span></button>
        <button className="selected" aria-current="page"><Icon name="user"/><span>Profile</span></button>
        <button onClick={() => setScreen('curriculum')}><Icon name="menu"/><span>More</span></button>
      </div>
    </nav>
    <div className="profile-content">
      <div className="profile-container">
        <motion.header className="profile-header" initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .28 }}>
          <div className="profile-avatar-wrap"><div className="profile-avatar-large" aria-label={`${user.name} avatar`}>{user.avatar ? <img src={user.avatar} alt=""/> : user.name.trim().charAt(0).toUpperCase()}</div><button className="profile-avatar-edit" onClick={startEdit} aria-label="Edit profile avatar"><Icon name="edit"/></button></div>
          <div className="profile-identity"><h1>{user.name}</h1><span className="profile-username">@{user.username}</span><div className="profile-meta"><span><Icon name="calendar"/> Joined {joined}</span><span><Icon name="award"/> Level {Math.max(1, Math.floor(points / 100) + 1)}, Sign learner</span></div>{user.bio && <p className="profile-bio">{user.bio}</p>}</div>
          <button className="profile-edit-button" onClick={startEdit}>EDIT PROFILE</button>
        </motion.header>
        <div className="profile-columns">
          <div className="profile-primary-column">
            <motion.section className="profile-section" initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .3, delay: .04 }} aria-labelledby="profile-statistics-title">
              <h2 id="profile-statistics-title">Statistics</h2>
              <div className="profile-stat-grid">
                <article className="profile-stat-card"><span className="profile-stat-icon streak"><Icon name="flame"/></span><div><strong>{streak}</strong><small>DAY STREAK</small></div></article>
                <article className="profile-stat-card"><span className="profile-stat-icon xp"><Icon name="bolt"/></span><div><strong>{points}</strong><small>TOTAL XP</small></div></article>
                <article className="profile-stat-card"><span className="profile-stat-icon words"><Icon name="hand"/></span><div><strong>{completedLessons.length}</strong><small>LESSONS COMPLETED</small></div></article><article className="profile-stat-card"><span className="profile-stat-icon words"><Icon name="hand"/></span><div><strong>{completedLearningWords.length}</strong><small>LEARNING WORDS</small></div></article><article className="profile-stat-card"><span className="profile-stat-icon words"><Icon name="hand"/></span><div><strong>{completedToday}/5</strong><small>DAILY WORDS TODAY</small></div></article><article className="profile-stat-card"><span className="profile-stat-icon words"><Icon name="hand"/></span><div><strong>{totalWords.length}</strong><small>DAILY WORDS SIGNED</small></div></article>
                <article className="profile-stat-card"><span className="profile-stat-icon accuracy"><Icon name="target"/></span><div><strong>{accuracySamples ? Math.round(accuracyTotal / accuracySamples) : 0}%</strong><small>ACCURACY</small></div></article>
              </div>
            </motion.section>
            <motion.section className="profile-section" initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .3, delay: .09 }} aria-labelledby="profile-achievements-title">
              <h2 id="profile-achievements-title">Achievements</h2>
              <div className="profile-achievements">
                {loading ? <div className="profile-loading" aria-label="Loading achievements"><i/><i/><i/></div> : visibleBadges.map((badge, index) => <motion.article className={`achievement-row${badge.earned ? ' achievement-earned' : ''}`} key={badge.id} initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: index * .035 }}>
                  <div className={`achievement-tile${badge.earned ? '' : ' locked'}`}><span><Icon name={badge.icon}/></span><b>LEVEL {badge.level}</b></div>
                  <div className="achievement-copy"><div className="achievement-heading"><strong>{badge.title}</strong><span>{badge.progress}/{badge.target}</span></div><div className="achievement-track"><motion.i initial={reduceMotion ? false : { width: 0 }} animate={{ width: `${badge.progress / badge.target * 100}%` }} transition={{ duration: reduceMotion ? 0 : .55, delay: .12 }}/></div><small>{badge.description}</small></div>
                </motion.article>)}
                {!loading && badges.length === 0 && <p className="profile-empty">No achievements yet, sign your first word!</p>}
                {!loading && badges.length > 0 && <button className="profile-view-all" onClick={() => setShowAll(value => !value)}>{showAll ? 'Show less' : 'View all'} <Icon name="chevron"/></button>}
              </div>
            </motion.section>
          </div>
          <motion.aside className="profile-side-card" initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .3, delay: .12 }}>
            <div className="profile-side-tabs" role="tablist" aria-label="Profile quick links"><button role="tab" aria-selected={tab === 'learning'} className={tab === 'learning' ? 'active' : ''} onClick={() => setTab('learning')}>LEARNING</button><button role="tab" aria-selected={tab === 'reference'} className={tab === 'reference' ? 'active' : ''} onClick={() => setTab('reference')}>REFERENCE</button></div>
            <div className="profile-side-message"><SigningHands/><p>Practice daily to keep your streak alive.</p></div>
            <div className="profile-shortcuts" role="tabpanel">
              {tab === 'learning' ? <><button onClick={() => setScreen('curriculum')}><span className="shortcut-icon blue-soft"><Icon name="play"/></span><span><strong>Continue lesson</strong><small>Pick up where you left off</small></span><Icon name="chevron"/></button><button onClick={() => setScreen('challenge')}><span className="shortcut-icon amber-soft"><Icon name="spark"/></span><span><strong>Daily challenge</strong><small>Practice today's words</small></span><Icon name="chevron"/></button><button onClick={() => setScreen('curriculum')}><span className="shortcut-icon green-soft"><Icon name="trophy"/></span><span><strong>Progress</strong><small>{completedLessons.length} lessons complete</small></span><Icon name="chevron"/></button></> : <><button onClick={() => setScreen('curriculum')}><span className="shortcut-icon blue-soft"><Icon name="book"/></span><span><strong>Letter reference</strong><small>Open the ASL alphabet</small></span><Icon name="chevron"/></button><button onClick={() => setScreen('curriculum')}><span className="shortcut-icon amber-soft"><Icon name="hand"/></span><span><strong>Practice signs</strong><small>Review letters and signs</small></span><Icon name="chevron"/></button></>}
            </div>
          </motion.aside>
        </div>
        <footer className="profile-footer"><a href="#about" onClick={e => e.preventDefault()}>About</a><a href="#privacy" onClick={e => e.preventDefault()}>Privacy</a><a href="mailto:help@signslam.local">Help</a><a href="#terms" onClick={e => e.preventDefault()}>Terms</a></footer>
      </div>
    </div>
    <AnimatePresence>{editing && <motion.div className="profile-modal-backdrop" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={event => { if (event.target === event.currentTarget) setEditing(false); }}><motion.section className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title" initial={reduceMotion ? false : { opacity: 0, y: 12, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}>
      <header><div><span className="profile-modal-eyebrow">YOUR ACCOUNT</span><h2 id="edit-profile-title">Edit profile</h2></div><button className="profile-modal-close" type="button" aria-label="Close edit profile" onClick={() => setEditing(false)}><Icon name="close"/></button></header>
      <form onSubmit={save}><label>Display name<input autoFocus value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} maxLength={40} required/></label><label>Username<div className="username-input"><span>@</span><input value={draft.username} onChange={event => setDraft({ ...draft, username: event.target.value })} maxLength={30}/></div></label><label>Bio<textarea value={draft.bio} onChange={event => setDraft({ ...draft, bio: event.target.value })} maxLength={120} rows={3} placeholder="A little about your signing journey"/></label><label>Avatar image URL<input value={draft.avatar.startsWith('data:') ? '' : draft.avatar} onChange={event => setDraft({ ...draft, avatar: event.target.value })} placeholder="Optional image URL" type="url"/></label><label className="avatar-upload">Or upload a picture<input type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file && file.size < 2_000_000) { const reader = new FileReader(); reader.onload = () => setDraft(prev => ({ ...prev, avatar: String(reader.result) })); reader.readAsDataURL(file); } }}/><small>Choose an image under 2 MB. Clear the image to use your initial.</small></label><div className="profile-modal-actions"><button type="button" className="profile-cancel-button" onClick={() => setEditing(false)}>Cancel</button><button type="submit" className="profile-edit-button">SAVE CHANGES</button></div></form>
    </motion.section></motion.div>}</AnimatePresence>
  </main>;
}


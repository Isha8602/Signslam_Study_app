import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Curriculum from './components/Curriculum';
import DailyChallenge from './components/DailyChallenge';
import Login from './components/Login';
import Profile from './components/Profile';
import { Icon } from './components/Icons';
import { loadPoses } from './lib/poses';
import { useGlobalStore } from './lib/globalStore';
import { useDailyStore } from './lib/dailyStore';
import { useLearningStore } from './lib/learningStore';
import { preloadEngine } from './recognition/engine';
import { Flame, Sparkles } from 'lucide-react';

export default function App() {
  const screen = useGlobalStore(s => s.screen);
  const setScreen = useGlobalStore(s => s.setScreen);
  const streak = useDailyStore(s => s.streak);
  useEffect(() => {
    if (screen !== 'challenge') useDailyStore.getState().pauseSession();
    if (screen !== 'curriculum') useLearningStore.getState().pauseSession();
  }, [screen]);
  useEffect(() => {
    void loadPoses();
    const idleWindow = window as Window & { requestIdleCallback?: (callback: IdleRequestCallback) => number };
    const warm = () => {
      if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/service-worker.js').catch(error => console.warn('[SignSlam] Service worker registration failed', error));
      preloadEngine();
    };
    if (idleWindow.requestIdleCallback) idleWindow.requestIdleCallback(warm);
    else window.setTimeout(warm, 0);
  }, []);
  if (screen === 'login') return <div className="app-shell"><Login/></div>;
  const pageTitle = screen === 'curriculum' ? 'Learning hub' : screen === 'challenge' ? 'Daily challenge' : 'Your profile';
  let avatar = 'J';
  try { avatar = JSON.parse(localStorage.getItem('signslam-user') ?? 'null')?.name?.charAt(0)?.toUpperCase() || 'J'; } catch { /* use default avatar */ }
  return <div className="app-shell">
    {screen !== 'profile' && <header className="topbar"><div className="topbar-inner"><button className="brand" type="button" aria-label="SignSlam home" onClick={() => setScreen('curriculum')}><span className="brand-mark"><span/><span/><span/></span><span>sign<span className="brand-slam">slam</span><i>.</i></span></button><nav className="main-nav" aria-label="Main navigation"><button type="button" className={screen === 'curriculum' ? 'nav-active' : ''} onClick={() => setScreen('curriculum')}><Icon name="book"/>Learning hub</button><button type="button" className={screen === 'challenge' ? 'nav-active' : ''} onMouseEnter={preloadEngine} onFocus={preloadEngine} onClick={() => { preloadEngine(); setScreen('challenge'); }}><Icon name="calendar"/>Daily challenge<span className="nav-new">NEW</span></button></nav><div className="topbar-right">{screen === 'challenge' && <div className="streak-pill"><Flame aria-hidden="true"/><strong>{streak}</strong><small>day streak</small></div>}<button type="button" className="header-avatar" aria-label="Open profile" onClick={() => setScreen('profile')}>{avatar}</button></div></div></header>}
    <div className={screen === 'profile' ? 'app-content app-content-profile' : 'app-content'}>{screen !== 'profile' && <div className="breadcrumbs"><span>YOUR SPACE</span><b>/</b><strong>{pageTitle}</strong><span className="breadcrumb-right"><Icon name="spark"/> A little practice goes a long way</span></div>}
      <AnimatePresence mode="wait"><motion.div key={screen} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: .2 }}>{screen === 'curriculum' ? <Curriculum/> : screen === 'challenge' ? <DailyChallenge/> : <Profile/>}</motion.div></AnimatePresence>
    </div>
    {screen !== 'profile' && <footer className="site-footer"><span>{'\u00a9 2025 SignSlam'}</span><span>Made for curious hands <b><Sparkles aria-hidden="true"/></b></span><span><i className="footer-online"/>Your progress is saved on this device</span></footer>}
  </div>;
}

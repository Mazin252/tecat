import { lazy, Suspense, useEffect, useState } from 'react';
import { useApp, setState } from './core/store';
import { useLocation } from './ui/router';
import { Sidebar, useSidebarCollapsed } from './ui/shell/Sidebar';
import { PlayerBar, VideoDock, ExpandedPlayer, MiniPlayer, QueuePanel, useKeyboardShortcuts, useNowPlaying } from './ui/shell/Player';
import { CommunityPanel, ReactionLayer, usePanelMode } from './ui/shell/CommunityPanel';
import { MobileNav } from './ui/shell/MobileNav';
import { useCanInstall, installApp } from './core/install';
import { ContextMenuHost, Toasts, RowsSkeleton, Skeleton } from './ui/common';
import { IChevronL, IChevronR, IPanel, IRooms, IInstall } from './ui/Icons';
import { extractColor, fallbackColor, cls } from './ui/util';
import { navigate } from './ui/router';

// Pages are lazy-loaded so startup only parses what's on screen.
const pages = {
  '/': lazy(() => import('./ui/pages/Home')),
  '/music': lazy(() => import('./ui/pages/Music')),
  '/explore': lazy(() => import('./ui/pages/Explore')),
  '/community': lazy(() => import('./ui/pages/Community')),
  '/rooms': lazy(() => import('./ui/pages/Rooms')),
  '/library': lazy(() => import('./ui/pages/Library')),
  '/activity': lazy(() => import('./ui/pages/Activity')),
  '/downloads': lazy(() => import('./ui/pages/Downloads')),
  '/settings': lazy(() => import('./ui/pages/Settings')),
  '/download': lazy(() => import('./ui/pages/Download')),
  '/privacy': lazy(() => import('./ui/pages/Privacy')),
};

function PageFallback() {
  return (
    <div className="page">
      <Skeleton w={120} h={12} />
      <Skeleton w={320} h={40} style={{ margin: '10px 0 24px' }} />
      <Skeleton h={220} r={28} style={{ marginBottom: 24 }} />
      <RowsSkeleton rows={6} />
    </div>
  );
}

function useThemeEffects() {
  const s = useApp((x) => x.settings);
  const artColor = useApp((x) => x.artColor);
  const t = useNowPlaying();
  // Dynamic colour from artwork (falls back to a colour derived from the title).
  useEffect(() => {
    if (!t || !s.dynamicColor) {
      setState({ artColor: null });
      return;
    }
    let live = true;
    if (t.artwork) extractColor(t.artwork).then((c) => live && setState({ artColor: c ?? fallbackColor(t.title) }));
    else setState({ artColor: fallbackColor(t.title) });
    return () => {
      live = false;
    };
  }, [t?.id, t?.artwork, s.dynamicColor]);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      root.dataset.theme = s.theme === 'system' ? (mq.matches ? 'light' : 'dark') : s.theme;
      root.classList.toggle('reduce-motion', s.reducedMotion === 'on' || (s.reducedMotion === 'system' && rm.matches));
      root.classList.toggle('low-perf', s.lowPerf);
      root.style.setProperty('--accent', s.accent);
      root.style.setProperty('--glass-a', String(s.glass));
      root.style.setProperty('--blur', `${s.lowPerf ? 0 : s.blur}px`);
      root.style.setProperty('--art', artColor ?? s.accent);
    };
    apply();
    mq.addEventListener('change', apply);
    rm.addEventListener('change', apply);
    return () => {
      mq.removeEventListener('change', apply);
      rm.removeEventListener('change', apply);
    };
  }, [s.theme, s.reducedMotion, s.lowPerf, s.accent, s.glass, s.blur, artColor]);
}

export default function App() {
  const { path } = useLocation();
  const Page = pages[path];
  const mini = useApp((s) => s.player.mini);
  const panelOn = useApp((s) => s.settings.communityPanel);
  const room = useApp((s) => s.room);
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const [queueOpen, setQueueOpen] = useState(false);
  const [narrowPanel, setNarrowPanel] = useState(false);
  useKeyboardShortcuts();
  useThemeEffects();

  // Automatically collapse panels on narrow windows (responsive layout).
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1180px)');
    const f = () => setNarrowPanel(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);

  const showPanel = panelOn && (!narrowPanel || !!room);
  const hasVideo = useApp((s) => s.player.engine === 'youtube');
  const panelMode = usePanelMode();
  const canInstall = useCanInstall();
  useEffect(() => {
    const r = document.documentElement.classList;
    r.toggle('has-panel', showPanel);
    r.toggle('has-video', hasVideo);
    // In the Now playing and Chat panels the official video sits at the top.
    r.toggle('panel-np', showPanel && panelMode !== 'recent');
  }, [showPanel, hasVideo, panelMode]);

  // VideoDock keeps the same position in the tree in every mode, so the
  // official YouTube player is never unmounted (only moved by CSS).
  return (
    <>
      <Backdrop />
      {mini ? <MiniPlayer /> : path === '/download' || path === '/privacy' ? siteShell() : fullShell()}
      <VideoDock />
      <Toasts />
    </>
  );

  // The public download website: full width, no app chrome.
  function siteShell() {
    return (
      <main className="site-scroll" id="main-scroll">
        <Suspense fallback={<PageFallback />}>
          <Page />
        </Suspense>
      </main>
    );
  }

  // A plain function returning elements (not a component), so nothing remounts.
  function fullShell() {
    return (
    <>
      <a className="skip-link" href="#main-scroll">
        Skip to content
      </a>
      <div className={cls('shell', collapsed && 'side-collapsed', showPanel && 'with-panel')}>
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
        <main className="main glass" aria-label="Content">
          <header className="topbar">
            <div className="row-gap">
              <button className="icon-btn round" onClick={() => history.back()} aria-label="Back">
                <IChevronL size={17} />
              </button>
              <button className="icon-btn round" onClick={() => history.forward()} aria-label="Forward">
                <IChevronR size={17} />
              </button>
            </div>
            <div className="row-gap">
              {canInstall && (
                <button className="install-pill" onClick={installApp}>
                  <IInstall size={15} /> Install app
                </button>
              )}
              {room && (
                <button className="room-pill" onClick={() => navigate('/rooms')}>
                  <span className="live-dot" /> <IRooms size={15} /> {room.name} · {Object.keys(room.members).length}
                </button>
              )}
              <button className={cls('icon-btn round', panelOn && 'on')} onClick={() => setState((s) => ({ settings: { ...s.settings, communityPanel: !s.settings.communityPanel } }))} aria-label="Toggle community panel" aria-pressed={panelOn}>
                <IPanel size={17} />
              </button>
            </div>
          </header>
          <div id="main-scroll" className="main-scroll" tabIndex={-1}>
            <Suspense fallback={<PageFallback />}>
              <div key={path} className="page-enter">
                <Page />
              </div>
            </Suspense>
          </div>
        </main>
        {showPanel && <CommunityPanel onClose={() => setState((s) => ({ settings: { ...s.settings, communityPanel: false } }))} />}
        <PlayerBar onQueue={() => setQueueOpen((v) => !v)} queueOpen={queueOpen} />
      </div>
      <MobileNav />
      {queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}
      <ExpandedPlayer />
      <ReactionLayer />
      <ContextMenuHost />
    </>
    );
  }
}

function Backdrop() {
  const t = useNowPlaying();
  const low = useApp((s) => s.settings.lowPerf);
  return (
    <div className="backdrop" aria-hidden>
      <div className="bd-gradient" />
      {!low && t?.artwork && <div key={t.id} className="bd-art" style={{ backgroundImage: `url("${t.artwork}")` }} />}
      {!low && <div className="bd-orbs"><i /><i /><i /></div>}
      <div className="bd-noise" />
    </div>
  );
}

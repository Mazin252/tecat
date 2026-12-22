import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 20): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
});

const mk = (d: React.ReactNode) => ({ size, ...p }: P) => <svg {...base(size)} {...p}>{d}</svg>;

export const IHome = mk(<><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /><path d="M10 19.5v-5h4v5" /></>);
export const IMusic = mk(<><circle cx="7" cy="17.5" r="2.5" /><circle cx="17" cy="15.5" r="2.5" /><path d="M9.5 17.5V6l10-2v11.5" /><path d="M9.5 9.5l10-2" /></>);
export const ICommunity = mk(<><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.2c2.4-.2 4.2 1.3 4.7 4" /></>);
export const IRooms = mk(<><path d="M4 13a8 8 0 0 1 16 0" /><rect x="3" y="13" width="4" height="7" rx="1.6" /><rect x="17" y="13" width="4" height="7" rx="1.6" /></>);
export const ILibrary = mk(<><rect x="4" y="4" width="4" height="16" rx="1" /><rect x="10" y="4" width="4" height="16" rx="1" /><path d="m16.5 5 3.5 14.5" /></>);
export const IActivity = mk(<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21" />);
export const IDownload = mk(<><path d="M12 4v11" /><path d="m7.5 11 4.5 4.5 4.5-4.5" /><path d="M5 20h14" /></>);
export const ISettings = mk(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" /></>);
export const ISearch = mk(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>);
export const IPlay = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor" stroke="none"><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6Z" /></svg>;
export const IPause = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor" stroke="none"><rect x="6.5" y="5" width="4" height="14" rx="1.3" /><rect x="13.5" y="5" width="4" height="14" rx="1.3" /></svg>;
export const INext = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor" stroke="none"><path d="M5 6.2v11.6a.9.9 0 0 0 1.4.75L15 12.75a.9.9 0 0 0 0-1.5L6.4 5.45A.9.9 0 0 0 5 6.2Z" /><rect x="16.5" y="5" width="2.6" height="14" rx="1.1" /></svg>;
export const IPrev = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor" stroke="none" style={{ transform: 'scaleX(-1)' }}><path d="M5 6.2v11.6a.9.9 0 0 0 1.4.75L15 12.75a.9.9 0 0 0 0-1.5L6.4 5.45A.9.9 0 0 0 5 6.2Z" /><rect x="16.5" y="5" width="2.6" height="14" rx="1.1" /></svg>;
export const IShuffle = mk(<><path d="M3 7h3.5c4.5 0 6.5 10 11 10H21" /><path d="M3 17h3.5c1.6 0 2.8-1.2 3.8-2.8M13.7 9.8C14.7 8.2 15.9 7 17.5 7H21" /><path d="m18.5 4.5 2.5 2.5-2.5 2.5M18.5 14.5l2.5 2.5-2.5 2.5" /></>);
export const IRepeat = mk(<><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20" /><path d="m17 4 3 3-3 3" /><path d="M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4" /><path d="m7 20-3-3 3-3" /></>);
export const IHeart = mk(<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" />);
export const IHeartFill = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /></svg>;
export const IVolume = mk(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.7 7.7 0 0 1 0 11" /></>);
export const IMute = mk(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></>);
export const IQueue = mk(<><path d="M4 6h12M4 11h12M4 16h7" /><path d="M15 14.5v5l4-2.5Z" fill="currentColor" /></>);
export const IExpand = mk(<><path d="M14 4h6v6M10 20H4v-6" /><path d="m20 4-6.5 6.5M4 20l6.5-6.5" /></>);
export const ICollapse = mk(<><path d="M20 10h-6V4M4 14h6v6" /><path d="m14 10 6.5-6.5M10 14l-6.5 6.5" /></>);
export const IMini = mk(<><rect x="3" y="5" width="18" height="14" rx="2.5" /><rect x="11.5" y="11" width="7" height="5.5" rx="1.2" fill="currentColor" /></>);
export const IMore = ({ size, ...p }: P) => <svg {...base(size)} {...p} fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></svg>;
export const IPlus = mk(<path d="M12 5v14M5 12h14" />);
export const IClose = mk(<path d="M6 6l12 12M18 6 6 18" />);
export const IChevronL = mk(<path d="m14.5 5.5-6.5 6.5 6.5 6.5" />);
export const IChevronR = mk(<path d="m9.5 5.5 6.5 6.5-6.5 6.5" />);
export const IChevronDown = mk(<path d="m5.5 9.5 6.5 6.5 6.5-6.5" />);
export const IShare = mk(<><path d="M12 15V4" /><path d="m7.5 8.5 4.5-4.5 4.5 4.5" /><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13" /></>);
export const ILink = mk(<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>);
export const IThumbUp = mk(<><path d="M7 10.5V20H4.5a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1Z" /><path d="M7 10.5 11 4a2 2 0 0 1 3 2l-.8 3.5H19a2 2 0 0 1 2 2.3l-1.2 6.5a2 2 0 0 1-2 1.7H7" /></>);
export const IThumbDown = ({ size, ...p }: P) => <IThumbUp size={size} {...p} style={{ transform: 'rotate(180deg)' }} />;
export const ISend = mk(<><path d="M20.5 3.5 3.5 10.5l7 2.5 2.5 7Z" /><path d="m10.5 13 4.5-4.5" /></>);
export const ISmile = mk(<><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.6" /></>);
export const IDiscord = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor" stroke="none">
    <path d="M18.6 6.3A15 15 0 0 0 15 5.2l-.5 1a13.6 13.6 0 0 0-5 0l-.5-1a15 15 0 0 0-3.6 1.1C3.1 9.8 2.5 13.2 2.8 16.5a15 15 0 0 0 4.5 2.3l1-1.5a9.6 9.6 0 0 1-1.5-.8l.4-.3a10.7 10.7 0 0 0 9.6 0l.4.3a9.6 9.6 0 0 1-1.5.8l1 1.5a15 15 0 0 0 4.5-2.3c.4-3.9-.6-7.3-2.6-10.2ZM9 14.6c-.9 0-1.6-.8-1.6-1.8S8.1 11 9 11s1.7.8 1.6 1.8c0 1-.7 1.8-1.6 1.8Zm6 0c-.9 0-1.6-.8-1.6-1.8S14.1 11 15 11s1.7.8 1.6 1.8c0 1-.7 1.8-1.6 1.8Z" />
  </svg>
);
export const IYouTube = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor" stroke="none">
    <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15V9l5.2 3Z" />
  </svg>
);
export const IUpload = mk(<><path d="M12 16V5" /><path d="m7.5 9.5 4.5-4.5 4.5 4.5" /><path d="M5 20h14" /></>);
export const ITrash = mk(<><path d="M4.5 7h15M10 11v6M14 11v6" /><path d="M6 7l1 12.5h10L18 7M9.5 7V4.5h5V7" /></>);
export const IEdit = mk(<><path d="M4 20h4L19 9l-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></>);
export const IBell = mk(<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>);
export const IUsers = ICommunity;
export const ICrown = mk(<path d="m4 8 4 4 4-6 4 6 4-4-1.5 10h-13Z" />);
export const ISpark = mk(<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />);
export const IClock = mk(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>);
export const IExternal = mk(<><path d="M14 4h6v6M20 4l-8.5 8.5" /><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" /></>);
export const IShield = mk(<><path d="M12 3.5 5 6.5v5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9v-5Z" /><path d="m9 12 2.2 2.2L15.5 10" /></>);
export const IMenu = mk(<path d="M4 7h16M4 12h16M4 17h16" />);
export const IPanel = mk(<><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="M15 4.5v15" /></>);
export const ICompass = mk(<><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></>);
export const IWave = mk(<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />);
export const IGoogle = ({ size = 20, ...p }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden {...p}>
    <path fill="#4285F4" d="M22.5 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-7.9Z" />
    <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23Z" />
    <path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7H2.1a11 11 0 0 0 0 9.9l3.7-2.8Z" />
    <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4Z" />
  </svg>
);
export const ILyrics = mk(<><path d="M5 5h10M5 9h14M5 13h8" /><path d="M14 19.5V14l6-1.5v5.5" /><circle cx="12.5" cy="19.5" r="1.6" /><circle cx="18.5" cy="18" r="1.6" /></>);
export const IMoon = mk(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />);
export const IInstall = mk(<><rect x="5" y="2.5" width="14" height="19" rx="3" /><path d="M12 7v7M9 11l3 3 3-3M10 18h4" /></>);
export const IMic = mk(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>);

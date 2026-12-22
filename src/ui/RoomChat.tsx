// The listening room's chat. Used on the Rooms page and in the side panel.
import { useEffect, useRef, useState } from 'react';
import { useApp, getState, setState } from '../core/store';
import { roomActions, selfId, chatView } from '../social/rooms';
import type { ChatMessage } from '../social/roomModel';
import { REACTIONS } from '../core/validate';
import { Avatar } from './common';
import { clockTime, cls } from './util';
import { ISend, ISmile } from './Icons';

const EMOJI = ['😀', '😂', '🥹', '😍', '😎', '🤔', '😭', '😴', '👍', '👎', '🙏', '👏', '🎧', '🎵', '🎸', '💃', '✨', '💯', ...REACTIONS];
const EMOJIS = [...new Set(EMOJI)];

/** Messages from others that haven't been on screen yet. */
export function useUnread(): number {
  return useApp((s) => s.room?.feed.filter((m) => m.kind === 'chat' && m.at > s.chatSeenAt && m.from !== selfId()).length ?? 0);
}

/** Same person writing again within three minutes: no need to repeat the name. */
const follows = (m: ChatMessage, prev?: ChatMessage) => prev?.kind === 'chat' && prev.from === m.from && m.at - prev.at < 180_000;

export function RoomChat() {
  const room = useApp((s) => s.room)!;
  const [text, setText] = useState('');
  const [picker, setPicker] = useState(false);
  const [away, setAway] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(false);
  const last = room.feed[room.feed.length - 1];
  const me = selfId();

  const markSeen = () => {
    const at = getState().room?.feed.at(-1)?.at ?? 0;
    if (seen.current && !document.hidden && at > getState().chatSeenAt) setState({ chatSeenAt: at });
  };
  // "Seen" means the chat is really on screen, not just further down the page.
  useEffect(() => {
    const set = (on: boolean) => {
      if (on !== seen.current) chatView.open += on ? 1 : -1;
      seen.current = on;
      markSeen();
    };
    const io = new IntersectionObserver(([e]) => set(e.isIntersecting), { threshold: 0.4 });
    io.observe(root.current!);
    document.addEventListener('visibilitychange', markSeen);
    return () => {
      io.disconnect();
      set(false);
      document.removeEventListener('visibilitychange', markSeen);
    };
  }, []);

  // Returns nothing on purpose: newer browsers give a promise back from scrollTo.
  const toEnd = (behavior: ScrollBehavior) => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior });
  };
  useEffect(() => toEnd('auto'), []);
  useEffect(() => {
    markSeen();
    if (!away || last?.from === me) toEnd('smooth');
  }, [last?.id]);

  const send = () => {
    const v = text.trim();
    if (!v) return;
    roomActions.chat(v);
    setText('');
    setPicker(false);
  };

  return (
    <div className="chat" ref={root}>
      <div
        className="feed"
        ref={list}
        role="log"
        aria-live="polite"
        aria-label="Room chat"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 120);
        }}
      >
        {room.feed.map((m, i) => {
          if (m.kind === 'system')
            return (
              <div key={m.id} className="feed-sys">
                <span>{m.text}</span>
                <time>{clockTime(m.at)}</time>
              </div>
            );
          const member = room.members[m.from];
          const more = follows(m, room.feed[i - 1]);
          return (
            <div key={m.id} className={cls('feed-msg', m.from === me && 'mine', more && 'more')}>
              {more ? <span /> : <Avatar src={member?.avatar} name={m.name} size={30} />}
              <div>
                {!more && (
                  <div className="feed-top">
                    <b>{m.from === me ? 'You' : m.name}</b>
                    {(member?.isDj || m.from === room.hostId) && <span className="dj-tag">DJ</span>}
                    <time>{clockTime(m.at)}</time>
                  </div>
                )}
                <div className="feed-text">{m.text}</div>
              </div>
            </div>
          );
        })}
      </div>
      {away && (
        <button className="chat-latest" onClick={() => toEnd('smooth')}>
          Latest messages
        </button>
      )}
      {picker && (
        <div className="chat-emoji" role="group" aria-label="Emoji">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`Add ${e}`}
              onClick={() => {
                setText((v) => (v + e).slice(0, 500));
                input.current?.focus();
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the room" maxLength={500} aria-label="Message the room" autoComplete="off" onFocus={() => {
          // On phones the video sits at the bottom: lift the chat above it while typing.
          if (window.innerWidth <= 640) root.current?.closest('.room-chat')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }} />
        <button type="button" className={cls('icon-btn', picker && 'on')} aria-label="Emoji" aria-expanded={picker} onClick={() => setPicker((v) => !v)}>
          <ISmile size={18} />
        </button>
        <button type="submit" className="icon-btn accent" aria-label="Send" disabled={!text.trim()}>
          <ISend size={17} />
        </button>
      </form>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useApp, getState } from '../../core/store';
import { useLocation, navigate } from '../router';
import { createListeningRoom, joinListeningRoom, leaveRoom, roomActions, selfId, inviteLink } from '../../social/rooms';
import { canControl, sortedQueue, score, voteCounts } from '../../social/roomModel';
import { isRoomCode, REACTIONS } from '../../core/validate';
import { Artwork, Avatar, Empty, SectionHead, Badge, openMenuAt, Modal } from '../common';
import { fmtTime, cls } from '../util';
import { IRooms, IThumbUp, IThumbDown, ILink, IDiscord, IClose, ICrown, IMore, IPlus, IWave, ISearch } from '../Icons';
import { copyText, shareRoomToDiscord } from '../../social/share';
import { RoomChat } from '../RoomChat';
import { Seekbar } from '../shell/Player';
import { recentTracks } from '../../music/library';
import { guildIconUrl } from '../../social/discord';

export default function Rooms() {
  const room = useApp((s) => s.room);
  const { params } = useLocation();
  const join = params.get('join');
  useEffect(() => {
    if (join && isRoomCode(join) && getState().room?.code !== join.toUpperCase()) {
      joinListeningRoom(join);
      navigate('/rooms', true);
    }
  }, [join]);
  return room ? <RoomView /> : <Lobby openNew={params.get('new') === '1'} guild={params.get('guild')} />;
}

function Lobby({ openNew, guild }: { openNew: boolean; guild: string | null }) {
  const guilds = useApp((s) => s.discord.guilds);
  const relay = useApp((s) => s.settings.relayUrl);
  const hosted = useApp((s) => s.cloud.mode === 'server');
  const g = guilds.find((x) => x.id === guild);
  const [name, setName] = useState(g ? `${g.name} session` : 'Late night session');
  const [code, setCode] = useState('');
  useEffect(() => {
    if (g) setName(`${g.name} session`);
  }, [g]);
  return (
    <div className="page">
      <div className="kicker">Listening Rooms</div>
      <h1 className="page-title">Listen together</h1>
      <section className="hero glass-strong">
        <div className="hero-bg hero-bg-default" />
        <div className="hero-content">
          <h2 className="hero-title">Open a room</h2>
          <p className="hero-sub">Everyone hears the same song at the same moment — each person plays it from their own YouTube player, so nothing is re-streamed.</p>
          <form
            className="room-form"
            onSubmit={(e) => {
              e.preventDefault();
              createListeningRoom(name, g ? { id: g.id, name: g.name } : undefined);
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Room name" autoFocus={openNew} />
            <button className="btn primary">
              <IRooms size={16} /> Create room
            </button>
          </form>
          {g && <p className="hero-sub small">Server session for <b>{g.name}</b></p>}
        </div>
        <div className="hero-orbs" aria-hidden>
          <i />
          <i />
          <i />
        </div>
      </section>

      <div className="two-col">
        <section className="glass-soft pad-lg">
          <SectionHead title="Join with a code" />
          <form
            className="room-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (isRoomCode(code)) joinListeningRoom(code);
            }}
          >
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))} placeholder="ABC123" aria-label="Room code" className="code-input" />
            <button className="btn" disabled={!isRoomCode(code)}>
              Join
            </button>
          </form>
          <p className="muted small">Invite links open this page and join automatically.</p>
        </section>
        <section className="glass-soft pad-lg">
          <SectionHead title="How rooms connect" />
          {!relay && hosted ? (
            <p className="muted small">
              <Badge tone="ok">Online</Badge> Friends can join from any computer or phone with the code or invite link. No sign-in needed.
            </p>
          ) : relay ? (
            <p className="muted">
              <Badge tone="ok">Relay</Badge> Rooms go through your relay server, so friends on other computers can join.
            </p>
          ) : (
            <p className="muted">
              <Badge tone="warn">This device</Badge> With no relay server set, rooms connect windows on this device only. To listen with friends elsewhere, run the included relay and add its address in Settings.
            </p>
          )}
        </section>
      </div>

      {guilds.length > 0 && (
        <section>
          <SectionHead kicker="Discord" title="Start a server session" />
          <div className="guild-grid">
            {guilds.slice(0, 12).map((x) => (
              <button key={x.id} className="guild glass-soft" onClick={() => createListeningRoom(`${x.name} session`, { id: x.id, name: x.name })}>
                <Artwork src={guildIconUrl(x)} seed={x.name} size={44} radius={14} />
                <span>{x.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function RoomView() {
  const room = useApp((s) => s.room)!;
  const status = useApp((s) => s.roomStatus);
  const transport = useApp((s) => s.roomTransport);
  const err = useApp((s) => s.roomError);
  const playing = useApp((s) => s.player.playing);
  const webhook = useApp((s) => s.secrets.webhook);
  const [adding, setAdding] = useState(false);
  const me = selfId();
  const members = Object.values(room.members).sort((a, b) => a.joinedAt - b.joinedAt);
  const np = room.nowPlaying;
  const counts = voteCounts(np);
  const myVote = np?.votes[me] ?? 0;
  const control = canControl(room, me);
  const link = inviteLink(room.code);
  const queue = sortedQueue(room.queue);
  const reacts = np ? room.reactions[np.uid] ?? {} : {};
  const outOfSync = !!np && room.playback.playing && !playing;

  return (
    <div className="page room-page">
      <section className="hero glass-strong room-hero">
        <div className="hero-bg" style={np?.track.artwork ? { backgroundImage: `url("${np.track.artwork}")` } : undefined} />
        <div className="hero-content center">
          <div className="kicker">
            {room.guildName ? `Server session · ${room.guildName}` : 'Listening room'} · code <b className="mono">{room.code}</b> ·{' '}
            {status === 'waiting' ? 'looking for the room…' : status === 'connecting' ? 'reconnecting…' : transport === 'relay' ? 'online' : 'this device'}
          </div>
          <h1 className="hero-title">{room.name}</h1>
          <p className="hero-sub">{room.description}</p>
          <p className="hero-meta">
            {(() => {
              const djs = members.filter((m) => m.isDj || m.id === room.hostId).length;
              return `${members.length} LISTENING · ${djs} ${djs === 1 ? 'DJ' : 'DJS'} · ${room.queue.length} QUEUED`;
            })()}
          </p>
          <div className="hero-actions">
            <button className="btn danger-pill" onClick={() => leaveRoom()}>
              Leave
            </button>
            <button className="btn ghost" onClick={() => copyText(link, 'Invite link copied')}>
              <ILink size={15} /> Invite
            </button>
            {webhook && <button className="btn ghost" onClick={() => shareRoomToDiscord(room.name, room.code, link)}>
              <IDiscord size={15} /> Share to Discord
            </button>}
            {room.hostId === me && (
              <button
                className="btn ghost icon"
                aria-label="Room settings"
                onClick={(e) =>
                  openMenuAt(e.currentTarget, [
                    { label: room.openControls ? 'Only DJs control playback' : 'Let everyone control playback', onSelect: () => roomActions.settings({ openControls: !room.openControls }) },
                  ])
                }
              >
                <IMore size={16} />
              </button>
            )}
          </div>
          {err && <p className="hero-sub warn">{err}</p>}
        </div>
        <div className="djs">
          {members.map((m) => {
            const isHost = m.id === room.hostId;
            const isDj = isHost || m.isDj;
            return (
              <button
                key={m.id}
                className={cls('dj', isDj && 'is-dj', m.id === me && 'me')}
                onClick={(e) =>
                  room.hostId === me && m.id !== me
                    ? openMenuAt(e.currentTarget, [{ label: m.isDj ? 'Remove DJ' : 'Make DJ', icon: <ICrown size={16} />, onSelect: () => roomActions.setDj(m.id, !m.isDj) }])
                    : undefined
                }
                aria-label={`${m.name}${isHost ? ', host' : isDj ? ', DJ' : ''}`}
              >
                <Avatar src={m.avatar} name={m.name} size={60} ring={isDj ? 'var(--accent)' : undefined} />
                {isHost && <span className="dj-badge"><ICrown size={12} /></span>}
                <span className="dj-name">{m.id === me ? 'You' : m.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      {outOfSync && (
        <button className="sync-banner glass" onClick={() => roomActions.resync()}>
          <IWave size={18} /> The room is playing — tap to sync your player
        </button>
      )}

      <section>
        <SectionHead title="Now Playing" />
        {np ? (
          <div className="np-room glass-soft">
            <Artwork key={np.uid} src={np.track.artwork} seed={np.track.title} size={64} radius={12} className="art-swap" />
            <div className="np-room-meta">
              <b>{np.track.title}</b>
              <span>{np.track.artist}</span>
              <span className="muted small">added by {room.members[np.addedBy]?.name ?? 'someone'}</span>
            </div>
            <div className="np-room-wave" aria-hidden>
              <Waveform seed={np.track.id} active={playing} />
              <Seekbar compact />
            </div>
            <div className="vote-pill big" role="group" aria-label="Vote on this song">
              <button className={cls('vote down', myVote === -1 && 'on')} onClick={() => roomActions.vote(np.uid, myVote === -1 ? 0 : -1)} aria-label="Vote down (skips at half the room)">
                <IThumbDown size={16} /> {counts.down}
              </button>
              <button className={cls('vote up', myVote === 1 && 'on')} onClick={() => roomActions.vote(np.uid, myVote === 1 ? 0 : 1)} aria-label="Vote up">
                {counts.up} <IThumbUp size={16} />
              </button>
            </div>
          </div>
        ) : (
          <Empty icon={<IWave size={26} />} title="Nothing playing" body="Add a song to the room queue — it starts for everyone straight away." />
        )}
        {np && (
          <div className="reaction-bar inline" role="group" aria-label="React to this song">
            {REACTIONS.map((e) => (
              <button key={e} onClick={() => roomActions.react(np.uid, e)} aria-label={`React ${e}`}>
                {e} {reacts[e] ? <em>{reacts[e]}</em> : null}
              </button>
            ))}
            {control && (
              <button className="btn small ghost skip" onClick={() => roomActions.skip()}>
                Skip
              </button>
            )}
          </div>
        )}
      </section>

      <section>
        <SectionHead title="Chat" />
        <div className="room-chat glass-soft">
          <RoomChat />
        </div>
      </section>

      <section>
        <SectionHead title="Room Queue" action="Add songs" onAction={() => setAdding(true)} />
        {queue.length ? (
          <div className="tracklist room-queue" role="table">
            <div className="tl-row tl-head" role="row">
              <span>Vote</span>
              <span>Title</span>
              <span className="tl-artist">Added by</span>
              <span className="tl-dur">Time</span>
              <span />
            </div>
            {queue.map((it) => {
              const v = it.votes[me] ?? 0;
              return (
                <div key={it.uid} className="tl-row" role="row">
                  <span className="qvote">
                    <button className={cls('mini-vote', v === 1 && 'on')} onClick={() => roomActions.vote(it.uid, v === 1 ? 0 : 1)} aria-label="Vote up">
                      <IThumbUp size={13} />
                    </button>
                    <b>{score(it)}</b>
                    <button className={cls('mini-vote', v === -1 && 'on down')} onClick={() => roomActions.vote(it.uid, v === -1 ? 0 : -1)} aria-label="Vote down">
                      <IThumbDown size={13} />
                    </button>
                  </span>
                  <span className="tl-title">
                    <Artwork src={it.track.artwork} seed={it.track.title} size={40} radius={9} />
                    <span className="tl-text">
                      <span className="tl-name">{it.track.title}</span>
                      <span className="tl-sub">{it.track.artist}</span>
                    </span>
                  </span>
                  <span className="tl-artist">{room.members[it.addedBy]?.name ?? 'Someone'}</span>
                  <span className="tl-dur">{fmtTime(it.track.durationSec)}</span>
                  <span className="tl-actions">
                    {(it.addedBy === me || control) && (
                      <button className="icon-btn" onClick={() => roomActions.remove(it.uid)} aria-label={`Remove ${it.track.title}`}>
                        <IClose size={15} />
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted">The queue is empty. Songs with the most votes play first.</p>
        )}
      </section>
      {adding && <AddSongs onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddSongs({ onClose }: { onClose: () => void }) {
  const favorites = useApp((s) => s.favorites);
  const [tab, setTab] = useState<'recent' | 'favorites'>('recent');
  const list = (tab === 'recent' ? recentTracks(30) : favorites).filter((t) => t.source === 'youtube');
  return (
    <Modal title="Add songs to the room" onClose={onClose} width={520}>
      <div className="tabs">
        <button className={cls('tab', tab === 'recent' && 'on')} onClick={() => setTab('recent')}>
          Recently played
        </button>
        <button className={cls('tab', tab === 'favorites' && 'on')} onClick={() => setTab('favorites')}>
          Favorites
        </button>
        <button className="tab" onClick={() => (onClose(), navigate('/music'))}>
          <ISearch size={14} /> Search
        </button>
      </div>
      <div className="pick-list">
        {list.length ? (
          list.map((t) => (
            <div key={t.id} className="pick">
              <Artwork src={t.artwork} seed={t.title} size={38} radius={8} />
              <span className="tl-text">
                <span className="tl-name">{t.title}</span>
                <span className="tl-sub">{t.artist}</span>
              </span>
              <button className="icon-btn accent" onClick={() => roomActions.add(t)} aria-label={`Add ${t.title}`}>
                <IPlus size={16} />
              </button>
            </div>
          ))
        ) : (
          <p className="muted">Nothing here yet — search for music, or use “Add to room queue” from any song’s menu.</p>
        )}
      </div>
    </Modal>
  );
}

/** Decorative waveform; bars are derived from the track id (no audio analysis of protected streams). */
function Waveform({ seed, active }: { seed: string; active: boolean }) {
  const bars = Array.from({ length: 64 }, (_, i) => {
    let h = 0;
    for (let k = 0; k < seed.length; k++) h = (h * 33 + seed.charCodeAt(k) + i * 7) >>> 0;
    return 0.2 + ((h % 1000) / 1000) * 0.8 * Math.sin((i / 64) * Math.PI) ** 0.5;
  });
  const progress = useApp((s) => (s.player.duration ? s.player.position / s.player.duration : 0));
  return (
    <div className={cls('waveform', active && 'active')}>
      {bars.map((h, i) => (
        <i key={i} style={{ height: `${Math.round(h * 100)}%`, opacity: i / 64 <= progress ? 1 : 0.35 }} />
      ))}
    </div>
  );
}

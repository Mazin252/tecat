import { discordLoginAvailable, useDiscordOn } from '../../social/discord';
import { useApp, displayName } from '../../core/store';
import { Artwork, Avatar, Badge, Empty, SectionHead } from '../common';
import { avatarUrl, guildIconUrl, guildLink, startDiscordLogin, disconnectDiscord, loadDiscord, postToWebhook } from '../../social/discord';
import { createListeningRoom } from '../../social/rooms';
import { computeStats } from '../../music/stats';
import { navigate } from '../router';
import { IDiscord, IExternal, IRooms, IShare, ISettings } from '../Icons';
import { CAPABILITIES } from '../../capabilities';
import { cls } from '../util';

export default function Community() {
  const d = useApp((s) => s.discord);
  useApp((s) => s.settings.discordClientId);
  useApp((s) => s.cloud.me);
  const on = useDiscordOn();
  const me = useApp((s) => s.cloud.me?.user ?? null);
  const clientId = discordLoginAvailable();
  const needsServers = useApp((s) => s.cloud.mode === 'server' && !!s.cloud.me?.user && !s.cloud.me.discordServers);
  const presence = useApp((s) => s.presence);
  const webhook = useApp((s) => s.secrets.webhook);
  const history = useApp((s) => s.history);
  const favorites = useApp((s) => s.favorites);
  const stats = computeStats(history);
  const name = displayName();

  const shareProfile = () =>
    postToWebhook({
      title: `${name}'s music profile`,
      description: [
        `🎧 **${stats.minutes}** minutes · **${stats.plays}** plays · **${stats.uniqueTracks}** different songs`,
        stats.topArtists.length ? `Top artists: ${stats.topArtists.slice(0, 3).map((a) => a.artist).join(', ')}` : '',
        stats.topTracks[0] ? `On repeat: ${stats.topTracks[0].title} — ${stats.topTracks[0].artist}` : '',
      ].filter(Boolean).join('\n'),
      thumbnail: avatarUrl(d.user) ?? stats.topTracks[0]?.artwork,
    });

  return (
    <div className="page">
      <div className="kicker">Community</div>
      <h1 className="page-title">Your people, your sound</h1>

      <div className={on ? 'two-col wide-left' : undefined}>
        <section className="profile-card glass-strong">
          <div className="pc-banner" />
          <div className="pc-main">
            <Avatar src={avatarUrl(d.user) ?? me?.avatar ?? undefined} name={name} size={84} ring="var(--accent)" />
            <div>
              <h2>{name}</h2>
              <p className="muted">{d.user ? `@${d.user.username}` : me ? 'Signed in' : 'Local profile'} · Community music profile</p>
            </div>
          </div>
          <div className="pc-stats">
            <div>
              <b>{stats.minutes}</b>
              <span>minutes</span>
            </div>
            <div>
              <b>{stats.uniqueTracks}</b>
              <span>songs</span>
            </div>
            <div>
              <b>{favorites.length}</b>
              <span>favorites</span>
            </div>
            <div>
              <b>{stats.streakDays}</b>
              <span>day streak</span>
            </div>
          </div>
          {stats.topArtists.length > 0 && (
            <div className="tags">
              {stats.topArtists.slice(0, 6).map((a) => (
                <span key={a.artist} className="tag">
                  {a.artist}
                </span>
              ))}
            </div>
          )}
          <div className="hero-actions">
            {webhook ? (
              <button className="btn primary" onClick={shareProfile}>
                <IShare size={15} /> Share profile to Discord
              </button>
            ) : (
              <button className="btn primary" onClick={() => navigate('/rooms?new=1')}>
                <IRooms size={15} /> Listen with friends
              </button>
            )}
            <button className="btn ghost" onClick={() => navigate('/activity')}>
              See stats
            </button>
          </div>
        </section>

        {on && <section className="glass-soft pad-lg">
          <SectionHead title="Discord" />
          {d.status === 'connected' && d.user ? (
            <>
              <div className="discord-user">
                <Avatar src={avatarUrl(d.user)} name={d.user.global_name ?? d.user.username} size={44} />
                <div>
                  <b>{d.user.global_name ?? d.user.username}</b>
                  <div className="muted small">Connected · {d.guilds.length} servers</div>
                </div>
              </div>
              <div className="row-gap wrap">
                <button className="btn small" onClick={loadDiscord}>
                  Refresh
                </button>
                <button className="btn small ghost" onClick={disconnectDiscord}>
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="muted">Sign in with Discord. Tecat sees your profile, and your server list only if you allow it. It can’t read or send your messages.</p>
              {d.error && <p className="warn small">{d.error}</p>}
              {clientId ? (
                <button className="btn discord" onClick={startDiscordLogin} disabled={d.status === 'connecting'}>
                  <IDiscord size={17} /> {d.status === 'connecting' ? 'Connecting…' : 'Connect Discord'}
                </button>
              ) : (
                <button className="btn" onClick={() => navigate('/settings')}>
                  <ISettings size={16} /> Add your Discord app ID first
                </button>
              )}
            </>
          )}
          <div className="presence-line">
            <span className={cls('dot', presence.status === 'active' && 'ok', presence.status === 'error' && 'bad')} />
            <div>
              <b>Rich Presence</b>
              <div className="muted small">{presence.detail || 'Shows your current song on your Discord profile.'}</div>
            </div>
          </div>
        </section>}
      </div>

      {on && <section>
        <SectionHead kicker="Discord" title="Your servers" />
        {d.status !== 'connected' ? (
          <Empty icon={<IDiscord size={26} />} title="Connect Discord to see your servers" body="Start music sessions for a server and jump into its channels in the Discord app." />
        ) : needsServers ? (
          <Empty icon={<IDiscord size={26} />} title="Show your servers here?" body="This is a separate, optional permission: Tecat only gets the names of the servers you’re in.">
            <button className="btn discord" onClick={startDiscordLogin}>
              <IDiscord size={17} /> Allow server list
            </button>
          </Empty>
        ) : d.guilds.length === 0 ? (
          <p className="muted">You’re not in any servers.</p>
        ) : (
          <div className="guild-grid">
            {d.guilds.map((g) => (
              <div key={g.id} className="guild glass-soft">
                <Artwork src={guildIconUrl(g)} seed={g.name} size={48} radius={16} />
                <span className="guild-name">{g.name}</span>
                {g.owner && <Badge tone="accent">Owner</Badge>}
                <div className="guild-actions">
                  <button className="btn small" onClick={() => (createListeningRoom(`${g.name} session`, { id: g.id, name: g.name }), navigate('/rooms'))}>
                    <IRooms size={14} /> Music session
                  </button>
                  <a className="btn small ghost" href={guildLink(g)} target="_blank" rel="noopener noreferrer" aria-label={`Open ${g.name} in Discord`}>
                    <IExternal size={14} /> Open
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>}

      <section>
        <SectionHead kicker="Transparency" title="What works, and how" />
        <div className="cap-table glass-soft" role="table">
          <div className="cap-row cap-head" role="row">
            <span>Feature</span>
            <span>Status</span>
            <span>How</span>
          </div>
          {CAPABILITIES.filter((c) => on || !c.discordAccount).map((c) => (
            <div key={c.feature} className="cap-row" role="row">
              <span>{c.feature}</span>
              <span>
                <Badge tone={c.status === 'Supported' ? 'ok' : c.status === 'Desktop app' || c.status === 'Restricted' || c.status === 'Needs Google’s verification' ? 'warn' : c.status === 'Unavailable' ? 'bad' : 'neutral'}>{c.status}</Badge>
              </span>
              <span className="muted">{c.how}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

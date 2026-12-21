import { useState } from 'react';
import { useApp } from '../../core/store';
import { computeStats, countsAsPlay } from '../../music/stats';
import { Artwork, Empty, SectionHead, Avatar } from '../common';
import { playTracks } from '../../music/controller';
import { timeAgo, cls, clockTime } from '../util';
import { IActivity } from '../Icons';

const RANGES = [
  ['7 days', 7 * 86400000],
  ['30 days', 30 * 86400000],
  ['All time', Infinity],
] as const;

export default function Activity() {
  const history = useApp((s) => s.history);
  const room = useApp((s) => s.room);
  const [range, setRange] = useState(0);
  const stats = computeStats(history, Date.now(), RANGES[range][1]);
  const maxHour = Math.max(1, ...stats.byHour);
  const maxDay = Math.max(1, ...stats.byWeekday);
  const timeline = history.filter(countsAsPlay).slice(-40).reverse();

  return (
    <div className="page">
      <div className="kicker">Activity</div>
      <h1 className="page-title">Listening stats</h1>
      <p className="muted">Calculated on this device from your own history — nothing is uploaded.</p>
      <div className="tabs">
        {RANGES.map(([label], i) => (
          <button key={label} className={cls('tab', range === i && 'on')} onClick={() => setRange(i)}>
            {label}
          </button>
        ))}
      </div>

      {stats.plays === 0 ? (
        <Empty icon={<IActivity size={26} />} title="No listening yet in this period" body="Songs count after 30 seconds of listening." />
      ) : (
        <>
          <section className="stat-strip">
            <div className="stat glass-soft">
              <b>{stats.minutes}</b>
              <span>minutes</span>
            </div>
            <div className="stat glass-soft">
              <b>{stats.plays}</b>
              <span>plays</span>
            </div>
            <div className="stat glass-soft">
              <b>{stats.uniqueTracks}</b>
              <span>different songs</span>
            </div>
            <div className="stat glass-soft">
              <b>{stats.streakDays}</b>
              <span>day streak</span>
            </div>
          </section>

          <div className="two-col">
            <section className="glass-soft pad-lg">
              <SectionHead title="Top songs" />
              <ol className="rank">
                {stats.topTracks.map((t, i) => (
                  <li key={t.id}>
                    <span className="rank-n">{i + 1}</span>
                    <Artwork src={t.artwork} seed={t.title} size={40} radius={9} />
                    <span className="tl-text">
                      <span className="tl-name">{t.title}</span>
                      <span className="tl-sub">{t.artist}</span>
                    </span>
                    <em>{t.plays}×</em>
                  </li>
                ))}
              </ol>
            </section>
            <section className="glass-soft pad-lg">
              <SectionHead title="Top artists" />
              <ol className="rank">
                {stats.topArtists.map((a, i) => (
                  <li key={a.artist}>
                    <span className="rank-n">{i + 1}</span>
                    <Avatar name={a.artist} size={40} />
                    <span className="tl-text">
                      <span className="tl-name">{a.artist}</span>
                      <span className="tl-sub">{Math.round(a.minutes)} min</span>
                    </span>
                    <em>{a.plays}×</em>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="two-col">
            <section className="glass-soft pad-lg">
              <SectionHead title="When you listen" />
              <div className="bars" role="img" aria-label="Minutes listened by hour of day">
                {stats.byHour.map((m, h) => (
                  <div key={h} className="bar" title={`${h}:00 — ${m} min`}>
                    <i style={{ height: `${(m / maxHour) * 100}%` }} />
                    {h % 6 === 0 && <span>{h}</span>}
                  </div>
                ))}
              </div>
            </section>
            <section className="glass-soft pad-lg">
              <SectionHead title="By weekday" />
              <div className="bars week" role="img" aria-label="Minutes listened by weekday">
                {stats.byWeekday.map((m, d) => (
                  <div key={d} className="bar" title={`${m} min`}>
                    <i style={{ height: `${(m / maxDay) * 100}%` }} />
                    <span>{'SMTWTFS'[d]}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}

      {room && (
        <section>
          <SectionHead kicker="Live" title={`Activity in ${room.name}`} />
          <div className="timeline glass-soft">
            {room.feed.slice(-15).reverse().map((m) => (
              <div key={m.id} className="tl-event">
                <span className="dot ok" />
                <span>
                  {m.kind === 'chat' ? <b>{m.name}: </b> : null}
                  {m.text}
                </span>
                <time>{clockTime(m.at)}</time>
              </div>
            ))}
          </div>
        </section>
      )}

      {timeline.length > 0 && (
        <section>
          <SectionHead title="Timeline" />
          <div className="timeline glass-soft">
            {timeline.map((h, i) => (
              <button key={h.at + h.track.id} className="tl-event" onClick={() => playTracks(timeline.map((x) => x.track), i)}>
                <Artwork src={h.track.artwork} seed={h.track.title} size={34} radius={8} />
                <span className="tl-text">
                  <span className="tl-name">{h.track.title}</span>
                  <span className="tl-sub">{h.track.artist}</span>
                </span>
                <time>{timeAgo(h.at)}</time>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

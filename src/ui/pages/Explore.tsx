// Explore: new albums, the chart, and YouTube Music's moods and genres.
import { useApp } from '../../core/store';
import { useLocation, navigate } from '../router';
import { useAsync } from '../useAsync';
import * as YTM from '../../music/ytmusic';
import { regionCode, trendingForYou } from '../../music/recommend';
import { Empty, RowsSkeleton, SectionHead, Skeleton } from '../common';
import { AlbumCard, Shelf, TrackCard } from './Home';

export default function Explore() {
  const { params } = useLocation();
  const mood = params.get('mood');
  return mood ? <MoodView key={mood} id={mood} name={params.get('name') ?? 'Playlists'} /> : <Browse />;
}

function Browse() {
  const region = useApp((s) => s.settings.trendingRegion);
  const fresh = useAsync(() => YTM.newAlbums(), []);
  const chart = useAsync((s) => trendingForYou(s), [region]);
  const moods = useAsync(() => YTM.moods(), []);
  return (
    <div className="page">
      <div className="kicker">YouTube Music</div>
      <h1 className="page-title">Explore</h1>

      {!fresh.error && (
        <Shelf kicker="Just out" title="New albums and singles" loading={fresh.loading}>
          {(fresh.data?.lists ?? []).map((p) => (
            <AlbumCard key={p.id} p={p} />
          ))}
        </Shelf>
      )}
      {!chart.error && (
        <Shelf kicker={`Popular in ${regionCode()}`} title="Trending songs" loading={chart.loading}>
          {(chart.data ?? []).slice(0, 30).map((t, i, list) => (
            <TrackCard key={t.id} t={t} list={list} i={i} rank={i + 1} />
          ))}
        </Shelf>
      )}

      {moods.loading && <Skeleton h={220} r={18} />}
      {moods.error && (
        <Empty title="Couldn’t load moods and genres" body={moods.error}>
          <button className="btn" onClick={moods.reload}>
            Try again
          </button>
        </Empty>
      )}
      {moods.data?.groups.map((g) => (
        <section key={g.title}>
          <SectionHead title={g.title} />
          <div className="mood-grid">
            {g.items.map((m) => (
              <button key={m.params} className="mood" style={{ '--mood': m.color } as React.CSSProperties} onClick={() => navigate(`/explore?${new URLSearchParams({ mood: m.params, name: m.title })}`)}>
                {m.title}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function MoodView({ id, name }: { id: string; name: string }) {
  const res = useAsync(() => YTM.mood(id), [id]);
  return (
    <div className="page">
      <button className="kicker link-btn" onClick={() => navigate('/explore')}>
        Explore
      </button>
      <h1 className="page-title">{name.slice(0, 60)}</h1>
      {res.loading && <RowsSkeleton rows={8} />}
      {res.error && (
        <Empty title="Couldn’t load this category" body={res.error}>
          <button className="btn" onClick={res.reload}>
            Try again
          </button>
        </Empty>
      )}
      {res.data?.sections.map((s, i) => (
        <Shelf key={i} title={s.title}>
          {s.lists.slice(0, 30).map((p) => (
            <AlbumCard key={p.id} p={p} />
          ))}
        </Shelf>
      ))}
    </div>
  );
}

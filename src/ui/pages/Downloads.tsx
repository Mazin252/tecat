import { useEffect, useState, useCallback } from 'react';
import { fileDel, fileList, filePut, storageEstimate, type StoredFile } from '../../core/db';
import { toast } from '../../core/store';
import { Empty, RowsSkeleton } from '../common';
import { TrackList } from '../TrackList';
import { playTracks } from '../../music/controller';
import type { Track } from '../../music/types';
import { IUpload, IPlay, IShield } from '../Icons';
import { cls } from '../util';

const MAX_BYTES = 300 * 1024 * 1024;

export function fileToTrack(f: StoredFile): Track {
  return { id: `local:${f.id}`, source: 'local', localId: f.id, title: f.title, artist: f.artist, durationSec: f.durationSec };
}

function parseName(name: string): { title: string; artist: string } {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(?:\d{1,3}[\s.-]+)?(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: 'Local file', title: base || 'Untitled' };
}

function probeDuration(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    const done = (v?: number) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : undefined);
    a.onerror = () => done(undefined);
    a.src = url;
  });
}

export default function Downloads() {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setFiles((await fileList()).sort((a, b) => b.addedAt - a.addedAt));
    } catch {
      setFiles([]);
    }
    setUsage(await storageEstimate());
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const add = async (list: FileList | File[]) => {
    setBusy(true);
    let n = 0;
    for (const f of Array.from(list)) {
      if (!f.type.startsWith('audio/')) {
        toast('Skipped a file', `${f.name} is not an audio file.`, 'error');
        continue;
      }
      if (f.size > MAX_BYTES) {
        toast('File too large', `${f.name} is over 300 MB.`, 'error');
        continue;
      }
      const { title, artist } = parseName(f.name);
      try {
        await filePut({ id: crypto.randomUUID(), name: f.name, title, artist, type: f.type, size: f.size, addedAt: Date.now(), durationSec: await probeDuration(f), blob: f });
        n++;
      } catch {
        toast('Could not store file', 'Your device may be out of storage space.', 'error');
      }
    }
    setBusy(false);
    if (n) toast(`${n} file${n > 1 ? 's' : ''} added`, 'Available offline in Downloads.', 'success');
    refresh();
  };

  const tracks = (files ?? []).map(fileToTrack);
  return (
    <div className="page">
      <div className="kicker">Downloads</div>
      <h1 className="page-title">Your own music, offline</h1>
      <p className="muted">
        <IShield size={14} /> Add audio files you own. They stay on this device and are never uploaded or shared in rooms. Tecat does not download from YouTube.
      </p>

      <label
        className={cls('dropzone glass-soft', over && 'over')}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <IUpload size={28} />
        <b>{busy ? 'Adding…' : 'Drop audio files here or choose files'}</b>
        <span className="muted small">MP3, M4A, OGG, FLAC, WAV — whatever your system can play</span>
        <input type="file" accept="audio/*" multiple onChange={(e) => e.target.files && add(e.target.files)} />
      </label>

      {usage && (
        <p className="muted small">
          Using {(usage.usage / 1048576).toFixed(1)} MB of about {(usage.quota / 1073741824).toFixed(1)} GB available to Tecat.
        </p>
      )}

      {files === null ? (
        <RowsSkeleton rows={4} />
      ) : files.length === 0 ? (
        <Empty title="No local files yet" body="Your added files will appear here." />
      ) : (
        <section>
          <div className="row-gap">
            <button className="btn primary" onClick={() => playTracks(tracks)}>
              <IPlay size={16} /> Play all
            </button>
          </div>
          <TrackList
            tracks={tracks}
            onRemove={async (i) => {
              await fileDel(files[i].id);
              toast('File removed', files[i].name, 'success');
              refresh();
            }}
            removeLabel="Delete from device"
          />
        </section>
      )}
    </div>
  );
}

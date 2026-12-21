import { useState } from 'react';
import { useApp, toast } from '../core/store';
import { serverLogout, serverDeleteAccount, startServerLogin } from '../core/server';
import { Avatar, Badge, Modal } from './common';
import { IGoogle, IDiscord, IShield } from './Icons';
import { disconnectGoogle } from '../music/google';
import { disconnectDiscord } from '../social/discord';
import { timeAgo } from './util';

/** The Tecat cloud profile (only shown when the app runs on the Tecat server). */
export function CloudAccount() {
  const cloud = useApp((s) => s.cloud);
  const [confirm, setConfirm] = useState(false);
  if (cloud.mode !== 'server' || !cloud.me) return null;
  const { user, accounts, configured } = cloud.me;
  if (!user)
    return (
      <div className="cloud-card">
        <IShield size={20} />
        <div className="tl-text">
          <b>Tecat account</b>
          <span className="muted small">Sign in with Google or Discord to keep your library, playlists and settings on all your devices.</span>
        </div>
        <div className="row-gap wrap">
          {configured.google && (
            <button className="google-btn" onClick={() => startServerLogin('google', { youtube: true })}>
              <IGoogle size={18} /> Continue with Google
            </button>
          )}
          {configured.discord && (
            <button className="btn discord" onClick={() => startServerLogin('discord')}>
              <IDiscord size={17} /> Continue with Discord
            </button>
          )}
          {!configured.google && !configured.discord && <span className="warn small">Sign-in isn’t set up on this server yet (site owner: see the deployment guide).</span>}
        </div>
      </div>
    );
  return (
    <div className="cloud-card signed">
      <Avatar src={user.avatar ?? undefined} name={user.name ?? 'You'} size={48} />
      <div className="tl-text">
        <b>{user.name ?? 'Your Tecat account'}</b>
        <span className="muted small">
          {user.email ?? ''} {cloud.syncError ? `· sync problem: ${cloud.syncError}` : cloud.syncedAt ? `· library synced ${timeAgo(cloud.syncedAt)}` : '· syncing…'}
        </span>
        <span className="row-gap wrap" style={{ marginTop: 6 }}>
          {accounts.google ? <Badge tone="ok">Google{accounts.google.youtube ? ' + YouTube' : ''}</Badge> : <Badge>Google not linked</Badge>}
          {accounts.discord ? <Badge tone="ok">Discord</Badge> : <Badge>Discord not linked</Badge>}
        </span>
      </div>
      <div className="row-gap wrap">
        {!accounts.google && configured.google && (
          <button className="btn small" onClick={() => startServerLogin('google', { youtube: true })}>
            <IGoogle size={14} /> Link Google
          </button>
        )}
        {accounts.google && !accounts.google.youtube && (
          <button className="btn small" onClick={() => startServerLogin('google', { youtube: true, consent: true })}>
            Allow YouTube library
          </button>
        )}
        {accounts.google && (
          <button className="btn small ghost" onClick={disconnectGoogle}>
            Unlink Google
          </button>
        )}
        {!accounts.discord && configured.discord && (
          <button className="btn small" onClick={() => startServerLogin('discord')}>
            <IDiscord size={14} /> Link Discord
          </button>
        )}
        {accounts.discord && (
          <button className="btn small ghost" onClick={disconnectDiscord}>
            Unlink Discord
          </button>
        )}
        <button className="btn small ghost" onClick={() => serverLogout().then(() => toast('Signed out', 'Your library stays saved in your account.', 'success'))}>
          Sign out
        </button>
        <button className="btn small danger" onClick={() => setConfirm(true)}>
          Delete account
        </button>
      </div>
      {confirm && (
        <Modal title="Delete your Tecat account?" onClose={() => setConfirm(false)}>
          <p className="muted">This revokes Tecat’s access to Google and Discord and permanently deletes your cloud profile, synced library and settings. Your Google and Discord accounts themselves are not affected.</p>
          <div className="row-gap end">
            <button className="btn ghost" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                try {
                  await serverDeleteAccount();
                  toast('Account deleted', 'All your cloud data was removed.', 'success');
                } catch (e) {
                  toast('Could not delete the account', (e as Error).message, 'error');
                }
                setConfirm(false);
              }}
            >
              Delete everything
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

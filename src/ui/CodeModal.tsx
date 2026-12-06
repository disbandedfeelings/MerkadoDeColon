import { useState } from 'react';
import { dispatch } from '../state/store';
import { Modal } from './Modal';

export function CodeModal(props: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Modal title="🎟️ Redeem a Code" onClose={props.onClose} accent="#F2B134">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = dispatch({ t: 'redeemCode', code });
          setMsg({ ok: r.ok, text: r.msg ?? '' });
          if (r.ok) setCode('');
        }}
      >
        <input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Enter code" aria-label="Code" autoFocus />
        <button className="btn btn-green" type="submit" disabled={!code.trim()}>
          Redeem
        </button>
      </form>
      {msg && (
        <p className={msg.ok ? 'ok' : 'warn'} role="status">
          {msg.text}
        </p>
      )}
    </Modal>
  );
}

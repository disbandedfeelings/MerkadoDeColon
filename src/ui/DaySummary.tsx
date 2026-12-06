import { RARITY } from '../data/customers';
import { formatCash } from '../sim/economy';
import { useStore } from '../state/store';
import { Modal } from './Modal';

export function DaySummary(props: { onClose: () => void }) {
  const s = useStore((st) => st.snap?.summary);
  if (!s) return null;
  const st = s.stats;
  const delta = s.starsAfter - s.starsBefore;
  return (
    <Modal title={`Day ${s.day} Summary`} onClose={props.onClose} accent="#3E7C4F">
      <table className="summary">
        <tbody>
          <tr><td>Customers served</td><td>{st.served}</td></tr>
          <tr><td>Ran away</td><td className={st.ranAway ? 'warn' : ''}>{st.ranAway}</td></tr>
          <tr><td>Stolen</td><td className={st.stolen ? 'warn' : ''}>{st.stolen}</td></tr>
          <tr><td>Passed by / no seat</td><td>{st.passedBy} / {st.noSeat}</td></tr>
          <tr><td>Tips</td><td>{formatCash(st.tips)}</td></tr>
          <tr><td>Gross</td><td>{formatCash(st.gross)}</td></tr>
          <tr><td>Stall fee</td><td className="warn">-{formatCash(s.fee)}</td></tr>
          <tr className="net"><td>Net</td><td>{formatCash(s.net)}</td></tr>
          <tr>
            <td>Best customer</td>
            <td>{st.bestCustomer ? <span style={{ color: RARITY[st.bestCustomer.rarity].color }}>{st.bestCustomer.name} ({formatCash(st.bestCustomer.paid)})</span> : '—'}</td>
          </tr>
          <tr><td>XP gained</td><td>{st.xpGained}</td></tr>
          <tr><td>Stars</td><td>{s.starsBefore} → {s.starsAfter} {delta > 0 ? '▲' : delta < 0 ? '▼' : ''}</td></tr>
        </tbody>
      </table>
      <button className="btn btn-green big" onClick={props.onClose}>
        Start Day {s.day + 1} ▶
      </button>
    </Modal>
  );
}

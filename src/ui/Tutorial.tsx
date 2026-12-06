import { dispatch, useStore } from '../state/store';

/** Blue objective banner during the tutorial. */
export function Tutorial() {
  const snap = useStore((s) => s.snap);
  if (!snap || !snap.objective) return null;
  return (
    <div className="objective" role="status">
      <div className="obj-title">
        <span className="obj-step">{snap.tutorialStep}/5</span> {snap.objective.title}
      </div>
      <div className="obj-hint">{snap.objective.hint}</div>
      {snap.tutorialStep === 5 && snap.phase === 'PREP' && (
        <button className="btn btn-small" onClick={() => dispatch({ t: 'skipToOpening' })}>
          Open now (skip to 18:00) ▶
        </button>
      )}
    </div>
  );
}

// Photo mode controls (P in the 3D view): field of view, exposure and depth of field,
// plus the key hints. The rest of the HUD is hidden while it is open.
import { useStore } from '../state/store';
import { Icon } from './Icons';
import { SliderRow } from './controls';

export function PhotoBar(props: { onSave: () => void; onClose: () => void }) {
  const photo = useStore((s) => s.photo);
  const setPhoto = useStore((s) => s.setPhoto);
  return (
    <div className="photo-bar" role="dialog" aria-label="Photo mode">
      <div className="photo-title">
        <Icon name="camera" size={24} />
        Photo mode
      </div>
      <SliderRow title="Field of view" value={photo.fov} min={20} max={90} step={1} format={(v) => `${v}°`} onChange={(v) => setPhoto({ fov: v })} />
      <SliderRow title="Exposure" value={photo.exposure} min={0.4} max={2.2} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => setPhoto({ exposure: v })} />
      <SliderRow title="Depth of field" value={photo.blur} min={0} max={1} step={0.05} format={(v) => (v < 0.01 ? 'off' : `${Math.round(v * 100)}%`)} onChange={(v) => setPhoto({ blur: v })} />
      <div className="photo-keys">WASD fly · Space / Shift up and down · drag to look · Enter save · P or Esc exit</div>
      <div className="row">
        <button className="btn btn-primary" onClick={props.onSave}>
          Save PNG
        </button>
        <button className="btn" onClick={props.onClose}>
          Exit
        </button>
      </div>
    </div>
  );
}

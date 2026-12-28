// Visor de imagen.
import { useShell } from '../AppState.ts';

export function ImageView() {
  const shell = useShell();
  const path = shell.activePath;
  if (path === null) return null;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    <div className="image-view">
      <img className="image-view-img" src={shell.resourceUrl(path)} alt={name} />
    </div>
  );
}

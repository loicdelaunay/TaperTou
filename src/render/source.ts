import { ImageSource } from 'pixi.js';

/**
 * Image pour la carte graphique, gardée tant qu'on ne la détruit pas soi-même.
 *
 * PixiJS jette les images qui n'ont pas servi depuis une minute et les renvoie à la demande. Ses ImageSource y ont droit
 * d'office, même si on leur dit non : le constructeur écrase l'option. Or les nôtres n'existent plus en mémoire vive une
 * fois envoyées : une troupe restée une minute hors champ revenait invisible, réduite à son ombre.
 */
export function imageSource(options: ConstructorParameters<typeof ImageSource>[0]): ImageSource {
  const source = new ImageSource(options);
  source.autoGarbageCollect = false;
  return source;
}

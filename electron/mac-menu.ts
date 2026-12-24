import { Menu, type MenuItemConstructorOptions } from 'electron';

/** Raccourcis d'un Mac : quitter, masquer, copier, coller... passent par la barre de menus. Sans elle, ils ne répondent pas. */
export function macMenu(locale: string): Menu {
  const fr = locale.startsWith('fr');
  const item = (role: MenuItemConstructorOptions['role'], inFrench: string, inEnglish: string): MenuItemConstructorOptions => ({ role, label: fr ? inFrench : inEnglish });
  return Menu.buildFromTemplate([
    {
      label: 'TaperTou',
      submenu: [
        item('hide', 'Masquer TaperTou', 'Hide TaperTou'), item('hideOthers', 'Masquer les autres', 'Hide Others'), { type: 'separator' },
        item('quit', 'Quitter TaperTou', 'Quit TaperTou'),
      ],
    },
    {
      label: fr ? 'Édition' : 'Edit',
      submenu: [
        item('undo', 'Annuler', 'Undo'), item('redo', 'Rétablir', 'Redo'), { type: 'separator' }, item('cut', 'Couper', 'Cut'), item('copy', 'Copier', 'Copy'),
        item('paste', 'Coller', 'Paste'), item('selectAll', 'Tout sélectionner', 'Select All'),
      ],
    },
  ]);
}

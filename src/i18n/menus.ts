/** Textes des menus. Les apostrophes droites et les espaces sont mis en forme à l'affichage (src/ui/menus/text.ts). */
export const MENUS = {
  /* Affiche */
  'home.menu': { fr: 'Menu principal', en: 'Main menu' },
  'home.skirmish': { fr: 'Escarmouche', en: 'Skirmish' },
  'home.skirmish.note': { fr: 'De 1 contre 1 à 3 contre 3, contre des IA', en: 'From 1v1 to 3v3, against AI players' },
  'home.campaign': { fr: 'Campagne', en: 'Campaign' },
  'home.campaign.note': { fr: '12 missions, une histoire de stylo', en: '12 missions, one story about a pen' },
  'home.stars': { fr: '{n} sur 36', en: '{n} of 36' },
  'home.survival': { fr: 'Survie', en: 'Survival' },
  'home.survival.note': { fr: 'Tiens le plus de vagues possible', en: 'Hold as many waves as you can' },
  'home.record': { fr: 'Ton record : vague {n}', en: 'Your record: wave {n}' },
  'home.lan': { fr: 'Réseau local', en: 'LAN play' },
  'home.lan.note': { fr: 'Avec des amis, sur le même réseau', en: 'With friends on the same network' },
  'home.profile': { fr: 'Profil', en: 'Profile' },
  'home.options': { fr: 'Options', en: 'Options' },
  'home.quit': { fr: 'Quitter', en: 'Quit' },
  'home.with': { fr: 'Avec', en: 'Starring' },
  'home.and': { fr: 'et', en: 'and' },
  'home.version': { fr: 'Version {v}', en: 'Version {v}' },
  'home.update.offer': { fr: 'La version {v} est disponible', en: 'Version {v} is available' },
  'home.update.downloading': { fr: 'Téléchargement de la {v} : {n} %', en: 'Downloading {v}: {n}%' },
  'home.update.ready': { fr: 'La version {v} est prête à installer', en: 'Version {v} is ready to install' },
  'home.update.failed': { fr: 'La mise à jour {v} a échoué', en: 'Update {v} failed' },

  /* Première visite */
  'welcome.title': { fr: 'Bienvenue au théâtre !', en: 'Welcome to the theater!' },
  'welcome.text': { fr: 'Choisis ton nom de scène et la couleur de tes troupes. Tu pourras changer d\'avis dans ton profil.', en: 'Pick your stage name and the color of your troops. You can change your mind later in your profile.' },
  'welcome.name': { fr: 'Nom de scène', en: 'Stage name' },
  'welcome.dice': { fr: 'Au hasard', en: 'Surprise me' },
  'welcome.color': { fr: 'Couleur', en: 'Color' },
  'welcome.tutorial': { fr: 'Première fois ? La mission d\'initiation t\'apprend tout, une baffe à la fois.', en: 'First time? The training mission teaches you everything, one slap at a time.' },
  'welcome.learn': { fr: 'Jouer l\'initiation', en: 'Play the training' },
  'welcome.skip': { fr: 'Aller au menu', en: 'Go to the menu' },
  'player.anonymous': { fr: 'Anonyme', en: 'Anonymous' },

  /* Quitter */
  'leave.title': { fr: 'Fermer le théâtre ?', en: 'Close the theater?' },
  'leave.text': { fr: 'Les marionnettes seront rangées. Ta progression est enregistrée.', en: 'The puppets will be put away. Your progress is saved.' },
  'leave.stay': { fr: 'Rester', en: 'Stay' },

  /* Mise à jour */
  'update.offer': { fr: 'La version {v} est sortie', en: 'Version {v} is out' },
  'update.current': { fr: 'Tu joues en version {v}.', en: 'You are playing version {v}.' },
  'update.size': { fr: 'Le téléchargement pèse {n} Mo.', en: 'The download is {n} MB.' },
  'update.notes': { fr: 'Nouveautés', en: 'What\'s new' },
  'update.download': { fr: 'Télécharger', en: 'Download' },
  'update.later': { fr: 'Plus tard', en: 'Later' },
  'update.downloading': { fr: 'Téléchargement de la version {v}', en: 'Downloading version {v}' },
  'update.speed': { fr: '{n} Mo/s', en: '{n} MB/s' },
  'update.ready': { fr: 'La version {v} est prête', en: 'Version {v} is ready' },
  'update.ready.text': { fr: 'Le jeu va se fermer, s\'installer et se relancer tout seul.', en: 'The game will close, install and start again on its own.' },
  'update.install': { fr: 'Installer et relancer', en: 'Install and restart' },
  'update.failed': { fr: 'La mise à jour a échoué', en: 'The update failed' },
  'update.retry': { fr: 'Réessayer', en: 'Try again' },
  'update.github': { fr: 'Télécharger depuis GitHub', en: 'Get it from GitHub' },

  /* Profil */
  'profile.level': { fr: 'Niveau {n}', en: 'Level {n}' },
  'profile.xp': { fr: '{n} XP sur {max}', en: '{n} of {max} XP' },
  'color.level': { fr: 'Niveau {n}', en: 'Level {n}' },
  'color.taken': { fr: 'Déjà prise', en: 'Already taken' },

  /* Options */
  'options.lang': { fr: 'Langue', en: 'Language' },
} as const;

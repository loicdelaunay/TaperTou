/**
 * Jeu en réseau, côté page.
 *
 *   En ligne    const salon = await connectOnline(serveur, { k: 'create', name, open: false }, moi);  // salon.code se donne aux amis
 *               connectOnline(serveur, { k: 'join', code }, moi) ; watchRooms(serveur, (affiches) => ...)
 *               En réseau local :
 *   Héberger    const { port } = await tapertou.lan.host({ name, hostName });
 *               const salon = await connectLan(`127.0.0.1:${port}`, moi);  // reconnu comme hôte
 *   Rejoindre   tapertou.lan.discover((parties) => ...), puis connectLan(`${partie.address}:${partie.port}`, moi),
 *               ou une adresse tapée à la main. Un refus rejette avec un LanError (reason, hostVersion).
 *   Jouer       salon.onStart((session) => ...). Le premier session.update() veut dire « chargement fini ».
 *   Finir       session.leave() pour l'écran de fin, puis l'hôte appelle salon.backToLobby() et chacun reçoit onLobby.
 *
 * Le serveur relais (server.ts) n'est pas exporté ici : il tourne dans le processus principal d'Electron, qui
 * l'importe directement (voir electron/lan.ts).
 */
export { connectLan, connectOnline, LanError, onlineSeat, parseAddress, parseCode, parseServer, seatKept, watchRooms } from './client';
export { LanSession } from './lan-session';
export * from './lobby';
export * from './protocol';

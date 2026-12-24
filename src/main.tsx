import { render } from 'preact';
import './ui/theme.css';
import { Btn, Case, Gauge, TipLayer, tipFor } from './ui/kit/index';

/** PROVISOIRE : planche d'essai du kit, remplacée par l'application. */
function Demo() {
  return (
    <div style={{ padding: '40px', background: '#c9d8d2', height: '100%', display: 'grid', gap: '28px', alignContent: 'start' }}>
      <h1 style={{ fontSize: '5rem' }}>TaperTou</h1>
      <div style={{ display: 'flex', gap: '20px' }}>
        <Btn size="gros" tone="baffe">Lancer la partie</Btn>
        <Btn size="gros">Réseau local</Btn>
        <Btn tone="lagon">Options</Btn>
        <Btn tone="bulle" size="petit" {...tipFor(<><h3>Fiche</h3><p>Une phrase drôle.</p></>)}>Petit</Btn>
        <Btn disabled>Indisponible</Btn>
      </div>
      <div style={{ display: 'flex', gap: '14px' }}>
        {[0, 0.4, 1].map((d) => (
          <Case key={d} tone="encre" seed={5 + d * 10} damage={d} style={{ width: '260px', padding: '18px' }}>
            <h3>Mur de baffes</h3>
            <p>Dégâts subis : {Math.round(d * 100)} %</p>
            <Gauge value={100 - d * 80} max={100} color="var(--baffe)" />
          </Case>
        ))}
        <Case tone="recit" seed={3} style={{ width: '260px', padding: '18px' }}><h3>Récitatif</h3><p>Pendant ce temps, à la base…</p></Case>
      </div>
      <TipLayer />
    </div>
  );
}
render(<Demo />, document.getElementById('app')!);

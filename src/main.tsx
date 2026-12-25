import { render } from 'preact';
import './app/android'; // en premier : le reste du jeu regarde où il tourne dès qu'il se charge
import { App } from './app/App';
import './ui/theme.css';

render(<App />, document.getElementById('app')!);

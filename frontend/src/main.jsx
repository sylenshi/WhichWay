import { createRoot } from 'react-dom/client';
import './styles.css';

const root = createRoot(document.getElementById('root'));
const { LocalAccountDevelopment } = await import('./LocalAccountDevelopment.jsx');
root.render(<LocalAccountDevelopment />);

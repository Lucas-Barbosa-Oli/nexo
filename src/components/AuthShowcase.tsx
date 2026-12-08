import { CalendarRange, FileText, Network } from 'lucide-react';

export default function AuthShowcase() {
  return (
    <ul className="nexo-auth-index" aria-label="Recursos do Nexo">
      <li><FileText size={20} aria-hidden="true" /><span><strong>Notas com anexos</strong><small>Escreva, cole imagens e guarde seus arquivos.</small></span></li>
      <li><CalendarRange size={20} aria-hidden="true" /><span><strong>Agenda do mês</strong><small>Marque compromissos no calendário ou comece por um áudio.</small></span></li>
      <li><Network size={20} aria-hidden="true" /><span><strong>Conexões</strong><small>Vincule notas e encontre ideias relacionadas.</small></span></li>
    </ul>
  );
}

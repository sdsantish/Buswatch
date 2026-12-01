import { Activity, Boxes, Container, Database, KeyRound, Network, Puzzle, Shield, Table2, Webhook, Zap, type LucideIcon } from 'lucide-react'

/** Traduce la clave "icon" de remotes.json a un componente de lucide-react. */
const ICONS: Record<string, LucideIcon> = {
  network: Network,
  database: Database,
  zap: Zap,
  activity: Activity,
  shield: Shield,
  key: KeyRound,
  table: Table2,
  webhook: Webhook,
  container: Container,
  boxes: Boxes,
}

export function RemoteIcon({ icon, size = 18 }: { icon: string; size?: number }) {
  const Icon = ICONS[icon] ?? Puzzle
  return <Icon size={size} strokeWidth={1.75} />
}

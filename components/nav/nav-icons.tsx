import {
  BarChart3, CalendarDays, CheckSquare, ClipboardCheck, ClipboardList, FileText, Gift, Home, LayoutGrid, List,
  Mail, Search, Settings, Shield, StickyNote, Users, UsersRound, Zap, type LucideIcon,
} from "lucide-react";

/** One line icon per page, shared by the top bar, the Workspace menu and the phone menu (docs/DESIGN.md "Icons"). */
const BY_HREF: Record<string, LucideIcon> = {
  "/": Home,
  "/people": Users,
  "/tasks": CheckSquare,
  "/calendar": CalendarDays,
  "/notes": StickyNote,
  "/impact": BarChart3,
  "/check-ins": ClipboardCheck,
  "/lists": List,
  "/forms": FileText,
  "/automations": Zap,
  "/messages": Mail,
  "/referrals": Gift,
  "/team": UsersRound,
  "/owner": Shield,
  "/tools": LayoutGrid,
  "/settings": Settings,
  "/search": Search,
};

export function NavIcon({ href, className = "h-[15px] w-[15px]" }: { href: string; className?: string }) {
  const Icon = BY_HREF[href] ?? ClipboardList;
  return <Icon className={className} strokeWidth={1.5} aria-hidden />;
}

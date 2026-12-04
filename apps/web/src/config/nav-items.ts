import type { LucideIcon} from "lucide-react";
import {
  BarChart3,
  BriefcaseBusiness,
  BookOpen,
  Calendar,
  ClipboardCheck,
  ClipboardList,
  DollarSign,
  FileStack,
  FileText,
  Files,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  List,
  Megaphone,
  Network,
  NotebookPen,
  Presentation,
  ShieldCheck,
  Users,
  Workflow,
} from "lucide-react";

export interface NavLeaf {
  label: string;
  to: string;
  end?: boolean;
}

export interface NavEntry extends NavLeaf {
  icon?: LucideIcon;
  children?: NavLeaf[];
}

export interface NavGroup {
  label: string;
  items: NavEntry[];
  collapsible?: boolean;
}

/**
 * Single source of truth for both desktop and mobile navigation.
 */
export const navGroups: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { label: "Dashboard", to: "/", icon: LayoutDashboard, end: true },
      { label: "Projects", to: "/projects", icon: FolderKanban },
      { label: "Papers", to: "/modules", icon: FileStack },
      { label: "Tasks and To Do", to: "/tasks", icon: ClipboardList },
      { label: "Notes", to: "/daily-notes", icon: NotebookPen },
    ],
  },
  {
    label: "Plan & review",
    items: [
      { label: "Calendar", to: "/calendar", icon: Calendar },
      { label: "Conferences/Events", to: "/conferences", icon: Presentation },
      { label: "Ethics management", to: "/ethics", icon: ShieldCheck },
      { label: "Funding", to: "/funding", icon: DollarSign },
      {
        label: "HDR students",
        to: "/future/hdr-students",
        icon: GraduationCap,
      },
      { label: "Mind Map", to: "/mind-map", icon: Network },
      { label: "Pipeline", to: "/pipeline", icon: Workflow },
      {
        label: "Reviews, HDR examinations",
        to: "/future/reviews-hdr-examinations",
        icon: ClipboardCheck,
      },
      { label: "Service", to: "/service", icon: BriefcaseBusiness },
    ],
  },
  {
    label: "Future features",
    collapsible: true,
    items: [
      {
        label: "Account Audit",
        to: "/settings/account-audit",
        icon: ShieldCheck,
      },
      { label: "Collaborators", to: "/future/collaborators", icon: Users },
      { label: "CV Builder", to: "/future/cv-builder", icon: FileText },
      { label: "Dissemination", to: "/future/dissemination", icon: Megaphone },
      { label: "Documents", to: "/future/documents", icon: Files },
      { label: "Impact, Engagement", to: "/future/impact", icon: BarChart3 },
      {
        label: "Journal rankings & research lists",
        to: "/future/journal-rankings-research-lists",
        icon: List,
      },
      { label: "Teaching", to: "/future/teaching", icon: BookOpen },
    ],
  },
];

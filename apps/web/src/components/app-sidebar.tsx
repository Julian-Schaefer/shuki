import { linkOptions } from "@tanstack/react-router";
import { NotebookPenIcon, SearchIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { NavLibrary } from "@/components/nav-library";
import { type NavItem, NavMain } from "@/components/nav-main";
import { NavTags } from "@/components/nav-tags";
import { NavUser } from "@/components/nav-user";
import { SidebarBrand } from "@/components/sidebar-brand";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@/components/ui/sidebar";

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const navMain: NavItem[] = [
    {
      title: "Notes",
      icon: <NotebookPenIcon />,
      match: (pathname) => pathname.startsWith("/notes"),
      link: linkOptions({ to: "/notes" }),
    },
    {
      title: "Search",
      icon: <SearchIcon />,
      match: (pathname) => pathname.startsWith("/search"),
      link: linkOptions({ to: "/search" }),
    },
  ];

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent>
        <NavMain label="Workspace" items={navMain} leading={<NavLibrary />} />
        <NavTags />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

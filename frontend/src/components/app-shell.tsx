"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAppContext } from "@/components/app-context";
import {
  LayoutDashboard,
  CheckSquare,
  ClipboardCheck,
  ShieldAlert,
  UserCheck,
  Inbox,
  FolderGit2,
  ChevronDown,
  ChevronRight,
  Search,
  LogOut,
  ArrowLeftRight,
  Menu,
  X,
  Mail,
  UsersRound,
  Tags,
  CalendarClock,
  Flag,
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  group: "Manager" | "Member" | "Organization";
  team: string;
  icon: (active: boolean) => ReactNode;
}

const navigation: NavItem[] = [
  {
    href: "/manager",
    label: "Tổng quan điều hành",
    group: "Manager",
    team: "Ban Điều phối",
    icon: (active) => <LayoutDashboard size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/tasks",
    label: "Quản lý công việc",
    group: "Manager",
    team: "Ban Điều phối",
    icon: (active) => <CheckSquare size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/milestones",
    label: "Quản lý Milestone",
    group: "Manager",
    team: "Ban Điều phối",
    icon: (active) => <Flag size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/review",
    label: "Kiểm duyệt & Nghiệm thu",
    group: "Manager",
    team: "Ban Điều phối",
    icon: (active) => <ClipboardCheck size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/risk",
    label: "Kiểm soát rủi ro & AI",
    group: "Manager",
    team: "Ban Điều phối",
    icon: (active) => <ShieldAlert size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/my-work",
    label: "Nhiệm vụ trực tiếp",
    group: "Member",
    team: "Đội ngũ Thực thi",
    icon: (active) => <UserCheck size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/open-work",
    label: "Hàng đợi nhận việc",
    group: "Member",
    team: "Đội ngũ Thực thi",
    icon: (active) => <Inbox size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/invitations",
    label: "Lời mời Workspace",
    group: "Organization",
    team: "Tổ chức",
    icon: (active) => <Mail size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/teams",
    label: "Team & Main Role",
    group: "Organization",
    team: "Tổ chức",
    icon: (active) => <UsersRound size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/my-skills",
    label: "Kỹ năng của tôi",
    group: "Organization",
    team: "Tổ chức",
    icon: (active) => <Tags size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
  {
    href: "/capacity",
    label: "Định mức tuần",
    group: "Organization",
    team: "Tổ chức",
    icon: (active) => <CalendarClock size={18} strokeWidth={active ? 2.2 : 1.8} />,
  },
];

function resolveScreenInfo(pathname: string): { screen: string; team: string } {
  const matched = navigation.find((item) => item.href === pathname);
  if (matched) {
    return { screen: matched.label, team: matched.team };
  }
  if (pathname === "/tasks/new") {
    return { screen: "Khởi tạo công việc", team: "Ban Điều phối" };
  }
  if (pathname.startsWith("/tasks/")) {
    return { screen: "Chi tiết công việc", team: "Ban Điều phối" };
  }
  return { screen: "Bàn làm việc", team: "Hệ thống" };
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { account, workspace } = useAppContext();
  const { screen, team } = resolveScreenInfo(pathname);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setMobileMenuOpen(false);
  }
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        q,
      );
    if (isUuid) {
      router.push(`/tasks/${q}`);
    }
    // Không chuyển hướng khi nhập chữ bất kỳ — tìm kiếm theo tiêu đề chưa được hỗ trợ.
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/login");
    router.refresh();
  }

  const userInitial = (account?.displayName ?? "U").trim().charAt(0).toUpperCase();

  return (
    <div className="app-frame">
      <a className="skip-content-link" href="#main-content">Chuyển đến nội dung chính</a>
      {/* Mobile Drawer Backdrop */}
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? "active" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      <aside id="main-sidebar" className={`sidebar ${mobileMenuOpen ? "sidebar-mobile-open" : ""}`}>
        {/* Brand Header */}
        <div className="brand-header-row">
          <Link href="/workspace" className="brand" aria-label="CWRM, về Bàn làm việc dự án" onClick={() => setMobileMenuOpen(false)}>
            <span className="brand-mark">
              C<span className="brand-mark-dot" />
            </span>
            <div className="brand-text-block">
              <strong>CWRM</strong>
              <small>Hệ thống Điều hành</small>
            </div>
          </Link>
          <button
            type="button"
            className="mobile-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Đóng menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Current Workspace Selector Chip */}
        <Link href="/workspaces" className="workspace-chip" title="Nhấn để đổi Không gian làm việc" onClick={() => setMobileMenuOpen(false)}>
          <div className="workspace-chip-icon">
            <FolderGit2 size={16} />
          </div>
          <div className="workspace-chip-info">
            <small>DỰ ÁN HIỆN TẠI</small>
            <strong>{workspace?.name ?? "Chưa chọn Workspace"}</strong>
          </div>
          <ChevronDown size={14} className="workspace-caret" aria-hidden="true" />
        </Link>

        {/* Sidebar Nav */}
        <nav aria-label="Điều hướng chính" className="sidebar-nav">
          {(["Manager", "Member", "Organization"] as const).map((group) => (
            <div className="nav-group" key={group}>
              <p className="nav-group-title">
                {group === "Manager"
                  ? "ĐIỀU HÀNH DỰ ÁN"
                  : group === "Member"
                    ? "TÁC NGHIỆP TRỰC TIẾP"
                    : "TỔ CHỨC & NĂNG LỰC"}
              </p>
              <ul className="nav-list">
                {navigation
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const active = pathname === item.href;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className={`nav-link ${active ? "nav-link-active" : ""}`}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setMobileMenuOpen(false)}
                        >
                          <span className="nav-link-icon">{item.icon(active)}</span>
                          <span className="nav-link-label">{item.label}</span>
                          {active && <span className="nav-active-pill" />}
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom User Profile Section */}
        <div className="user-profile-tile">
          <div className="user-profile-avatar" aria-hidden="true">
            {userInitial}
          </div>
          <div className="user-profile-details">
            <span className="user-profile-name" title={account?.displayName ?? "Người dùng"}>
              {account?.displayName ?? "Người dùng"}
            </span>
            <span className="user-profile-role" title={account?.email}>
              {account?.email ?? "Chưa có thông tin tài khoản"}
            </span>
          </div>
          <button
            type="button"
            className="user-logout-btn"
            onClick={handleLogout}
            title="Đăng xuất khỏi hệ thống"
            aria-label="Đăng xuất"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-hamburger-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              aria-expanded={mobileMenuOpen}
              aria-controls="main-sidebar"
            >
              <Menu size={20} />
            </button>

            <nav aria-label="Điều hướng phân cấp" className="breadcrumbs">
              <ol className="breadcrumb-list">
                <li className="breadcrumb-item breadcrumb-home">
                  <Link href="/workspace" className="breadcrumb-link">
                    {workspace?.name ?? "Không gian làm việc"}
                  </Link>
                </li>
                <li className="breadcrumb-separator breadcrumb-hide-mobile" aria-hidden="true">
                  <ChevronRight size={13} className="text-slate-400" />
                </li>
                <li className="breadcrumb-item breadcrumb-hide-mobile">
                  <span className="breadcrumb-team">{team}</span>
                </li>
                <li className="breadcrumb-separator" aria-hidden="true">
                  <ChevronRight size={13} className="text-slate-400" />
                </li>
                <li className="breadcrumb-item breadcrumb-current" aria-current="page">
                  <span className="breadcrumb-current-text">{screen}</span>
                </li>
              </ol>
            </nav>
          </div>

          <div className="topbar-tools">
            <form onSubmit={handleSearchSubmit} className="topbar-search" role="search">
              <Search size={15} className="topbar-search-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                className="topbar-search-input"
                placeholder="Mở nhanh theo mã công việc"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Mở công việc theo mã"
                title="Nhập mã công việc để mở nhanh chi tiết công việc"
              />
              <kbd className="topbar-search-kbd">Ctrl+K</kbd>
            </form>

            <Link href="/workspaces" className="topbar-ws-switch" title="Chuyển đổi không gian làm việc">
              <ArrowLeftRight size={14} />
              <span className="ws-switch-label">Đổi Workspace</span>
            </Link>

            <ThemeToggle />
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="page-content">{children}</main>
      </div>
    </div>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  );
}

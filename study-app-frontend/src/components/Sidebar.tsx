import { ChatIcon, CodeIcon, DashboardIcon, FolderIcon, MenuIcon, SettingsIcon, ShieldIcon, SproutIcon } from "../icons";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "../icons";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "../lib/useSettings";
import { useMobileShell } from "../lib/useMobileShell";
import { getStoredUser, isGuestSession, scopeKey } from "../lib/api";
import { OnboardingTour } from "./OnboardingTour";
import { AgeGateModal } from "./AgeGateModal";
import { MobileDock, isImmersiveRoute, isTowerDefenseRoute } from "./MobileDock";

const ADMIN_EMAILS = ["jamesinah34@gmail.com", "jamesinah883@gmail.com"];

const sidebarStorageKey = "nosey_sidebar_collapsed";

const BASE_NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: DashboardIcon, beta: false, guestHidden: false, tourId: undefined },
  { to: "/folders", label: "Folders", icon: FolderIcon, beta: false, guestHidden: false, tourId: "tour-nav-folders" },
  { to: "/flashcards", label: "Learning Modes", icon: SproutIcon, beta: false, guestHidden: false, tourId: undefined },
  { to: "/leetcode", label: "KojoCode", icon: CodeIcon, beta: true, guestHidden: true, tourId: undefined },
  { to: "/kojo/chat", label: "Chat", icon: ChatIcon, beta: false, guestHidden: true, tourId: "tour-nav-kojo" },
  { to: "/settings", label: "Settings", icon: SettingsIcon, beta: false, guestHidden: false, tourId: undefined },
];

export function Sidebar() {
  const location = useLocation();
  const { betaMode } = useSettings();
  const guest = isGuestSession();
  const currentUser = getStoredUser();
  const isAdmin = !!currentUser?.email && ADMIN_EMAILS.includes(currentUser.email.toLowerCase());
  const adminItem = { to: "/admin", label: "Admin", icon: ShieldIcon, beta: false, guestHidden: true, tourId: undefined };
  const kojoEnabled = currentUser?.kojo_enabled !== false;
  const visibleBaseItems = BASE_NAV_ITEMS.filter((item) =>
    (!item.beta || betaMode) &&
    (!item.guestHidden || !guest) &&
    (item.to !== "/kojo/chat" || kojoEnabled)
  );
  const showAdmin = isAdmin && !guest;
  // The sidebar has room to list everything; the dock does not.
  const navItems = [...visibleBaseItems, ...(showAdmin ? [adminItem] : [])];
  const dockItems = visibleBaseItems;
  const isMobileShell = useMobileShell();
  const [isNavHidden, setIsNavHidden] = useState(false);
  const towerDefense = isTowerDefenseRoute(location.pathname);
  const isFullscreen = !isMobileShell && (towerDefense || location.pathname.startsWith("/pattern-trails"));
  const shellClass = isMobileShell ? "shell shell--mobile" : isFullscreen ? "shell shell--full" : "shell";
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(scopeKey(sidebarStorageKey)) === "true";
  });
  const lastScrollY = useRef(0);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Close drawer on route change (desktop drawer only; mobile has no drawer)
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    localStorage.setItem(scopeKey(sidebarStorageKey), String(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  // Close drawer on Escape key
  useEffect(() => {
    if (isMobileShell) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDrawerOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [isMobileShell]);

  // Lock body scroll while mobile drawer is open
  useEffect(() => {
    if (isMobileShell) return;
    document.body.style.overflow = isDrawerOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isDrawerOpen, isMobileShell]);

  useEffect(() => {
    if (isMobileShell) return;
    const handleScroll = () => {
      // On desktop the sidebar is a sticky left column, never hide it.
      if (window.innerWidth > 1100) {
        setIsNavHidden(false);
        return;
      }

      const currentScrollY = window.scrollY;
      const isScrollingDown = currentScrollY > lastScrollY.current;

      setIsNavHidden(isScrollingDown && currentScrollY > 100);
      lastScrollY.current = currentScrollY;

      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);

      scrollTimeoutRef.current = setTimeout(() => {
        setIsNavHidden(false);
      }, 1500);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, [isMobileShell]);

  // One tree for both shells. Returning a different root per breakpoint
  // remounted <Outlet />, so resizing across 760px (or rotating a tablet)
  // re-ran every page's data load and flashed its loading state.
  return (
    <div
      className={`${shellClass}${towerDefense ? " shell--tower-defense" : ""}`}
      data-sidebar-collapsed={isMobileShell ? undefined : isSidebarCollapsed}
    >
      {isMobileShell || isFullscreen ? null : (
        <>
          {/* Mobile top bar , shown only on phones (<760px) */}
          <div className="mobile-topbar">
            <Link className="brand-lockup brand-link" to="/dashboard" aria-label="Go to dashboard">
              <span className="brand-mark brand-mark--art" role="img" aria-label="Nosey" />
              <strong>Nosey</strong>
            </Link>
            <button
              className="hamburger-btn"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="Open navigation"
              aria-expanded={isDrawerOpen}
            >
              <MenuIcon size={22} />
            </button>
          </div>

          {/* Backdrop overlay , closes drawer on tap */}
          <div
            className="sidebar-backdrop"
            data-visible={isDrawerOpen}
            onClick={() => setIsDrawerOpen(false)}
            aria-hidden="true"
          />

          <aside
            className="sidebar"
            aria-label="Primary navigation"
            data-hidden={isNavHidden}
            data-open={isDrawerOpen}
            data-collapsed={isSidebarCollapsed}
          >
            {/* sidebar-header wraps brand controls; close is hidden on desktop */}
            <div className="sidebar-header">
              <Link className="brand-lockup brand-link" to="/dashboard" aria-label="Go to dashboard" title="Go to dashboard">
                <span className="brand-mark brand-mark--art" role="img" aria-label="Nosey" />
                <div className="brand-copy">
                  <strong>Nosey</strong>
                  <span>Study workspace</span>
                </div>
              </Link>
              <button
                className="sidebar-collapse-btn"
                onClick={() => setIsSidebarCollapsed((current) => !current)}
                aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-pressed={isSidebarCollapsed}
                title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {isSidebarCollapsed ? <ChevronRightIcon size={18} /> : <ChevronLeftIcon size={18} />}
              </button>
              <button
                className="drawer-close-btn"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="Close navigation"
              >
                <CloseIcon size={20} />
              </button>
            </div>

            <nav className="sidebar-nav">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    id={item.tourId}
                    className="nav-link"
                    to={item.to}
                    aria-label={item.label}
                    title={isSidebarCollapsed ? item.label : undefined}
                  >
                    <Icon size={22} />
                    <span className="nav-label">{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </aside>
        </>
      )}

      <main className="shell-main">
        <AgeGateModal />
        <OnboardingTour />
        <Outlet />
      </main>
      {isMobileShell && !isImmersiveRoute(location.pathname) ? <MobileDock items={dockItems} /> : null}
    </div>
  );
}

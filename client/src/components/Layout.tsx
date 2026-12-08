import { FolderSimple, GearSix, Plus, ShieldCheck } from '@phosphor-icons/react';
import { Link, useLocation } from 'react-router-dom';

export function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();

  const navClass = (active: boolean) =>
    `pressable inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium ${
      active
        ? 'bg-[#141413] text-[#F7F6F3]'
        : 'text-[#6B6A66] hover:bg-[#EFECE6] hover:text-[#141413]'
    }`;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F7F6F3] text-[#141413]">
      <header className="sticky top-0 z-30 border-b border-[#E8E6E1] bg-[#F7F6F3]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/" className="group flex items-center gap-2.5 text-[#141413]">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#141413] text-[#F7F6F3]">
                <ShieldCheck size={18} weight="duotone" />
              </div>
              <div className="leading-none">
                <div className="text-[14px] font-semibold tracking-[-0.02em]">Web Auditor</div>
                <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-[#5C5B57]">
                  QA · Security · Code
                </div>
              </div>
            </Link>

            <nav className="hidden sm:flex items-center gap-1">
              <Link to="/" className={navClass(pathname === '/' || pathname.startsWith('/projects'))}>
                <FolderSimple size={15} weight="duotone" />
                Workspace
              </Link>
              <Link to="/settings" className={navClass(pathname === '/settings')}>
                <GearSix size={15} weight="duotone" />
                Pengaturan &amp; AI
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/settings"
              className="sm:hidden pressable inline-flex items-center justify-center rounded-md border border-[#E8E6E1] bg-white p-2 text-[#6B6A66] hover:text-[#141413]"
              aria-label="Pengaturan"
            >
              <GearSix size={16} weight="duotone" />
            </Link>
            <Link
              to="/audit/new"
              className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-3.5 py-2 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
            >
              <Plus size={14} weight="bold" />
              Audit Baru
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>

      <footer className="border-t border-[#E8E6E1] bg-[#FBFBFA] py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-[11px] text-[#5C5B57] sm:px-6">
          <span className="font-mono">
            Web Auditor · Made by <strong className="font-semibold text-[#141413]">Aksan Zulkarnain</strong>
          </span>
          <span className="font-mono">Playwright · axe-core · Test Suite · DB Audit · Gemini AI</span>
        </div>
      </footer>
    </div>
  );
}

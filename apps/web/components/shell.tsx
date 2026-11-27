"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Brain,
  Building2,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileText,
  FlaskConical,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Server,
  Settings,
  Sparkles,
  UtensilsCrossed,
  WashingMachine,
  Wrench,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { roleLabel } from "@/lib/types";
import { Spinner, cx } from "@/components/ui";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** 不填表示所有角色可见；填写后仅对应角色可见 */
  roles?: Array<"student" | "teacher" | "admin">;
};

const navItems: NavItem[] = [
  { href: "/", label: "工作概览", icon: LayoutDashboard },
  { href: "/chat", label: "智能助手", icon: Sparkles },
  { href: "/analytics", label: "运营分析", icon: BarChart3 },
  { href: "/papers", label: "论文查重", icon: FileText },
  { href: "/notices", label: "通知中心", icon: Bell },
  { href: "/schedule", label: "我的课表", icon: CalendarDays },
  { href: "/enrollments", label: "选课管理", icon: BookMarked, roles: ["student"] },
  { href: "/exams", label: "考试中心", icon: ClipboardList },
  { href: "/venues", label: "场地预约", icon: Building2 },
  { href: "/laundry", label: "洗衣房", icon: WashingMachine },
  { href: "/food", label: "校内点餐", icon: UtensilsCrossed },
  { href: "/card", label: "校园卡", icon: CreditCard },
  { href: "/grades", label: "成绩查询", icon: GraduationCap },
  { href: "/warnings", label: "学业预警", icon: AlertTriangle },
  { href: "/leaves", label: "请假审批", icon: ClipboardCheck },
  { href: "/repairs", label: "报修工单", icon: Wrench },
  { href: "/knowledge", label: "校园知识库", icon: BookOpen },
  { href: "/memory", label: "长期记忆", icon: Brain },
  { href: "/runs", label: "执行记录", icon: Activity },
  { href: "/eval", label: "评测中心", icon: FlaskConical, roles: ["admin"] },
  { href: "/system", label: "系统状态", icon: Server, roles: ["admin"] },
  { href: "/settings", label: "模型与工具", icon: Settings, roles: ["admin"] },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  const visibleNav = navItems.filter((item) => !item.roles || item.roles.includes(user.role));
  const current = visibleNav.find((item) => isActive(pathname, item.href));
  const initials = user.name.slice(0, 1);

  return (
    <div className="min-h-screen bg-paper">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col bg-[#14231e] md:flex">
        <div className="flex items-center gap-2.5 border-b border-white/10 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-white/20 text-white">
            <GraduationCap className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-[15px] leading-tight tracking-[0.08em] text-white">智校助手</p>
            <p className="mt-0.5 text-[10px] text-slate-500">智慧校园智能体</p>
          </div>
        </div>

        <p className="px-5 pb-1.5 pt-4 text-[11px] text-slate-500">工作台</p>
        <nav className="flex-1 space-y-px overflow-y-auto px-2.5 pb-4">
          {visibleNav.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cx(
                  "flex items-center gap-2.5 border-l-2 py-2 pl-[9px] pr-2.5 text-[13px] transition",
                  active
                    ? "border-amber-500 bg-white/[0.07] font-medium text-white"
                    : "border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
                )}
              >
                <Icon className={cx("h-4 w-4 shrink-0", active ? "text-amber-400" : "text-[#7f9fb2]")} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5 rounded-sm px-1.5 py-1.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-white/15 text-xs font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-200">{user.name}</p>
              <p className="truncate text-[10px] text-slate-500">
                {roleLabel[user.role]}
                {user.className ? ` · ${user.className}` : ""}
              </p>
            </div>
            <button
              onClick={() => void logout()}
              className="rounded-sm p-1.5 text-slate-500 transition hover:bg-white/5 hover:text-slate-300"
              title="退出登录"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="md:pl-60">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex h-14 items-center justify-between px-4 md:px-8">
            <div className="flex items-center gap-2 md:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-[#14231e] text-white">
                <GraduationCap className="h-3.5 w-3.5" />
              </div>
              <span className="font-display text-[14px] tracking-[0.06em] text-slate-900">智校助手</span>
            </div>

            <div className="hidden items-baseline gap-3 md:flex">
              <span className="font-display text-[15px] tracking-[0.02em] text-slate-900">{current?.label ?? "工作台"}</span>
              <span className="text-[11px] text-slate-400">
                {new Intl.DateTimeFormat("zh-CN", { dateStyle: "full" }).format(new Date())}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-medium text-slate-700">{user.name}</p>
                <p className="text-[10px] text-slate-400">{roleLabel[user.role]}</p>
              </div>
              <div className="flex h-7 w-7 items-center justify-center rounded-sm border border-slate-300 text-xs font-semibold text-slate-700 md:hidden">
                {initials}
              </div>
            </div>
          </div>

          <div className="scrollbar-none flex gap-1.5 overflow-x-auto border-t border-slate-100 px-3 py-2 md:hidden">
            {visibleNav.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cx(
                    "flex shrink-0 items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-[11px] transition",
                    active
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

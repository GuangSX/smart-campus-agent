"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpenCheck, CalendarCheck, GraduationCap, LockKeyhole, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button, fieldClass, labelClass } from "@/components/ui";

const demoAccounts = [
  { role: "学生", name: "王小明", username: "student", password: "student123", hint: "查课表、成绩、请假、报修" },
  { role: "教师", name: "李静", username: "teacher", password: "teacher123", hint: "审批本课程请假、查看成绩" },
  { role: "管理员", name: "张明", username: "admin", password: "admin123", hint: "知识库、工具启停、全校数据" },
];

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, refresh } = useAuth();
  const [username, setUsername] = useState("student");
  const [password, setPassword] = useState("student123");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      await refresh();
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[#14231e] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-sm border border-white/25">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-[16px] tracking-[0.1em]">智校助手</p>
              <p className="mt-0.5 text-[11px] text-slate-500">智慧校园智能体 · 教务处与后勤统一入口</p>
            </div>
          </div>

          <h1 className="mt-20 max-w-[15ch] font-display text-[40px] leading-[1.3] tracking-[0.02em]">
            校园里的事，
            <br />
            在这里一次办完
          </h1>
          <p className="mt-6 max-w-[42ch] text-[13px] leading-[1.9] text-slate-400">
            查课表、看成绩、问制度、办请假、报修设施、预约洗衣、点一份午饭。每一次执行都留下可复核的记录。
          </p>

          <div className="mt-10 max-w-md divide-y divide-white/10 border-y border-white/10">
            {[
              { icon: Sparkles, title: "自然语言办事", desc: "多轮对话 + 工具调用" },
              { icon: ShieldCheck, title: "角色数据隔离", desc: "学生 / 教师 / 管理员" },
              { icon: CalendarCheck, title: "课表成绩联动", desc: "真实数据库查询" },
              { icon: BookOpenCheck, title: "制度有据可查", desc: "知识库带版本来源" },
            ].map((item) => (
              <div key={item.title} className="flex items-center gap-3 py-3">
                <item.icon className="h-4 w-4 shrink-0 text-amber-400" />
                <p className="text-[13px] text-slate-200">{item.title}</p>
                <p className="ml-auto text-[11px] text-slate-500">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-[11px] leading-relaxed text-slate-600">
          演示数据均为模拟数据 · 智能体执行记录仅用于教学与产品验证
        </p>
      </div>

      <div className="flex items-center justify-center bg-white px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-[#14231e] text-white">
                <GraduationCap className="h-4 w-4" />
              </div>
              <span className="font-display text-[15px] tracking-[0.08em] text-slate-900">智校助手</span>
            </div>
          </div>

          <h2 className="font-display text-[26px] leading-tight tracking-[0.02em] text-slate-900">欢迎回来</h2>
          <p className="mt-2 border-b border-slate-200 pb-4 text-[13px] text-slate-500">
            登录智慧校园工作台，开始处理校园事务。
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className={labelClass}>账号</label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className={`${fieldClass} pl-9`}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="请输入账号"
                  autoComplete="username"
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>密码</label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  className={`${fieldClass} pl-9`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="请输入密码"
                  autoComplete="current-password"
                />
              </div>
            </div>

            {error ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {error}
              </div>
            ) : null}

            <Button type="submit" loading={submitting} className="w-full">
              登录
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-8">
            <p className="mb-1 text-[11px] text-slate-400">演示账号，点击填入</p>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {demoAccounts.map((account) => (
                <button
                  key={account.username}
                  type="button"
                  onClick={() => {
                    setUsername(account.username);
                    setPassword(account.password);
                    setError("");
                  }}
                  className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left transition hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-700">
                      {account.role} · {account.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-400">{account.hint}</p>
                  </div>
                  <code className="shrink-0 rounded-sm border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500">
                    {account.username}
                  </code>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

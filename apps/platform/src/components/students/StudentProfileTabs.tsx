import { useState } from "react";
import { Award, BookOpen, CheckCircle2, Clock, Receipt, Share2, Sparkles } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import type { ApiStudentDetail } from "@/api/students";
import { formatJoined } from "@/hooks/useStudents";

interface StudentProfileTabsProps {
  detail: ApiStudentDetail;
  defaultTab?: string;
}

const tabClass =
  "h-11 rounded-none border-b-2 border-transparent px-4 font-medium data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary";

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
        {icon}
      </span>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="max-w-sm text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

/** Profile tabs — every value comes from GET /api/students/{id}. */
export function StudentProfileTabs({ detail, defaultTab = "overview" }: StudentProfileTabsProps) {
  const [activeTab, setActiveTab] = useState(defaultTab);
  const { student, summary, enrollments, orders, activity, loyalty, referral } = detail;
  const redeemed = Math.max(0, loyalty.lifetimePoints - loyalty.points);

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
      {/* Scrollable Tabs Bar on Mobile */}
      <div className="overflow-x-auto scrollbar-slim border-b border-border">
        <TabsList className="h-11 bg-transparent p-0 gap-2 border-b-0">
          <TabsTrigger value="overview" className={tabClass}>
            Overview
          </TabsTrigger>
          <TabsTrigger value="courses" className={tabClass}>
            Courses ({enrollments.length})
          </TabsTrigger>
          <TabsTrigger value="orders" className={tabClass}>
            Orders ({orders.length})
          </TabsTrigger>
          <TabsTrigger value="activity" className={tabClass}>
            Activity
          </TabsTrigger>
          <TabsTrigger value="referrals" className={tabClass}>
            Referrals
          </TabsTrigger>
          <TabsTrigger value="loyalty" className={tabClass}>
            Loyalty
          </TabsTrigger>
        </TabsList>
      </div>

      {/* 1. OVERVIEW */}
      <TabsContent value="overview" className="space-y-6 m-0">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Total Courses</span>
              <BookOpen className="size-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">{summary.enrolled}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {student.groupName ?? "No group"}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Active Courses</span>
              <Clock className="size-4 text-info" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">{summary.active}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Staff-recorded progress {summary.overallProgress}% (not LMS)
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Completed Courses</span>
              <CheckCircle2 className="size-4 text-success" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">{summary.completed}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {summary.certificates} {summary.certificates === 1 ? "certificate" : "certificates"}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Total Orders</span>
              <Receipt className="size-4 text-foreground" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">{orders.length}</p>
            <p className="mt-1 text-[11px] text-muted-foreground font-medium text-foreground">
              <CurrencyDisplay amount={summary.totalSpend} />
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Loyalty Points</span>
              <Sparkles className="size-4 text-warning" />
            </div>
            <p className="mt-2 text-2xl font-bold text-primary">{loyalty.points}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Available balance</p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Recent Orders */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Recent Orders</h3>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveTab("orders")}
                className="h-8 text-xs text-primary"
              >
                View all
              </Button>
            </div>
            {orders.length === 0 ? (
              <p className="text-xs text-muted-foreground">No orders yet.</p>
            ) : (
              <div className="space-y-3">
                {orders.slice(0, 3).map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 hover:bg-surface/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {order.id}
                        </span>
                        <StatusBadge status={order.status} />
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {order.courseId ?? "—"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-foreground">
                        <CurrencyDisplay amount={order.amount} />
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatJoined(order.date)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Activity */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Recent Activity</h3>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveTab("activity")}
                className="h-8 text-xs text-primary"
              >
                View all
              </Button>
            </div>
            {activity.length === 0 ? (
              <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
            ) : (
              <div className="relative pl-5 space-y-4 border-l border-border/80 ml-2 text-xs">
                {activity.slice(0, 4).map((act) => (
                  <div key={act.id} className="relative">
                    <span className="absolute -left-[25px] top-1 size-2 rounded-full bg-primary ring-4 ring-card" />
                    <p className="font-medium text-foreground">{act.text}</p>
                    <p className="text-muted-foreground/80 text-[10px] mt-1 font-mono">
                      {formatJoined(act.at)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </TabsContent>

      {/* 2. COURSES */}
      <TabsContent value="courses" className="space-y-4 m-0">
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {enrollments.length === 0 ? (
            <Empty
              icon={<BookOpen className="size-5" />}
              title="No courses yet"
              text="This student isn't enrolled in any courses."
            />
          ) : (
            <div className="overflow-x-auto scrollbar-slim">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3.5">Course</th>
                    <th className="px-4 py-3.5">Enrollment Date</th>
                    <th className="px-4 py-3.5 w-48">Staff-recorded progress</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Completion Date</th>
                    <th className="px-4 py-3.5 text-right">Certificate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {enrollments.map((enr) => (
                    <tr key={enr.id} className="hover:bg-surface/50 transition-colors">
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-foreground">{enr.courseTitle}</p>
                        <span className="text-xs text-muted-foreground">
                          {enr.id}
                          {enr.intakeLabel ? ` · ${enr.intakeLabel}` : ""}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatJoined(enr.enrolledAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Modules</span>
                            <span className="font-semibold text-foreground">{enr.progress}%</span>
                          </div>
                          <Progress value={enr.progress} className="h-1.5" />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={enr.status} />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {enr.completedAt ? formatJoined(enr.completedAt) : "In Progress"}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted-foreground">
                        {enr.certificateCode ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </TabsContent>

      {/* 3. ORDERS */}
      <TabsContent value="orders" className="space-y-4 m-0">
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {orders.length === 0 ? (
            <Empty
              icon={<Receipt className="size-5" />}
              title="No orders yet"
              text="Course purchases by this student will appear here."
            />
          ) : (
            <div className="overflow-x-auto scrollbar-slim">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3.5">Order ID</th>
                    <th className="px-4 py-3.5">Course</th>
                    <th className="px-4 py-3.5">Amount</th>
                    <th className="px-4 py-3.5">Payment Status</th>
                    <th className="px-4 py-3.5">Order Date</th>
                    <th className="px-4 py-3.5">Payment Method</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-surface/50 transition-colors">
                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-foreground">
                        {order.id}
                      </td>
                      <td className="px-4 py-3.5 font-medium">{order.courseId ?? "—"}</td>
                      <td className="px-4 py-3.5 font-semibold text-foreground">
                        <CurrencyDisplay amount={order.amount} />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatJoined(order.date)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground">
                        {order.method ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </TabsContent>

      {/* 4. ACTIVITY */}
      <TabsContent value="activity" className="space-y-4 m-0">
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <h3 className="text-sm font-semibold text-foreground">Complete Student Timeline</h3>
          {activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
          ) : (
            <div className="relative pl-6 space-y-6 border-l-2 border-border/80 ml-3">
              {activity.map((act) => (
                <div key={act.id} className="relative group">
                  <span className="absolute -left-[31px] top-1 grid size-5 place-items-center rounded-full bg-primary-soft text-primary ring-4 ring-card">
                    <span className="size-2 rounded-full bg-primary" />
                  </span>
                  <div className="rounded-xl border border-border bg-surface/30 p-4 space-y-1 group-hover:border-primary/40 transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{act.text}</p>
                      <span className="font-mono text-xs text-muted-foreground">
                        {new Date(act.at).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground capitalize">{act.kind}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </TabsContent>

      {/* 5. REFERRALS */}
      <TabsContent value="referrals" className="space-y-6 m-0">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Registration Source</p>
            <p className="mt-2 text-2xl font-bold text-foreground">{student.source}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">How this student joined</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Referred By</p>
            <p className="mt-2 text-lg font-bold text-foreground">
              {referral ? referral.affiliate : "—"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {referral ? `Affiliate code ${referral.code}` : "No affiliate referral recorded"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Student Type</p>
            <p className="mt-2 text-2xl font-bold text-foreground capitalize">
              {student.studentType}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">Individual or corporate</p>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <Empty
            icon={<Share2 className="size-5" />}
            title="No referred students"
            text="Students who join with this learner's referral will appear here."
          />
        </div>
      </TabsContent>

      {/* 6. LOYALTY */}
      <TabsContent value="loyalty" className="space-y-6 m-0">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Current Points</p>
            <p className="mt-2 text-2xl font-bold text-primary">{loyalty.points}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Redeemable balance</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Points Earned</p>
            <p className="mt-2 text-2xl font-bold text-success">{loyalty.lifetimePoints}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Lifetime earned</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Points Redeemed</p>
            <p className="mt-2 text-2xl font-bold text-warning-foreground">{redeemed}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Used for rewards</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs font-medium text-muted-foreground">Tier</p>
            <p className="mt-2 text-2xl font-bold text-foreground">{loyalty.tier ?? "—"}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Loyalty membership</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <div className="p-4 border-b border-border">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Points Transaction Ledger
            </h4>
          </div>
          {loyalty.history.length === 0 ? (
            <Empty
              icon={<Award className="size-5" />}
              title="No points yet"
              text="Points earned and redeemed by this student will appear here."
            />
          ) : (
            <div className="overflow-x-auto scrollbar-slim">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3.5">Transaction ID</th>
                    <th className="px-4 py-3.5">Description</th>
                    <th className="px-4 py-3.5">Points</th>
                    <th className="px-4 py-3.5">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {loyalty.history.map((tx) => (
                    <tr key={tx.id} className="hover:bg-surface/50 transition-colors">
                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-muted-foreground">
                        {tx.id}
                      </td>
                      <td className="px-4 py-3.5 text-foreground font-medium">{tx.description}</td>
                      <td
                        className={`px-4 py-3.5 font-bold ${
                          tx.points > 0 ? "text-success" : "text-destructive"
                        }`}
                      >
                        {tx.points > 0 ? `+${tx.points}` : tx.points}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatJoined(tx.date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}

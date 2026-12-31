"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type AdminTab = "overview" | "invitations" | "tenants" | "security" | "settings";

interface OverviewStats {
  total_tenants: number;
  registered_businesses: number;
  active_tenants: number;
  suspended_tenants: number;
  pending_invitations: number;
  pending_requests: number;
}

interface InvitationRecord {
  id: string;
  email: string;
  business_name: string;
  owner_name: string;
  status: string;
  expires_at: string;
  created_at: string | null;
  created_by: string;
}

interface InvitationRequestRecord {
  id: string;
  invitation_id: string;
  requester_email: string;
  status: string;
  created_at: string | null;
}

interface TenantRecord {
  id: string;
  slug: string;
  name: string;
  status: string;
  schema_revision: string | null;
  provisioning_attempts: number;
  owner_email: string | null;
  created_at: string | null;
}

interface AuditEventRecord {
  id: string;
  event_type: string;
  actor_email: string;
  target_type: string;
  target_id: string;
  created_at: string | null;
}

export default function PlatformAdminPage() {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [recentInvitations, setRecentInvitations] = useState<InvitationRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [requests, setRequests] = useState<InvitationRequestRecord[]>([]);
  const [tenants, setTenants] = useState<TenantRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);

  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, invRes, reqRes, tenRes, audRes] = await Promise.all([
        fetch("/api/platform/overview", { credentials: "include" }),
        fetch(
          `/api/platform/invitations?status=${encodeURIComponent(statusFilter)}&search=${encodeURIComponent(searchQuery)}`,
          { credentials: "include" }
        ),
        fetch("/api/platform/invitation-requests", { credentials: "include" }),
        fetch("/api/platform/tenants", { credentials: "include" }),
        fetch("/api/platform/audit-events", { credentials: "include" }),
      ]);

      if (ovRes.status === 401 || ovRes.status === 403) {
        throw new Error("Platform administrator authorization is required.");
      }
      if (!ovRes.ok) throw new Error("Failed to load platform overview.");

      const ovData = await ovRes.json();
      setStats(ovData.stats);
      setRecentInvitations(ovData.recent_invitations || []);
      if (invRes.ok) setInvitations((await invRes.json()).invitations || []);
      if (reqRes.ok) setRequests((await reqRes.json()).requests || []);
      if (tenRes.ok) setTenants((await tenRes.json()).tenants || []);
      if (audRes.ok) setAuditEvents((await audRes.json()).events || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateInvitation(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setNotice(null);
    setCreatedInviteUrl(null);
    try {
      const res = await fetch("/api/platform/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          business_name: businessName,
          owner_name: ownerName,
          email,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || "Failed to create invitation.");
      setCreatedInviteUrl(body.invite_url || null);
      setBusinessName("");
      setOwnerName("");
      setEmail("");
      setNotice("Invitation created and queued for delivery.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create invitation.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(id: string) {
    if (!window.confirm("Revoke this pending invitation?")) return;
    const res = await fetch(`/api/platform/invitations/${id}/revoke`, {
      method: "POST",
      credentials: "include",
    });
    if (res.ok) {
      setNotice("Invitation revoked.");
      await loadData();
    }
  }

  async function handleTenantAction(id: string, action: "suspend" | "reactivate") {
    if (!window.confirm(`Are you sure you want to ${action} this tenant?`)) return;
    const res = await fetch(`/api/platform/tenants/${id}/${action}`, {
      method: "POST",
      credentials: "include",
    });
    if (res.ok) {
      setNotice(`Tenant ${action}ed.`);
      await loadData();
    }
  }

  async function handleRequestAction(id: string, action: "approve" | "reject") {
    const res = await fetch(`/api/platform/invitation-requests/${id}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: action === "reject" ? JSON.stringify({ reason: "Rejected by administrator" }) : undefined,
    });
    if (res.ok) {
      setNotice(`Request ${action}d.`);
      await loadData();
    }
  }

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--accent)]">
              B
            </span>
            <div>
              <h1 className="text-sm font-semibold tracking-[0.2em]">
                BIZFLOW PLATFORM ADMIN
              </h1>
              <p className="text-xs text-[var(--muted)]">
                Multi-tenant provisioning &amp; invitation control
              </p>
            </div>
          </div>
          <Link
            href="/login"
            className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--surface)]"
          >
            Workspace Sign In
          </Link>
        </header>

        <nav className="mt-6 flex flex-wrap gap-2 border-b border-[var(--border)] pb-4">
          {(
            [
              ["overview", "Overview"],
              ["invitations", "Invitations"],
              ["tenants", "Customers / Tenants"],
              ["security", "Security & Activity"],
              ["settings", "Platform Settings"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                tab === key
                  ? "bg-[var(--foreground)] text-[var(--background)]"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {error && (
          <div className="mt-6 rounded-lg border border-[#7b433d] bg-[#281a18] px-4 py-3 text-sm text-[#f0b5aa]">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-6 rounded-lg border border-[#2c5e43] bg-[#12241a] px-4 py-3 text-sm text-[#8fe0b3]">
            {notice}
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-[var(--muted)]">
            Loading platform data…
          </div>
        ) : (
          <div className="mt-6 space-y-8">
            {tab === "overview" && stats && (
              <>
                <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    ["Total Tenants", stats.total_tenants],
                    ["Registered Businesses", stats.registered_businesses],
                    ["Pending Invitations", stats.pending_invitations],
                    ["Active Tenants", stats.active_tenants],
                    ["Suspended Tenants", stats.suspended_tenants],
                  ].map(([label, val]) => (
                    <div
                      key={String(label)}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
                    >
                      <p className="text-xs text-[var(--muted)]">{label}</p>
                      <p className="mt-2 text-2xl font-semibold">{val}</p>
                    </div>
                  ))}
                </section>

                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <h2 className="text-sm font-semibold">Recent Invitations</h2>
                  {recentInvitations.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      No invitations created yet.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[var(--border)] text-xs text-[var(--muted)]">
                          <tr>
                            <th className="py-2 pr-4">Business</th>
                            <th className="py-2 pr-4">Email</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2">Expires</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentInvitations.map((inv) => (
                            <tr key={inv.id} className="border-b border-[var(--border)]/50">
                              <td className="py-2.5 pr-4">{inv.business_name}</td>
                              <td className="py-2.5 pr-4 text-[var(--muted)]">{inv.email}</td>
                              <td className="py-2.5 pr-4 capitalize">{inv.status}</td>
                              <td className="py-2.5 text-xs text-[var(--muted)]">
                                {new Date(inv.expires_at).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}

            {tab === "invitations" && (
              <div className="space-y-6">
                <form
                  onSubmit={handleCreateInvitation}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                >
                  <h2 className="text-sm font-semibold">Create Customer Invitation (48h)</h2>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <input
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Business name"
                      className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm"
                    />
                    <input
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Owner full name"
                      className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm"
                    />
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Owner Google email"
                      className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-4 rounded-lg bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-[var(--background)]"
                  >
                    {submitting ? "Sending…" : "Create & Send Invitation"}
                  </button>
                  {createdInviteUrl && (
                    <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-xs">
                      One-time invitation link:{" "}
                      <span className="select-all text-[var(--accent)]">
                        {createdInviteUrl}
                      </span>
                    </div>
                  )}
                </form>

                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold">All Invitations</h2>
                    <div className="flex gap-2">
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search business or email"
                        className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs"
                      />
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs"
                      >
                        <option value="all">All</option>
                        <option value="pending">Pending</option>
                        <option value="accepted">Accepted</option>
                        <option value="expired">Expired</option>
                        <option value="revoked">Revoked</option>
                      </select>
                    </div>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--border)] text-xs text-[var(--muted)]">
                        <tr>
                          <th className="py-2 pr-4">Business</th>
                          <th className="py-2 pr-4">Owner</th>
                          <th className="py-2 pr-4">Email</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invitations.map((inv) => (
                          <tr key={inv.id} className="border-b border-[var(--border)]/50">
                            <td className="py-2.5 pr-4">{inv.business_name}</td>
                            <td className="py-2.5 pr-4">{inv.owner_name}</td>
                            <td className="py-2.5 pr-4 text-[var(--muted)]">{inv.email}</td>
                            <td className="py-2.5 pr-4 capitalize">{inv.status}</td>
                            <td className="py-2.5">
                              {inv.status === "pending" && (
                                <button
                                  type="button"
                                  onClick={() => handleRevoke(inv.id)}
                                  className="text-xs text-[#f0b5aa] hover:underline"
                                >
                                  Revoke
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <h2 className="text-sm font-semibold">Replacement Requests</h2>
                  {requests.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--muted)]">No replacement requests.</p>
                  ) : (
                    <div className="mt-4 space-y-2">
                      {requests.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--background)] px-4 py-2.5 text-sm"
                        >
                          <span>
                            {r.requester_email} — <span className="capitalize">{r.status}</span>
                          </span>
                          {r.status === "pending" && (
                            <div className="flex gap-3 text-xs">
                              <button
                                type="button"
                                onClick={() => handleRequestAction(r.id, "approve")}
                                className="text-[var(--accent)] hover:underline"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestAction(r.id, "reject")}
                                className="text-[#f0b5aa] hover:underline"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {tab === "tenants" && (
              <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <h2 className="text-sm font-semibold">Registered Customers / Tenants</h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--border)] text-xs text-[var(--muted)]">
                      <tr>
                        <th className="py-2 pr-4">Business</th>
                        <th className="py-2 pr-4">Owner Email</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Schema</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tenants.map((t) => (
                        <tr key={t.id} className="border-b border-[var(--border)]/50">
                          <td className="py-2.5 pr-4">{t.name}</td>
                          <td className="py-2.5 pr-4 text-[var(--muted)]">{t.owner_email || "—"}</td>
                          <td className="py-2.5 pr-4 capitalize">{t.status}</td>
                          <td className="py-2.5 pr-4 text-xs text-[var(--muted)]">
                            {t.schema_revision || "—"}
                          </td>
                          <td className="py-2.5 text-xs">
                            {t.status === "active" ? (
                              <button
                                type="button"
                                onClick={() => handleTenantAction(t.id, "suspend")}
                                className="text-[#f0b5aa] hover:underline"
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTenantAction(t.id, "reactivate")}
                                className="text-[var(--accent)] hover:underline"
                              >
                                Reactivate
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {tab === "security" && (
              <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <h2 className="text-sm font-semibold">Platform Audit Events</h2>
                <div className="mt-4 space-y-2">
                  {auditEvents.map((e) => (
                    <div
                      key={e.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-4 py-2.5 text-xs"
                    >
                      <span className="font-medium text-[var(--accent)]">{e.event_type}</span>
                      <span className="text-[var(--muted)]">{e.actor_email}</span>
                      <span className="text-[var(--muted)]">
                        {e.created_at ? new Date(e.created_at).toLocaleString() : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {tab === "settings" && (
              <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]">
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Platform Settings
                </h2>
                <p className="mt-2">
                  Invitation validity is fixed at 48 hours. Email delivery,
                  authorized platform administrator emails, and database-per-tenant
                  configuration are managed via backend environment variables.
                </p>
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

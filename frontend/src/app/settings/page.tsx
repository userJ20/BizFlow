"use client";

import { useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api } from "@/lib/api";

type SecurityStatus = {
  app_password_enabled: boolean;
  auto_lock_minutes: number;
  temporarily_locked: boolean;
};

type BackupRecord = {
  id: string;
  filename: string;
  destination_label: string;
  size_bytes: number;
  checksum_sha256: string;
  status: string;
  created_at: string;
  verified_at: string | null;
};

export default function SettingsPage() {
  const [security, setSecurity] = useState<SecurityStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [autoLock, setAutoLock] = useState("5");

  const [backupPassword, setBackupPassword] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");

  async function loadSecuritySettings() {
    try {
      setError("");
      const data = await api.get<SecurityStatus>("/settings/security/status");
      setSecurity(data);
      setAutoLock(String(data.auto_lock_minutes));
    } catch {
      setError("Unable to load security settings.");
    } finally {
      setLoading(false);
    }
  }

  async function loadBackupHistory() {
    try {
      const data = await api.get<{ backups: BackupRecord[] }>(
        "/settings/backup/history"
      );
      setBackups(data.backups);
    } catch {
      // History may be unavailable while BizFlow is locked.
    }
  }

  useEffect(() => {
    void loadSecuritySettings();
    void loadBackupHistory();
  }, []);

  async function handlePasswordSave() {
    setError("");
    setMessage("");

    if (newPassword.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (security?.app_password_enabled && !currentPassword) {
      setError("Enter your current app password.");
      return;
    }

    setSaving(true);

    try {
      if (security?.app_password_enabled) {
        await api.post("/settings/security/password/change", {
          current_password: currentPassword,
          new_password: newPassword,
        });
        setMessage("App password changed successfully.");
      } else {
        await api.post("/settings/security/password/setup", {
          password: newPassword,
        });
        setMessage("App password created and enabled.");
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await loadSecuritySettings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save password."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDisablePassword() {
    setError("");
    setMessage("");

    if (!currentPassword) {
      setError("Enter your current app password.");
      return;
    }

    setSaving(true);

    try {
      await api.post("/settings/security/password/disable", {
        current_password: currentPassword,
      });

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("App password protection disabled.");
      await loadSecuritySettings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to disable protection."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateBackup() {
    setBackupError("");
    setBackupMessage("");

    if (!security?.app_password_enabled) {
      setBackupError("Enable App Password protection before creating backups.");
      return;
    }

    if (!backupPassword) {
      setBackupError("Enter your BizFlow App Password.");
      return;
    }

    setBackupBusy(true);

    try {
      const result = await api.post<{
        message: string;
        backup: BackupRecord;
      }>("/settings/backup/create", {
        password: backupPassword,
      });

      setBackupMessage(
        `Backup created and verified: ${result.backup.filename}`
      );
      setBackupPassword("");
      await loadBackupHistory();
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : "Backup creation failed."
      );
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleAutoLockSave() {
    setError("");
    setMessage("");
    setSaving(true);

    try {
      await api.put("/settings/security/auto-lock", {
        minutes: Number(autoLock),
      });

      setMessage("Auto-lock duration updated.");
      await loadSecuritySettings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update auto-lock."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout>
      <main className="min-h-screen bg-[#090d0a] px-4 py-6 text-[#f3f5f1] sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl space-y-7">
          <header>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#83c99b]">
              BizFlow
            </p>
            <h1 className="mt-2 text-2xl font-semibold">Settings</h1>
            <p className="mt-1 text-sm text-[#89958c]">
              Manage your account security and application preferences.
            </p>
          </header>

          {loading ? (
            <div className="rounded-2xl border border-[#29372d] bg-[#101712] p-5 text-sm text-[#89958c]">
              Loading settings...
            </div>
          ) : (
            <>
              {message && (
                <div className="rounded-xl border border-[#285a3b] bg-[#102319] px-4 py-3 text-sm text-[#83d6a2]">
                  {message}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-300"
                >
                  {error}
                </div>
              )}

              <section className="rounded-2xl border border-[#29372d] bg-[#101712] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">App password</h2>
                    <p className="mt-1 text-sm text-[#89958c]">
                      Add an additional password after Google authentication.
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      security?.app_password_enabled
                        ? "bg-[#173d27] text-[#83d6a2]"
                        : "bg-[#292f2b] text-[#aab4ac]"
                    }`}
                  >
                    {security?.app_password_enabled ? "Enabled" : "Disabled"}
                  </span>
                </div>

                <div className="mt-6 space-y-4">
                  {security?.app_password_enabled && (
                    <div>
                      <label className="mb-2 block text-sm text-[#b7c2b9]">
                        Current password
                      </label>
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full rounded-xl border border-[#29372d] bg-[#090d0a] px-4 py-3 text-sm outline-none focus:border-[#83c99b]"
                        placeholder="Enter current password"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-2 block text-sm text-[#b7c2b9]">
                      {security?.app_password_enabled
                        ? "New password"
                        : "Create password"}
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#29372d] bg-[#090d0a] px-4 py-3 text-sm outline-none focus:border-[#83c99b]"
                      placeholder="Minimum 8 characters"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm text-[#b7c2b9]">
                      Confirm new password
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#29372d] bg-[#090d0a] px-4 py-3 text-sm outline-none focus:border-[#83c99b]"
                      placeholder="Re-enter new password"
                    />
                  </div>

                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handlePasswordSave}
                      className="rounded-xl bg-[#83c99b] px-5 py-3 text-sm font-semibold text-[#09110b] transition hover:bg-[#a0e0b4] disabled:opacity-50"
                    >
                      {saving
                        ? "Saving..."
                        : security?.app_password_enabled
                          ? "Change password"
                          : "Enable password"}
                    </button>

                    {security?.app_password_enabled && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleDisablePassword}
                        className="rounded-xl border border-red-900 px-5 py-3 text-sm font-medium text-red-300 transition hover:bg-red-950/40 disabled:opacity-50"
                      >
                        Disable protection
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-[#29372d] bg-[#101712] p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Automatic lock</h2>
                <p className="mt-1 text-sm text-[#89958c]">
                  Lock BizFlow after a period without authenticated API activity.
                </p>

                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="mb-2 block text-sm text-[#b7c2b9]">
                      Lock after inactivity
                    </label>
                    <select
                      value={autoLock}
                      onChange={(e) => setAutoLock(e.target.value)}
                      className="w-full rounded-xl border border-[#29372d] bg-[#090d0a] px-4 py-3 text-sm outline-none focus:border-[#83c99b]"
                    >
                      <option value="1">1 minute</option>
                      <option value="5">5 minutes</option>
                      <option value="10">10 minutes</option>
                      <option value="15">15 minutes</option>
                      <option value="30">30 minutes</option>
                      <option value="60">60 minutes</option>
                      <option value="120">120 minutes</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleAutoLockSave}
                    className="rounded-xl border border-[#42634b] px-5 py-3 text-sm font-medium text-[#a5d9b3] hover:bg-[#17251b] disabled:opacity-50"
                  >
                    Save duration
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-[#29372d] bg-[#101712] p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Security overview</h2>

                <div className="mt-4 divide-y divide-[#29372d]">
                  <div className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="text-[#89958c]">
                      Google authentication
                    </span>
                    <span className="text-[#83d6a2]">Active</span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="text-[#89958c]">
                      App password protection
                    </span>
                    <span>
                      {security?.app_password_enabled ? "Active" : "Inactive"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="text-[#89958c]">Auto-lock duration</span>
                    <span>{security?.auto_lock_minutes} minutes</span>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-[#29372d] bg-[#101712] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Backup &amp; recovery</h2>
                    <p className="mt-1 text-sm text-[#89958c]">
                      Encrypted database and document backups.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#173d27] px-3 py-1 text-xs text-[#83d6a2]">
                    Backup enabled
                  </span>
                </div>

                <div className="mt-5 rounded-xl border border-[#29372d] bg-[#090d0a] p-4">
                  <p className="text-sm leading-6 text-[#b7c2b9]">
                    Backups are currently stored locally on this laptop.
                    They are encrypted using AES-256-GCM and your BizFlow
                    App Password.
                  </p>

                  {!security?.app_password_enabled && (
                    <p className="mt-3 text-sm text-amber-300">
                      Enable App Password protection before creating a backup.
                    </p>
                  )}

                  <label className="mb-2 mt-4 block text-sm text-[#b7c2b9]">
                    Confirm BizFlow App Password
                  </label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={backupPassword}
                    onChange={(e) => setBackupPassword(e.target.value)}
                    disabled={backupBusy || !security?.app_password_enabled}
                    className="w-full rounded-xl border border-[#29372d] bg-[#101712] px-4 py-3 text-sm outline-none focus:border-[#83c99b] disabled:opacity-50"
                    placeholder="Enter your App Password"
                  />

                  <button
                    type="button"
                    disabled={backupBusy || !security?.app_password_enabled}
                    onClick={handleCreateBackup}
                    className="mt-4 rounded-xl bg-[#83c99b] px-5 py-3 text-sm font-semibold text-[#09110b] transition hover:bg-[#a0e0b4] disabled:opacity-50"
                  >
                    {backupBusy ? "Creating and verifying..." : "Create encrypted backup"}
                  </button>

                  {backupMessage && (
                    <p role="status" className="mt-3 text-sm text-[#83d6a2]">
                      {backupMessage}
                    </p>
                  )}

                  {backupError && (
                    <p role="alert" className="mt-3 text-sm text-red-300">
                      {backupError}
                    </p>
                  )}
                </div>

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Backup history</h3>

                  {backups.length === 0 ? (
                    <p className="mt-3 text-sm text-[#89958c]">
                      No backups recorded yet.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-[#29372d]">
                      {backups.map((backup) => (
                        <div key={backup.id} className="py-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="break-all text-sm font-medium">
                              {backup.filename}
                            </p>
                            <span className="rounded-full bg-[#173d27] px-2.5 py-1 text-xs text-[#83d6a2]">
                              {backup.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#89958c]">
                            {new Date(backup.created_at).toLocaleString()} ?{" "}
                            {(backup.size_bytes / 1024).toFixed(1)} KB ?{" "}
                            {backup.destination_label}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <p className="mt-4 text-xs leading-5 text-[#89958c]">
                  Restore is not yet available. Keep your App Password safe:
                  it is required to decrypt these backups.
                </p>
              </section>
            </>
          )}
        </div>
      </main>
    </AppLayout>
  );
}

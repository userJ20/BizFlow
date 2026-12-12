"use client";

import AppLayout from "@/components/AppLayout";
import LinkedDueDates from "@/components/LinkedDueDates";

export default function NotificationsPage() {
  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-7">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">MANAGEMENT / ALERTS</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Notifications</h1>
          <p className="mt-2 text-sm text-[#879188]">Due dates are read directly from their original business records.</p>
        </header>
        <LinkedDueDates />
        <p className="text-xs text-[#687169]">
          These are in-app reminders for the current Phase 2 browser prototype. Background push notifications and cross-device delivery require the later PWA, backend and infrastructure phases.
        </p>
      </main>
    </AppLayout>
  );
}

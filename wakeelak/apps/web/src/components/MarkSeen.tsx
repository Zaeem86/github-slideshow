"use client";
import { useEffect } from "react";
import { markSeenAction } from "@/app/actions/notifications";

/** Opening the page reads its notifications. */
export function MarkSeen({ unread }: { unread: boolean }) {
  useEffect(() => {
    if (unread) void markSeenAction();
  }, [unread]);
  return null;
}
